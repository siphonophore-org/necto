using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What happens at the opening and the credits of a film.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<IntroSkip>))]
public enum IntroSkip
{
    /// <summary>A button skips them.</summary>
    Button,

    /// <summary>They are skipped.</summary>
    Auto,

    /// <summary>Nothing.</summary>
    Off
}

/// <summary>
/// What happens near the end of an episode.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<NextFilm>))]
public enum NextFilm
{
    /// <summary>A card with the next one, which starts by itself.</summary>
    Card,

    /// <summary>The next one starts at the end.</summary>
    Auto,

    /// <summary>Nothing plays after it.</summary>
    Off
}

/// <summary>
/// The buttons of the players that an app can leave out.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PlayerTool>))]
public enum PlayerTool
{
    /// <summary>Skipping back and forward.</summary>
    Skip,

    /// <summary>The chapters or the songs.</summary>
    Chapters,

    /// <summary>What plays next.</summary>
    Queue,

    /// <summary>The speed.</summary>
    Speed,

    /// <summary>The sleep timer.</summary>
    Sleep,

    /// <summary>The bookmarks.</summary>
    Bookmarks,

    /// <summary>The volume.</summary>
    Volume,

    /// <summary>The favorite mark.</summary>
    Favorite,

    /// <summary>Repeat and shuffle.</summary>
    Repeat,

    /// <summary>Stopping.</summary>
    Stop
}
