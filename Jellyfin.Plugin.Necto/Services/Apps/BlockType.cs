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
    Component,

    /// <summary>One large card with what the viewer started last, ready to continue.</summary>
    NowPlaying,

    /// <summary>Items that match a filter under each other, each in one line with a small image.</summary>
    List,

    /// <summary>One random item that matches a filter, and a button for another.</summary>
    Surprise,

    /// <summary>How many items that match a filter the viewer finished, started, and has not started.</summary>
    Progress,

    /// <summary>The episodes that air next.</summary>
    Upcoming,

    /// <summary>What a call answers with, row by row, read again as it changes.</summary>
    Rows,

    /// <summary>A form that runs a call.</summary>
    Form,

    /// <summary>A light for each service, green while it answers.</summary>
    Lights,

    /// <summary>Single values out of what calls answer with.</summary>
    Values,

    /// <summary>A chart of what a call answers with.</summary>
    Chart,

    /// <summary>A row of buttons.</summary>
    Actions,

    /// <summary>Who is using Jellyfin, with controls for an administrator.</summary>
    Sessions,

    /// <summary>The state of the server and how much is in its libraries.</summary>
    Server,

    /// <summary>The scheduled tasks, with a button to run each.</summary>
    Tasks,

    /// <summary>What happened on the server lately.</summary>
    Activity,

    /// <summary>The places the listener marked in their books.</summary>
    Bookmarks,

    /// <summary>The time and the day, or the days until a date.</summary>
    Clock
}
