using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// The proxy manager reports a route test and a certificate order the way the administrator expects.
/// </summary>
public class ProxyManagerTests
{
    /// <summary>
    /// A route test the caller cancelled is not a service that did not answer.
    /// True: closing the page mid-test reports nothing about the service.
    /// False: a cancelled test would say the service is unreachable.
    /// </summary>
    [Fact]
    public void IsUnreachable_NotForTheCallersOwnCancellation()
    {
        using var cancelled = new CancellationTokenSource();
        cancelled.Cancel();

        Assert.True(ProxyManager.IsUnreachable(new HttpRequestException("refused"), CancellationToken.None));
        Assert.True(ProxyManager.IsUnreachable(new TaskCanceledException(), CancellationToken.None));
        Assert.False(ProxyManager.IsUnreachable(new TaskCanceledException(), cancelled.Token));
        Assert.False(ProxyManager.IsUnreachable(new InvalidOperationException(), CancellationToken.None));
    }

    /// <summary>
    /// An order that stops at a check never says it went to Let's Encrypt.
    /// True: the activity log names only orders Let's Encrypt received.
    /// False: a refused order would show as a requested certificate.
    /// </summary>
    [Fact]
    public async Task RequestCertificateAsync_StoppedByACheck_SendsNothing()
    {
        var manager = (ProxyManager)System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(ProxyManager));
        var sent = false;

        var (ok, message) = await manager.RequestCertificateAsync("no-such-route", CancellationToken.None, () => sent = true);

        Assert.False(ok);
        Assert.NotEmpty(message);
        Assert.False(sent);
    }

    /// <summary>
    /// The presets the page shows are the ones the server forwards with.
    /// True: the route editor's summary matches what a route really gets.
    /// False: the page could show numbers the server does not use.
    /// </summary>
    [Fact]
    public void Defaults_ListEveryPresetAsTheServerBuildsIt()
    {
        var profiles = new ProxyDefaults().Profiles;

        Assert.Equal(Enum.GetValues<JellyfinProfile>().Length, profiles.Count);
        Assert.Equal(20, profiles[nameof(JellyfinProfile.LowMemory)].MaxBodyMb);
        Assert.Equal(RouteProfiles.For(JellyfinProfile.HighBandwidth).BackendConnections, profiles[nameof(JellyfinProfile.HighBandwidth)].BackendConnections);
    }
}
