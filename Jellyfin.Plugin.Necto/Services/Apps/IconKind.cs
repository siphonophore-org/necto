namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The drawings of an app's icon.
/// </summary>
public enum IconKind
{
    /// <summary>The icon itself.</summary>
    Main,

    /// <summary>The one an iPhone puts on its home screen.</summary>
    Apple,

    /// <summary>The one Android cuts to its own shape.</summary>
    Maskable
}
