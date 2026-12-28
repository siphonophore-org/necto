using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// How one of an app's buttons looks, wherever it is.
/// </summary>
/// <param name="Button">The button.</param>
/// <param name="Narrow">Whether it shows its icon, its name, or both on a narrow screen, such as a phone.</param>
/// <param name="Wide">The same on a wide screen, such as a tablet or a computer.</param>
/// <param name="Style">How much it stands out.</param>
public sealed record AppButton(ButtonKind Button, ButtonLook Narrow, ButtonLook Wide, ButtonStyle Style);

/// <summary>
/// The buttons whose look an app chooses.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ButtonKind>))]
public enum ButtonKind
{
    /// <summary>Plays the item, or goes on with it.</summary>
    Play,

    /// <summary>Plays the item from its start.</summary>
    StartOver,

    /// <summary>Plays the songs in a random order.</summary>
    Shuffle,

    /// <summary>Downloads the item, or deletes its download.</summary>
    Download,

    /// <summary>Marks the item as a favorite.</summary>
    Favorite,

    /// <summary>Marks the item as played.</summary>
    Played,

    /// <summary>Opens the item's page.</summary>
    Details,

    /// <summary>Picks another random item.</summary>
    Another,

    /// <summary>Plays a book or an album after the one that plays.</summary>
    Queue,

    /// <summary>Opens the item in Jellyfin.</summary>
    Jellyfin
}

/// <summary>
/// What a button shows.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ButtonLook>))]
public enum ButtonLook
{
    /// <summary>The icon and the name.</summary>
    Both,

    /// <summary>The icon.</summary>
    Icon,

    /// <summary>The name.</summary>
    Text
}

/// <summary>
/// How much a button stands out.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ButtonStyle>))]
public enum ButtonStyle
{
    /// <summary>On the app's color.</summary>
    Primary,

    /// <summary>On gray.</summary>
    Secondary,

    /// <summary>On nothing.</summary>
    Plain,

    /// <summary>In red, and it asks before it does anything.</summary>
    Destructive
}
