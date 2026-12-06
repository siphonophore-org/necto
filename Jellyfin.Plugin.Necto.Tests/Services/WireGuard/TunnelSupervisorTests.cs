using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration.WireGuard;
using Jellyfin.Plugin.Necto.Services.WireGuard;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.WireGuard;

/// <summary>
/// The supervisor survives a failing limit check, runs a change with every tunnel stopped, and drops the counts of
/// peers and connections that are gone.
/// </summary>
public sealed class TunnelSupervisorTests : IDisposable
{
    private readonly WireGuardHarness _h = new();

    /// <summary>
    /// A limit check that throws on the timer is logged as an error and goes no further.
    /// True: a settings file that cannot be read for a moment leaves the server running.
    /// False: the exception escapes the timer's thread and ends the server.
    /// </summary>
    [Fact]
    public void OnLimitTimer_ACheckThatThrows_IsLoggedAndKeptIn()
    {
        _h.Store.ReadFails = new IOException("settings unreadable");

        var thrown = Record.Exception(_h.Supervisor.OnLimitTimer);

        Assert.Null(thrown);
        Assert.Contains(_h.Log.Entries, e => e.Level == LogLevel.Error);
    }

    /// <summary>
    /// A change that fails while the tunnels are stopped still lets the tunnels apply again, and its exception reaches
    /// the caller.
    /// True: a failed sidecar replacement leaves the tunnels running on the old one and the page told why.
    /// False: the tunnels stay down, or the failure is lost.
    /// </summary>
    [Fact]
    public async Task WhileStoppedAsync_AFailingChange_ThrowsAndAppliesAgain()
    {
        var gone = Guid.NewGuid();
        _h.Usage.Record("host", new[] { new PeerStatus { PublicKey = "k", RxBytes = 10 } }, _ => gone);

        await Assert.ThrowsAsync<IOException>(() => _h.Supervisor.WhileStoppedAsync(() => throw new IOException("locked")));

        Assert.Empty(_h.Usage.All());
    }

    /// <summary>
    /// An apply drops the counts of a peer the settings no longer hold, and keeps those of one they do.
    /// True: removed peers and connections leave no counts behind in usage.json.
    /// False: the counts file grows with every peer ever made.
    /// </summary>
    [Fact]
    public async Task Apply_DropsTheCountsOfRemovedPeers()
    {
        var kept = new TunnelPeer { PublicKey = "kept", Address = "10.66.0.2" };
        _h.Store.Configuration.WireGuard.Peers.Add(kept);
        var gone = Guid.NewGuid();
        _h.Usage.Record("host", new[] { new PeerStatus { PublicKey = "kept", RxBytes = 10 }, new PeerStatus { PublicKey = "gone", RxBytes = 20 } }, key => key == "kept" ? kept.Id : gone);

        await _h.Supervisor.WhileStoppedAsync(() => { });

        Assert.Equal(new[] { kept.Id }, _h.Usage.All().Keys.ToArray());
    }

    /// <summary>
    /// The host stops the tunnels even when its time to stop already ran out, and an apply after that starts nothing.
    /// True: a server restart that waited on a slow connection still stops every sidecar.
    /// False: the stop throws on the canceled token, the server logs a failure, and the sidecars keep running.
    /// </summary>
    [Fact]
    public async Task StopAsync_ACanceledHostToken_StillStops()
    {
        var host = new TunnelHost(_h.Supervisor);

        var thrown = await Record.ExceptionAsync(() => host.StopAsync(new CancellationToken(true)));
        await _h.Supervisor.RestartAsync();

        Assert.Null(thrown);
        Assert.Empty(_h.Supervisor.Status());
    }

    public void Dispose() => _h.Dispose();
}
