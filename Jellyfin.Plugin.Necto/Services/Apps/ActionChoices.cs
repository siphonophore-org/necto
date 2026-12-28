using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What a button in a block does.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ActionDoes>))]
public enum ActionDoes
{
    /// <summary>Runs a call.</summary>
    Call,

    /// <summary>Opens a screen.</summary>
    Screen,

    /// <summary>Opens a web address.</summary>
    Link
}

/// <summary>
/// The kinds of field in a form.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<FieldKind>))]
public enum FieldKind
{
    /// <summary>One line.</summary>
    Text,

    /// <summary>More than one line.</summary>
    LongText,

    /// <summary>A number.</summary>
    Number,

    /// <summary>One of a few options.</summary>
    Choice,

    /// <summary>On or off.</summary>
    Switch,

    /// <summary>A picture from the device.</summary>
    Picture,

    /// <summary>A day.</summary>
    Date,

    /// <summary>Not shown.</summary>
    Hidden,

    /// <summary>Words, with nothing to enter.</summary>
    Note,

    /// <summary>What a call answers with, line by line, with nothing to enter.</summary>
    List
}

/// <summary>
/// Who sees a part of an app.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<AppAudience>))]
public enum AppAudience
{
    /// <summary>Everyone who may open the app.</summary>
    Everyone,

    /// <summary>Only administrators.</summary>
    Administrators
}

/// <summary>
/// How much of a wide screen a block takes.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<BlockWidth>))]
public enum BlockWidth
{
    /// <summary>All of it.</summary>
    Full,

    /// <summary>Half of it.</summary>
    Half,

    /// <summary>A third of it.</summary>
    Third
}

/// <summary>
/// How a live list is drawn.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<RowsView>))]
public enum RowsView
{
    /// <summary>One line for each row.</summary>
    Lines,

    /// <summary>One card for each row.</summary>
    Cards,

    /// <summary>A table.</summary>
    Table
}

/// <summary>
/// How a chart is drawn.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<ChartKind>))]
public enum ChartKind
{
    /// <summary>A bar for each row.</summary>
    Bars,

    /// <summary>A ring with a part for each row.</summary>
    Donut,

    /// <summary>A line through the rows.</summary>
    Line
}

/// <summary>
/// Which sessions a Sessions block shows.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<SessionsShow>))]
public enum SessionsShow
{
    /// <summary>Those that play something.</summary>
    Playing,

    /// <summary>Everyone who used the server in the last minutes.</summary>
    Active
}
