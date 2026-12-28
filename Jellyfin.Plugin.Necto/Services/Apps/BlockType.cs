using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The kinds of block a screen can hold.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<BlockType>))]
public enum BlockType
{
    /// <summary>A grid of items that match a filter.</summary>
    PosterGrid,

    /// <summary>One sideways scrolling row of items that match a filter.</summary>
    PosterRow,

    /// <summary>What the viewer has started, or the next episodes of their shows.</summary>
    Continue,

    /// <summary>A search box with its results under it.</summary>
    Search,

    /// <summary>A heading, a paragraph, or both.</summary>
    Text,

    /// <summary>A list of links.</summary>
    Links,

    /// <summary>What is downloaded on the device.</summary>
    Downloads,

    /// <summary>One item at a time over its artwork, picked by hand or by a filter.</summary>
    Featured,

    /// <summary>A tile for each genre, library, collection, or author.</summary>
    Browse,

    /// <summary>A search for something to request, and what the viewer requested.</summary>
    Requests,

    /// <summary>One of the app's own components.</summary>
    Component
}
