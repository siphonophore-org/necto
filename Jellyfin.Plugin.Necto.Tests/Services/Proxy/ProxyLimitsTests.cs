using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// The limits the Checks tab lists are the ones the proxy runs with: a stored value where one is set, and the
/// default the server's memory picks otherwise.
/// </summary>
public sealed class ProxyLimitsTests
{
    /// <summary>
    /// A stored limit wins and every other limit keeps its default.
    /// True: Checks shows 10 connections per address and the default upload limit.
    /// False: Checks shows the defaults while the proxy runs with something else.
    /// </summary>
    [Fact]
    public void Of_TakesStoredValuesOverTheDefaults()
    {
        var options = ProxyOptions.From(new ProxyAdvancedSettings { MaxConnectionsPerIp = 10, MaxRequestBodyMbLan = 0 }, ProxyOptions.Standard);

        var limits = ProxyLimits.Of(options);

        Assert.Equal(10, limits.MaxConnectionsPerIp);
        Assert.Equal(ProxyOptions.Standard.MaxConnections, limits.MaxConnections);
        Assert.Equal(ProxyOptions.Standard.MaxRequestBodyMbWan, limits.MaxRequestBodyMbWan);
        Assert.Equal(0, limits.MaxRequestBodyMbLan);
        Assert.Equal(ProxyOptions.Standard.KeepAliveSeconds, limits.KeepAliveSeconds);
        Assert.Equal(ProxyOptions.Standard.RequestHeadersTimeoutSeconds, limits.RequestHeadersTimeoutSeconds);
        Assert.Equal(ProxyOptions.Standard.MaxRequestHeadersKb, limits.MaxRequestHeadersKb);
        Assert.Equal(ProxyOptions.Standard.MinResponseBytesPerSecond, limits.MinResponseBytesPerSecond);
        Assert.Equal(ProxyOptions.Standard.BackendActivityTimeoutSeconds, limits.BackendActivityTimeoutSeconds);
    }

    /// <summary>
    /// With nothing stored, a server short on memory lists the low memory limits.
    /// True: a small server shows 500 connections.
    /// False: it shows the standard 2,000.
    /// </summary>
    [Fact]
    public void Of_LowMemoryDefaults_AreListed()
    {
        var limits = ProxyLimits.Of(ProxyOptions.From(null, ProxyOptions.LowMemory));

        Assert.Equal(ProxyOptions.LowMemory.MaxConnections, limits.MaxConnections);
        Assert.Equal(ProxyOptions.LowMemory.KeepAliveSeconds, limits.KeepAliveSeconds);
    }
}
