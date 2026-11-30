using System;
using System.IO;
using System.Net.Http;
using Jellyfin.Plugin.Necto.Api.WireGuard;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.WireGuard;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.WireGuard;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Tests.Fakes;

/// <summary>
/// Builds the WireGuard tool's services over a sidecar folder of its own and settings in memory, with no tunnel
/// started, and deletes the folder on dispose.
/// </summary>
public sealed class WireGuardHarness : IDisposable
{
    /// <summary>
    /// Initializes a new instance of the <see cref="WireGuardHarness"/> class.
    /// </summary>
    /// <param name="http">Sends the sidecar download, or null when nothing is downloaded.</param>
    public WireGuardHarness(IHttpClientFactory? http = null)
    {
        Store = new FakeConfigurationStore(new PluginConfiguration
        {
            WireGuard = new WireGuardSettings { Enabled = true, HostEnabled = true, TunnelSubnet = "10.66.0.0/24" }
        });
        var activity = new FakeActivity();
        var server = FakeServerConfig.Create();
        Sidecar = new SidecarStore(Folder, http, NullLogger<SidecarStore>.Instance);
        Usage = new UsageTracker(null, Time);
        Secrets = TestSecrets.Create();
        Permissions = new PermissionService(Store, Users.Manager);
        Supervisor = new TunnelSupervisor(
            server,
            new TunnelActivity(activity.Logger, new FakeNotifier(), Store, Users.Manager, server),
            Usage,
            Sidecar,
            Secrets,
            Store,
            Permissions,
            new GroupStore(Store, Users.Manager, activity.Logger, server, NullLogger<GroupStore>.Instance),
            Log);
        Editor = new WireGuardEditor(Store, Secrets, Sidecar);
    }

    /// <summary>Gets the folder the sidecar is kept in.</summary>
    public string Folder { get; } = Path.Combine(Path.GetTempPath(), "necto-wireguard-" + Guid.NewGuid().ToString("N"));

    /// <summary>Gets the settings, with the host on over 10.66.0.0/24.</summary>
    public FakeConfigurationStore Store { get; }

    /// <summary>Gets the users.</summary>
    public FakeUsers Users { get; } = new();

    /// <summary>Gets the clock the usage counts by.</summary>
    public FixedTime Time { get; } = new(new DateTimeOffset(2026, 11, 20, 0, 0, 0, TimeSpan.Zero));

    /// <summary>Gets the supervisor's log.</summary>
    public RecordingLogger<TunnelSupervisor> Log { get; } = new();

    /// <summary>Gets the kept sidecar.</summary>
    public SidecarStore Sidecar { get; }

    /// <summary>Gets the usage counts.</summary>
    public UsageTracker Usage { get; }

    /// <summary>Gets the key protector.</summary>
    public SecretProtector Secrets { get; }

    /// <summary>Gets what each user may have.</summary>
    public PermissionService Permissions { get; }

    /// <summary>Gets the supervisor, which runs no tunnel until one is applied with a sidecar kept.</summary>
    public TunnelSupervisor Supervisor { get; }

    /// <summary>Gets the editor.</summary>
    public WireGuardEditor Editor { get; }

    /// <summary>Builds the WireGuard routes over these services, as an administrator's request.</summary>
    /// <returns>The controller.</returns>
    public WireGuardController Controller() => new(Supervisor, Usage, Editor, Sidecar, Secrets, Store, Permissions, Users.Manager)
    {
        ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
    };

    /// <inheritdoc />
    public void Dispose()
    {
        Supervisor.Dispose();
        Usage.Dispose();
        Sidecar.Dispose();
        if (Directory.Exists(Folder))
        {
            Directory.Delete(Folder, true);
        }
    }
}
