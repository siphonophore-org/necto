using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The kinds of piece a component is made of.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PieceKind>))]
public enum PieceKind
{
    /// <summary>A heading.</summary>
    Heading,

    /// <summary>A paragraph.</summary>
    Text,

    /// <summary>A Material icon.</summary>
    Symbol,

    /// <summary>An item's artwork.</summary>
    Image,

    /// <summary>A button that opens a screen, an item, or a website.</summary>
    Button,

    /// <summary>A row or a grid of items.</summary>
    Items,

    /// <summary>A line between two pieces.</summary>
    Divider,

    /// <summary>A greeting for the time of day, with the viewer's name.</summary>
    Greeting,

    /// <summary>How many items match a filter.</summary>
    Count
}

/// <summary>
/// How large a piece is.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PieceSize>))]
public enum PieceSize
{
    /// <summary>The usual size.</summary>
    Medium,

    /// <summary>Smaller.</summary>
    Small,

    /// <summary>Larger.</summary>
    Large
}

/// <summary>
/// What a button in a component opens.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PieceTarget>))]
public enum PieceTarget
{
    /// <summary>One of the app's screens.</summary>
    Screen,

    /// <summary>An item's page.</summary>
    Item,

    /// <summary>A website.</summary>
    Link
}

/// <summary>
/// How a component's pieces are laid out.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PieceLayout>))]
public enum PieceLayout
{
    /// <summary>One under the other.</summary>
    Stack,

    /// <summary>Next to each other, and on the next line where there is no room.</summary>
    Side
}

/// <summary>
/// What is behind a component's pieces.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PieceBackground>))]
public enum PieceBackground
{
    /// <summary>The page.</summary>
    None,

    /// <summary>A panel.</summary>
    Panel,

    /// <summary>The app's color.</summary>
    Color,

    /// <summary>An item's artwork, dimmed so the pieces read on it.</summary>
    Picture
}

/// <summary>
/// What a Browse block has a tile for.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<BrowseKind>))]
public enum BrowseKind
{
    /// <summary>Each genre.</summary>
    Genres,

    /// <summary>Each library the viewer can see.</summary>
    Libraries,

    /// <summary>Each collection.</summary>
    Collections,

    /// <summary>Each author of an audiobook.</summary>
    Authors
}

/// <summary>
/// What a Requests block shows.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<RequestsShow>))]
public enum RequestsShow
{
    /// <summary>The search and the viewer's requests.</summary>
    Both,

    /// <summary>The search for something to request.</summary>
    Search,

    /// <summary>What the viewer requested.</summary>
    Mine
}
