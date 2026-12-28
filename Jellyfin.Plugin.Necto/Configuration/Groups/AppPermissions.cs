using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Configuration.Groups;

/// <summary>
/// The apps members may open.
/// </summary>
public class AppPermissions
{
    /// <summary>Gets or sets a value indicating whether members may open every app.</summary>
    public bool AllApps { get; set; }

    /// <summary>Gets or sets the ids of the apps members may open.</summary>
    public List<string> AppIds { get; set; } = new();
}
