using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data.Events.Users;
using Jellyfin.Data.Queries;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Entities.Security;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Data;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Model.Querying;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers the device lists Security keeps, above all that administrators are never written to and every list comes back.
/// </summary>
public sealed class DeviceKeeperTests : IDisposable
{
    private readonly TempFolder _folder = new();
    private readonly FakeUsers _users = new();
    private readonly FakeConfigurationStore _config = new();
    private readonly FixedTime _time = new(new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero));
    private readonly List<Device> _signedIn = new();
    private readonly DeviceKeeper _keeper;

    public DeviceKeeperTests()
    {
        var devices = InterfaceStub.Of<IDeviceManager>(("GetDevices", args =>
            new QueryResult<Device>(_signedIn.Where(d => d.UserId == ((DeviceQuery)args[0]!).UserId).ToList())));
        _keeper = new DeviceKeeper(_folder.File("security.json"), _config, _users.Manager, devices, NullLogger<DeviceKeeper>.Instance, _time);
        _config.Configuration.Security.Enabled = true;
    }

    public void Dispose()
    {
        _folder.Dispose();
    }

    private void SignIn(User user, string deviceId) => _signedIn.Add(new Device(user.Id, "Web", "1", "Browser", deviceId));

    private Task<int> SyncAsync() => _keeper.SyncAsync(CancellationToken.None);

    private Task<bool> DecideAsync(User user, string id, DeviceVerdict verdict, DateTime? until = null)
        => _keeper.DecideAsync(user, new KeptDevice { Id = id, Verdict = verdict, UntilUtc = until }, CancellationToken.None);

    private (bool All, string[] Ids) ListOf(User user) => (_users.Policies[user.Id].EnableAllDevices, _users.Policies[user.Id].EnabledDevices ?? Array.Empty<string>());

    private int Writes => _users.Stub.Calls.Count(c => c.Name == "UpdatePolicyAsync");

    /// <summary>
    /// An administrator is never written to, whether Security is on, a decision is made for them, or Security goes off again.
    /// True: no setting can lock an administrator out.
    /// False: an administrator could lose a device to Necto.
    /// </summary>
    [Fact]
    public async Task Administrator_IsNeverWrittenTo()
    {
        var admin = _users.Add("admin", admin: true);
        SignIn(admin, "phone");

        await SyncAsync();
        Assert.False(await DecideAsync(admin, "tv", DeviceVerdict.Denied));
        _config.Configuration.Security.Enabled = false;
        await SyncAsync();

        Assert.Equal(0, Writes);
        Assert.Equal(ApprovalMode.None, DeviceKeeper.ModeFor(_config.Configuration, admin));
    }

    /// <summary>
    /// A member made an administrator is not written to, and gets their own list back once they are a member again.
    /// True: a promotion never leads to a write, and nothing is lost by it.
    /// False: promoting a member would edit an administrator, or leave them limited for good.
    /// </summary>
    [Fact]
    public async Task PromotedMember_IsLeftAloneAndRestoredLater()
    {
        var user = _users.Add("viewer");
        SignIn(user, "phone");
        await SyncAsync();
        var writes = Writes;

        user.SetPermission(PermissionKind.IsAdministrator, true);
        _config.Configuration.Security.Enabled = false;
        await SyncAsync();
        Assert.Equal(writes, Writes);

        user.SetPermission(PermissionKind.IsAdministrator, false);
        await SyncAsync();
        Assert.True(ListOf(user).All);
    }

    /// <summary>
    /// Turning Security on limits a member to the devices they are signed in on, and a second run writes nothing.
    /// True: nobody is signed out by turning it on.
    /// False: every member would lose their devices.
    /// </summary>
    [Fact]
    public async Task TurningOn_TrustsSignedInDevices()
    {
        var user = _users.Add("viewer");
        SignIn(user, "phone");
        SignIn(user, "tv");

        Assert.Equal(1, await SyncAsync());
        Assert.Equal(0, await SyncAsync());

        Assert.False(ListOf(user).All);
        Assert.Equal(new[] { "phone", "tv" }, ListOf(user).Ids.Order());
        Assert.Equal(DeviceVerdict.Approved, _keeper.VerdictOn(user.Id, "PHONE"));
        Assert.Equal(DeviceVerdict.Unknown, _keeper.VerdictOn(user.Id, "laptop"));
    }

    /// <summary>
    /// Turning Security off, or a group's approval to None, gives a member every device back.
    /// True: nobody stays limited by a tool that is off.
    /// False: a member could not sign in on a new device, with nothing left to approve it.
    /// </summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task TurningOff_GivesEveryDeviceBack(bool wholeTool)
    {
        var user = _users.Add("viewer");
        await SyncAsync();
        Assert.False(ListOf(user).All);

        if (wholeTool)
        {
            _config.Configuration.Security.Enabled = false;
        }
        else
        {
            _config.Configuration.Everyone.Permissions.Security.SignIn = ApprovalMode.None;
        }

        await SyncAsync();
        Assert.True(ListOf(user).All);
    }

    /// <summary>
    /// A member moved to a group without approval gets every device back, and others stay limited.
    /// True: a group's choice reaches its members alone.
    /// False: a move would leave a member limited, or free the wrong ones.
    /// </summary>
    [Fact]
    public async Task MovingToAGroupWithoutApproval_FreesOnlyThatMember()
    {
        var moved = _users.Add("moved");
        var stays = _users.Add("stays");
        await SyncAsync();

        var open = new Jellyfin.Plugin.Necto.Configuration.Groups.Group { Id = Guid.NewGuid(), Name = "Open", MemberIds = { moved.Id } };
        open.Permissions.Security.SignIn = ApprovalMode.None;
        _config.Configuration.Groups.Add(open);
        await SyncAsync();

        Assert.True(ListOf(moved).All);
        Assert.False(ListOf(stays).All);
    }

    /// <summary>
    /// A limit an administrator set by hand comes back as it was, without the devices approved meanwhile.
    /// True: Security never loosens a limit someone chose.
    /// False: turning Security off would open an account its administrator had limited.
    /// </summary>
    [Fact]
    public async Task LimitSetByHand_ComesBackAsItWas()
    {
        var user = _users.Add("kid");
        _users.Policies[user.Id].EnableAllDevices = false;
        _users.Policies[user.Id].EnabledDevices = new[] { "tablet" };
        SignIn(user, "old-phone");
        await SyncAsync();
        Assert.Equal(new[] { "tablet" }, ListOf(user).Ids);

        await DecideAsync(user, "tv", DeviceVerdict.Approved);
        Assert.Equal(new[] { "tablet", "tv" }, ListOf(user).Ids.Order());

        _config.Configuration.Security.Enabled = false;
        await SyncAsync();
        Assert.False(ListOf(user).All);
        Assert.Equal(new[] { "tablet" }, ListOf(user).Ids);
    }

    /// <summary>
    /// A decision holds for one account only, and a denied device leaves that account's list.
    /// True: one member cannot block a device for another.
    /// False: a denial would reach the whole server.
    /// </summary>
    [Fact]
    public async Task Decision_IsPerAccount()
    {
        var one = _users.Add("one");
        var two = _users.Add("two");
        SignIn(one, "tv");
        SignIn(two, "tv");
        await SyncAsync();

        Assert.True(await DecideAsync(one, "tv", DeviceVerdict.Denied));

        Assert.Equal(DeviceVerdict.Denied, _keeper.VerdictOn(one.Id, "tv"));
        Assert.Empty(ListOf(one).Ids);
        Assert.Equal(DeviceVerdict.Approved, _keeper.VerdictOn(two.Id, "tv"));
        Assert.Equal(new[] { "tv" }, ListOf(two).Ids);
    }

    /// <summary>
    /// An ignored device is refused until its time ends, and may ask again after.
    /// True: Ignore quiets a device for a while.
    /// False: it would block it for good, or not at all.
    /// </summary>
    [Fact]
    public async Task IgnoredDevice_MayAskAgainLater()
    {
        var user = _users.Add("viewer");
        var now = _time.GetUtcNow().UtcDateTime;
        await DecideAsync(user, "tv", DeviceVerdict.Ignored, now.AddHours(1));
        await DecideAsync(user, "box", DeviceVerdict.Ignored, now);

        Assert.Equal(DeviceVerdict.Ignored, _keeper.VerdictOn(user.Id, "tv"));
        Assert.Equal(DeviceVerdict.Unknown, _keeper.VerdictOn(user.Id, "box"));
    }

    /// <summary>
    /// Two runs at once keep the list the account really had.
    /// True: turning Security off gives every device back however it was turned on.
    /// False: Necto's own list would be kept as the one to put back, and the member limited for good.
    /// </summary>
    [Fact]
    public async Task RunsAtTheSameTime_KeepTheRealList()
    {
        var user = _users.Add("viewer");
        SignIn(user, "phone");

        await Task.WhenAll(Enumerable.Range(0, 20).Select(_ => Task.Run(() => _keeper.SyncAsync(user, CancellationToken.None))));
        Assert.False(ListOf(user).All);

        _config.Configuration.Security.Enabled = false;
        await SyncAsync();
        Assert.True(ListOf(user).All);
    }

    /// <summary>
    /// A user who stops being an administrator is covered or freed at once, and keeps the devices they used meanwhile.
    /// True: a demotion never locks anyone out.
    /// False: they would be signed out, or limited with Security off and nothing to approve them.
    /// </summary>
    /// <param name="on">Whether Security is still on by then.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task DemotedAdministrator_IsBroughtInLineAtOnce(bool on)
    {
        var user = _users.Add("viewer");
        var consumer = new UserUpdatedConsumer(_keeper, _users.Manager, NullLogger<UserUpdatedConsumer>.Instance);
        SignIn(user, "phone");
        await SyncAsync();
        var writes = Writes;

        SetAdministrator(user, true);
        await consumer.OnEvent(new UserUpdatedEventArgs(user));
        await consumer.Last;
        SignIn(user, "laptop");
        _config.Configuration.Security.Enabled = on;
        Assert.Equal(writes, Writes);

        SetAdministrator(user, false);
        await consumer.OnEvent(new UserUpdatedEventArgs(user));

        // Read before the run, since Jellyfin signs unlisted devices out right after the event.
        Assert.Equal(DeviceVerdict.Approved, on ? _keeper.VerdictOn(user.Id, "laptop") : DeviceVerdict.Approved);
        await consumer.Last;
        Assert.Equal(!on, ListOf(user).All);
        Assert.Equal(on ? new[] { "laptop", "phone" } : Array.Empty<string>(), ListOf(user).Ids.Order());
    }

    /// <summary>
    /// The approval an invite gives ends with the first device, however it came in, and when no approval is needed.
    /// True: it is for the new member's own first device alone.
    /// False: months later it would let a stranger's device in unasked.
    /// </summary>
    /// <param name="covered">Whether the member's group asks for approval.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task InviteTrust_DoesNotOutliveTheFirstDevice(bool covered)
    {
        var user = _users.Add("joined");
        _config.Configuration.Everyone.Permissions.Security.SignIn = covered ? ApprovalMode.User : ApprovalMode.None;
        _keeper.TrustNext(user.Id);

        await SyncAsync();
        if (covered)
        {
            await DecideAsync(user, "tv", DeviceVerdict.Approved);
        }

        Assert.False(_keeper.TakeTrust(user.Id));
    }

    /// <summary>
    /// A device id with a comma is never put on the list, since Jellyfin would read it back as two.
    /// True: one odd app cannot let two other devices in, or have the account written to on every run.
    /// False: the list would never match, and each write would ask for another.
    /// </summary>
    [Fact]
    public async Task IdWithAComma_IsNeverKept()
    {
        var user = _users.Add("viewer");
        SignIn(user, "a,b");
        await SyncAsync();

        Assert.False(await DecideAsync(user, "c,d", DeviceVerdict.Approved));

        Assert.Empty(ListOf(user).Ids);
        Assert.Equal(0, await SyncAsync());
    }

    private void SetAdministrator(User user, bool administrator)
    {
        user.SetPermission(PermissionKind.IsAdministrator, administrator);
        _users.Policies[user.Id].IsAdministrator = administrator;
    }
}
