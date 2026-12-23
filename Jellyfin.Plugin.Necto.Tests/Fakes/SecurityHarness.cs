using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Jellyfin.Data.Queries;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Entities.Security;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Services.Security;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.QuickConnect;
using MediaBrowser.Model.Querying;
using Microsoft.Extensions.Logging.Abstractions;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Tests.Fakes;

/// <summary>
/// Builds the approval service over in memory users, groups, and devices, with Security on and no time to wait, so a
/// sign in that has to ask answers at once.
/// </summary>
public sealed class SecurityHarness : IDisposable
{
    private readonly TempFolder _folder = new();

    public SecurityHarness()
    {
        Config.Configuration.Security.Enabled = true;
        Config.Configuration.Security.WaitSeconds = 0;
        var devices = InterfaceStub.Of<IDeviceManager>(("GetDevices", args =>
        {
            var query = (DeviceQuery)args[0]!;
            return new QueryResult<Device>(SignedIn.Where(d => d.UserId == query.UserId && (query.DeviceId is null || d.DeviceId == query.DeviceId)).ToList());
        }));
        var push = InterfaceStub.Of<IWebPushStore>(("GetSubscriptions", args => Browsers.Contains((Guid)args[0]!)
            ? new List<WebPushSubscription> { new((Guid)args[0]!, "https://push.example/1", "key", "auth", "Phone", DateTime.UnixEpoch) }
            : new List<WebPushSubscription>()));
        (QuickConnect, QuickConnectStub) = InterfaceStub.Create<IQuickConnect>();
        QuickConnectStub.Answer("AuthorizeRequest", _ => Task.FromResult(true));
        Keeper = new DeviceKeeper(_folder.File("security.json"), Config, Users.Manager, devices, NullLogger<DeviceKeeper>.Instance, Time);
        Waiting = new WaitingRequests(Time);
        Approvals = new ApprovalService(Config, Users.Manager, Keeper, Waiting, Notifier, QuickConnect, Sessions.Manager, devices, Activity.Logger, FakeServerConfig.Create(), NullLogger<ApprovalService>.Instance, push, Time);
    }

    public FakeUsers Users { get; } = new();

    public FakeSessions Sessions { get; } = new();

    public FakeConfigurationStore Config { get; } = new();

    public FakeActivity Activity { get; } = new();

    public FakeNotifier Notifier { get; } = new();

    public FixedTime Time { get; } = new(new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero));

    /// <summary>Gets the devices signed in now.</summary>
    public List<Device> SignedIn { get; } = new();

    /// <summary>Gets the users with a browser signed up for notifications.</summary>
    public HashSet<Guid> Browsers { get; } = new();

    public IQuickConnect QuickConnect { get; }

    public InterfaceStub QuickConnectStub { get; }

    public DeviceKeeper Keeper { get; }

    public WaitingRequests Waiting { get; }

    public ApprovalService Approvals { get; }

    /// <summary>Gets how often any account's policy was written.</summary>
    public int Writes => Users.Stub.Calls.Count(c => c.Name == "UpdatePolicyAsync");

    /// <summary>
    /// Builds a keeper for tests of other services, over a file in the temp folder that no test reads.
    /// </summary>
    /// <param name="config">The settings.</param>
    /// <param name="users">The users.</param>
    /// <returns>The keeper.</returns>
    public static DeviceKeeper KeeperFor(IConfigurationStore config, IUserManager users)
        => new(System.IO.Path.Join(System.IO.Path.GetTempPath(), "necto-test-" + Guid.NewGuid().ToString("N") + ".json"), config, users, InterfaceStub.Of<IDeviceManager>(), NullLogger<DeviceKeeper>.Instance, null);

    public static AskingDevice Phone(string id = "phone") => new(id, "Pixel", "Jellyfin Android", "10.0.0.5");

    public Device SignIn(User user, string deviceId)
    {
        var device = new Device(user.Id, "Web", "1", "Browser", deviceId);
        SignedIn.Add(device);
        return device;
    }

    public void Approve(ApprovalMode signIn, ApprovalMode quickConnect = ApprovalMode.None)
        => (Config.Configuration.Everyone.Permissions.Security.SignIn, Config.Configuration.Everyone.Permissions.Security.QuickConnect) = (signIn, quickConnect);

    public string[] DevicesOf(User user) => Users.Policies[user.Id].EnabledDevices ?? Array.Empty<string>();

    /// <summary>Waits for the notification a sign in sends on its own.</summary>
    /// <param name="count">How many to wait for.</param>
    /// <returns>The events sent.</returns>
    public async Task<IReadOnlyList<NectoEvent>> SentAsync(int count = 1)
    {
        for (var i = 0; i < 200 && Notifier.Keys.Count < count; i++)
        {
            await Task.Delay(10);
        }

        lock (Notifier.Sent)
        {
            return Notifier.Sent.ToList();
        }
    }

    public void Dispose() => _folder.Dispose();
}
