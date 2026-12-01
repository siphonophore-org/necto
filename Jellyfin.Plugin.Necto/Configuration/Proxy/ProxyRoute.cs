using System;

namespace Jellyfin.Plugin.Necto.Configuration.Proxy;

/// <summary>
/// One host name the proxy answers for, the service it forwards to, its certificate, and who may reach it.
/// </summary>
public class ProxyRoute
{
    /// <summary>Gets or sets the route's id, which names its certificate folder.</summary>
    public string Id { get; set; } = Guid.NewGuid().ToString("N");

    /// <summary>Gets or sets a value indicating whether the proxy answers for the route.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Gets or sets the host name, such as <c>media.example.com</c>, or a one label wildcard such as <c>*.example.com</c>.</summary>
    public string Host { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the DDNS name the host is locked to, or empty for none. A plain name is the host itself, and a
    /// wildcard such as <c>*.example.com</c> takes the wildcard or one name under it.
    /// </summary>
    public string DdnsHostname { get; set; } = string.Empty;

    /// <summary>
    /// Gets or sets the local address of a route to Jellyfin, such as <c>home.example.com</c>, which answers only the
    /// local network and trusted networks beside <see cref="Host"/>. Empty for none. A route to another service ignores it.
    /// </summary>
    public string LocalHost { get; set; } = string.Empty;

    /// <summary>Gets or sets the address forwarded to, such as <c>http://192.168.1.20:8096</c>. Empty forwards to this Jellyfin.</summary>
    public string Upstream { get; set; } = string.Empty;

    /// <summary>Gets or sets how the route forwards to another service. A route to Jellyfin ignores it.</summary>
    public RouteOptions Options { get; set; } = new();

    /// <summary>Gets or sets a value indicating whether the route answers only the local network and trusted networks.</summary>
    public bool LocalOnly { get; set; }

    /// <summary>
    /// Gets or sets a value indicating whether search engines are kept away: every answer says not to index it, the
    /// proxy answers robots.txt itself, and crawlers that name themselves are refused.
    /// </summary>
    public bool HideFromSearch { get; set; } = true;

    /// <summary>Gets or sets where the route's certificate comes from.</summary>
    public ProxyCertificateSettings Certificate { get; set; } = new();

    /// <summary>Gets a value indicating whether the route forwards to this Jellyfin, which turns on the Jellyfin side checks.</summary>
    public bool IsJellyfin => string.IsNullOrWhiteSpace(Upstream);
}
