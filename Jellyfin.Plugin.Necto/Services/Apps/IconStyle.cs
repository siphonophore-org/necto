using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The ways an app's icon is drawn from its symbol and color.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<IconStyle>))]
public enum IconStyle
{
    /// <summary>The symbol on a square of the color.</summary>
    Symbol,

    /// <summary>Jellyfin's own icon, with the symbol in a circle of the color.</summary>
    Jellyfin
}
