using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The shape an image is drawn in.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<CardShape>))]
public enum CardShape
{
    /// <summary>The shape that suits the item.</summary>
    Auto,

    /// <summary>Two by three.</summary>
    Poster,

    /// <summary>One by one.</summary>
    Square,

    /// <summary>Sixteen by nine.</summary>
    Wide
}

/// <summary>
/// Which items a block keeps by whether the viewer has watched them.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<WatchedFilter>))]
public enum WatchedFilter
{
    /// <summary>Every item.</summary>
    All,

    /// <summary>Items the viewer has finished.</summary>
    Played,

    /// <summary>Items the viewer has not finished.</summary>
    Unplayed,

    /// <summary>Items the viewer has started and not finished.</summary>
    Resumable
}

/// <summary>
/// What a block orders its items by.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<BlockSort>))]
public enum BlockSort
{
    /// <summary>The sort title.</summary>
    SortName,

    /// <summary>When the item was added to the server.</summary>
    DateCreated,

    /// <summary>When the item came out.</summary>
    PremiereDate,

    /// <summary>The community rating.</summary>
    CommunityRating,

    /// <summary>When the viewer last played the item.</summary>
    DatePlayed,

    /// <summary>How often the viewer has played the item.</summary>
    PlayCount,

    /// <summary>The length.</summary>
    Runtime,

    /// <summary>A new order each time.</summary>
    Random
}

/// <summary>
/// What a Continue block shows.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ContinueFeed>))]
public enum ContinueFeed
{
    /// <summary>Items the viewer started and did not finish.</summary>
    Resume,

    /// <summary>The next episode of each show the viewer follows.</summary>
    NextUp,

    /// <summary>Audiobooks the viewer started and did not finish.</summary>
    Listening,

    /// <summary>Books the viewer started to read and did not finish.</summary>
    Reading
}
