using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The file the apps are kept in.
/// </summary>
public sealed class AppFile
{
    /// <summary>Gets or sets the apps.</summary>
    public IReadOnlyList<AppDefinition> Apps { get; set; } = [];
}
