using Jellyfin.Plugin.Necto.Services.Apps;

namespace Jellyfin.Plugin.Necto.Configuration.Apps;

/// <summary>
/// The settings of the Apps tool.
/// </summary>
public class AppsSettings
{
    /// <summary>Gets or sets a value indicating whether Apps is on. While it is off, no app opens.</summary>
    public bool Enabled { get; set; }

    /// <summary>Gets or sets how every app looks, but for one with a style of its own.</summary>
    public AppStyle Style { get; set; } = new();
}
