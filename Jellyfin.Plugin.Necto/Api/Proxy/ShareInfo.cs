namespace Jellyfin.Plugin.Necto.Api.Proxy;

/// <summary>
/// What the Dashboard's share card shows.
/// </summary>
public sealed class ShareInfo
{
    /// <summary>Gets or sets the address people use from the internet, empty when there is none.</summary>
    public string Url { get; set; } = string.Empty;

    /// <summary>Gets or sets a value indicating whether the address only works on the home network, such as nas.lan.</summary>
    public bool HomeOnly { get; set; }
}
