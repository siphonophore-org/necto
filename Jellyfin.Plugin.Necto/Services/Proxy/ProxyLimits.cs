namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// The connection, upload, and timeout limits the proxy runs with, after the stored settings are applied to the
/// defaults the server's memory picks. A 0 limit is no limit.
/// </summary>
/// <param name="MaxConnections">The open internet connections allowed at once.</param>
/// <param name="MaxConnectionsPerIp">The open connections allowed from one internet address.</param>
/// <param name="MaxRequestBodyMbWan">The largest internet upload, in MB.</param>
/// <param name="MaxRequestBodyMbLan">The largest local upload, in MB.</param>
/// <param name="MaxRequestHeadersKb">The largest request headers, in KB.</param>
/// <param name="KeepAliveSeconds">How long an idle connection stays open, in seconds.</param>
/// <param name="RequestHeadersTimeoutSeconds">How long a request's headers may take to arrive, in seconds.</param>
/// <param name="MinResponseBytesPerSecond">The slowest a client may read a response that is not media, in bytes per second.</param>
/// <param name="BackendActivityTimeoutSeconds">How long a service may stay silent, in seconds.</param>
public sealed record ProxyLimits(
    int MaxConnections,
    int MaxConnectionsPerIp,
    int MaxRequestBodyMbWan,
    int MaxRequestBodyMbLan,
    int MaxRequestHeadersKb,
    int KeepAliveSeconds,
    int RequestHeadersTimeoutSeconds,
    int MinResponseBytesPerSecond,
    int BackendActivityTimeoutSeconds)
{
    /// <summary>
    /// Takes the limits from resolved options.
    /// </summary>
    /// <param name="options">The resolved options.</param>
    /// <returns>The limits.</returns>
    public static ProxyLimits Of(ProxyOptions options)
    {
        System.ArgumentNullException.ThrowIfNull(options);
        return new ProxyLimits(
            options.MaxConnections,
            options.MaxConnectionsPerIp,
            options.MaxRequestBodyMbWan,
            options.MaxRequestBodyMbLan,
            options.MaxRequestHeadersKb,
            options.KeepAliveSeconds,
            options.RequestHeadersTimeoutSeconds,
            options.MinResponseBytesPerSecond,
            options.BackendActivityTimeoutSeconds);
    }
}
