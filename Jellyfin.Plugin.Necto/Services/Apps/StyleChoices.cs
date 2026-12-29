using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The colors an app is drawn in. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<AppTheme>))]
public enum AppTheme
{
    /// <summary>Jellyfin's dark gray.</summary>
    Dark,

    /// <summary>Black, which turns the pixels of an OLED screen off.</summary>
    Black,

    /// <summary>White.</summary>
    Light,

    /// <summary>Dark or light, as the device is set.</summary>
    System,

    /// <summary>The colors that go with the app's own background.</summary>
    Custom
}

/// <summary>
/// How much of the app's color shows at the top of a view. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<BackgroundTint>))]
public enum BackgroundTint
{
    /// <summary>None of it.</summary>
    None,

    /// <summary>A little.</summary>
    Soft,

    /// <summary>A lot.</summary>
    Strong
}

/// <summary>
/// The kind of font text is set in, from those a device already has. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<AppFont>))]
public enum AppFont
{
    /// <summary>The device's own.</summary>
    System,

    /// <summary>Round ends.</summary>
    Rounded,

    /// <summary>Close to handwriting.</summary>
    Humanist,

    /// <summary>Circles and straight lines.</summary>
    Geometric,

    /// <summary>Narrow.</summary>
    Condensed,

    /// <summary>Serifs, as in a book.</summary>
    Serif,

    /// <summary>Heavy serifs.</summary>
    Slab,

    /// <summary>Every letter as wide as the next.</summary>
    Monospace
}

/// <summary>
/// The kind of font headings are set in. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<HeadingFont>))]
public enum HeadingFont
{
    /// <summary>The same as the text.</summary>
    Same,

    /// <summary>The device's own.</summary>
    System,

    /// <summary>Round ends.</summary>
    Rounded,

    /// <summary>Close to handwriting.</summary>
    Humanist,

    /// <summary>Circles and straight lines.</summary>
    Geometric,

    /// <summary>Narrow.</summary>
    Condensed,

    /// <summary>Serifs, as in a book.</summary>
    Serif,

    /// <summary>Heavy serifs.</summary>
    Slab,

    /// <summary>Every letter as wide as the next.</summary>
    Monospace
}

/// <summary>
/// How heavy headings are. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<HeadingWeight>))]
public enum HeadingWeight
{
    /// <summary>Bold.</summary>
    Bold,

    /// <summary>Between the two.</summary>
    Medium,

    /// <summary>As the text.</summary>
    Regular
}

/// <summary>
/// The line around an image. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<CardOutline>))]
public enum CardOutline
{
    /// <summary>No line.</summary>
    None,

    /// <summary>A faint line.</summary>
    Thin,

    /// <summary>A line in the app's color.</summary>
    Accent
}

/// <summary>
/// The shadow under an image. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<CardShadow>))]
public enum CardShadow
{
    /// <summary>No shadow.</summary>
    None,

    /// <summary>A light shadow.</summary>
    Soft,

    /// <summary>A deep shadow.</summary>
    Strong
}

/// <summary>
/// Where an item's title goes. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TitlePlace>))]
public enum TitlePlace
{
    /// <summary>Under the image.</summary>
    Under,

    /// <summary>Over the lower end of the image.</summary>
    Over
}

/// <summary>
/// The side a title lines up with. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TitleAlign>))]
public enum TitleAlign
{
    /// <summary>The left.</summary>
    Left,

    /// <summary>The center.</summary>
    Center
}

/// <summary>
/// How an image shows how far the viewer is. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ProgressLook>))]
public enum ProgressLook
{
    /// <summary>A bar along the lower edge.</summary>
    Bar,

    /// <summary>An outlined bar inside the image, away from its edges.</summary>
    Floating,

    /// <summary>A ring in a corner.</summary>
    Ring,

    /// <summary>A percentage in a corner.</summary>
    Percent,

    /// <summary>Not at all.</summary>
    None
}

/// <summary>
/// How an image shows that the viewer finished it. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<WatchedLook>))]
public enum WatchedLook
{
    /// <summary>A check mark.</summary>
    Check,

    /// <summary>A dot.</summary>
    Dot,

    /// <summary>A faded image.</summary>
    Dim,

    /// <summary>Not at all.</summary>
    None
}

/// <summary>
/// The corner of an image its mark goes in. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<MarkPlace>))]
public enum MarkPlace
{
    /// <summary>Top right.</summary>
    TopRight,

    /// <summary>Top left.</summary>
    TopLeft,

    /// <summary>Bottom right.</summary>
    BottomRight,

    /// <summary>Bottom left.</summary>
    BottomLeft
}

/// <summary>
/// What a tab shows. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TabContent>))]
public enum TabContent
{
    /// <summary>The icon and the name.</summary>
    Both,

    /// <summary>The icon.</summary>
    Icons,

    /// <summary>The name.</summary>
    Names
}

/// <summary>
/// What the tab bar looks like. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TabBar>))]
public enum TabBar
{
    /// <summary>A bar along the edge.</summary>
    Solid,

    /// <summary>A bar what is under it shows through.</summary>
    Glass,

    /// <summary>A panel clear of the edges.</summary>
    Floating
}

/// <summary>
/// Where the tab bar is on a wide screen. A narrow one always has it at the bottom. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<WideTabs>))]
public enum WideTabs
{
    /// <summary>A narrow bar along the left edge, with each name under its icon.</summary>
    Rail,

    /// <summary>A broad bar along the left edge, with each name beside its icon.</summary>
    Sidebar,

    /// <summary>A bar across the top.</summary>
    Top,

    /// <summary>A bar across the bottom, as on a narrow screen.</summary>
    Bottom,

    /// <summary>A menu that opens from a button beside the title.</summary>
    Menu
}

/// <summary>
/// How the open tab stands out. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TabMark>))]
public enum TabMark
{
    /// <summary>By its color.</summary>
    Color,

    /// <summary>By a pill behind it.</summary>
    Pill,

    /// <summary>By a line at its edge.</summary>
    Line
}

/// <summary>
/// How an item's own page is laid out. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ItemPage>))]
public enum ItemPage
{
    /// <summary>A small image above or beside the title.</summary>
    Simple,

    /// <summary>The artwork across the top, fading into the page under the title.</summary>
    Cinematic,

    /// <summary>The artwork across the top, with the poster over it.</summary>
    CinematicPoster,

    /// <summary>The poster's colors across the top, with the poster over them.</summary>
    CinematicColors
}

/// <summary>
/// How the buttons on an item's page line up. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ButtonRows>))]
public enum ButtonRows
{
    /// <summary>What suits the layout: two rows for the cinematic one on a phone, and one everywhere else.</summary>
    Auto,

    /// <summary>All of them together.</summary>
    One,

    /// <summary>Play on a row of its own, and the rest under it.</summary>
    Two
}

/// <summary>
/// What is behind the player. The first is a new app's.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<PlayerBackground>))]
public enum PlayerBackground
{
    /// <summary>The background of every view.</summary>
    Plain,

    /// <summary>The app's color, fading out.</summary>
    Fade,

    /// <summary>The cover, out of focus.</summary>
    Cover
}
