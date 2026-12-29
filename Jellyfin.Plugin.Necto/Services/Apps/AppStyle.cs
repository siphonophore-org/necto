namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// How an app looks. Every setting is a choice or a number in a range, so a look never carries code.
/// </summary>
public sealed record AppStyle
{
    /// <summary>Gets the colors.</summary>
    public AppTheme Theme { get; init; }

    /// <summary>Gets the background of the custom theme, as <c>#rrggbb</c>.</summary>
    public string Background { get; init; } = "#101010";

    /// <summary>Gets how much of the app's color shows at the top of a view.</summary>
    public BackgroundTint Tint { get; init; }

    /// <summary>Gets the font of the text.</summary>
    public AppFont Font { get; init; }

    /// <summary>Gets the font of the headings.</summary>
    public HeadingFont HeadingFont { get; init; }

    /// <summary>Gets how heavy the headings are.</summary>
    public HeadingWeight HeadingWeight { get; init; }

    /// <summary>Gets the size of the text and controls, in percent.</summary>
    public int TextSize { get; init; } = 100;

    /// <summary>Gets how round the images are, in pixels.</summary>
    public int CardCorners { get; init; } = 8;

    /// <summary>Gets how round the buttons and fields are, in pixels.</summary>
    public int ButtonCorners { get; init; } = 8;

    /// <summary>Gets how round the menus and the floating tab bar are, in pixels.</summary>
    public int PanelCorners { get; init; } = 16;

    /// <summary>Gets the size of the images, in percent.</summary>
    public int CardSize { get; init; } = 100;

    /// <summary>Gets how many images a grid has across on a narrow screen.</summary>
    public int GridAcross { get; init; } = 3;

    /// <summary>Gets the space between the images, in pixels.</summary>
    public int CardGap { get; init; } = 12;

    /// <summary>Gets the line around the images.</summary>
    public CardOutline CardOutline { get; init; }

    /// <summary>Gets the shadow under the images.</summary>
    public CardShadow CardShadow { get; init; }

    /// <summary>Gets where the titles go.</summary>
    public TitlePlace TitlePlace { get; init; }

    /// <summary>Gets the side the titles line up with.</summary>
    public TitleAlign TitleAlign { get; init; }

    /// <summary>Gets a value indicating whether a second line, such as the year, shows with a title.</summary>
    public bool ShowDetails { get; init; } = true;

    /// <summary>Gets how progress shows.</summary>
    public ProgressLook Progress { get; init; }

    /// <summary>Gets how thick the progress bar is, in pixels.</summary>
    public int ProgressSize { get; init; } = 4;

    /// <summary>Gets how a finished item shows.</summary>
    public WatchedLook Watched { get; init; }

    /// <summary>Gets a value indicating whether a show counts its unwatched episodes.</summary>
    public bool ShowCount { get; init; } = true;

    /// <summary>Gets the corner the marks go in.</summary>
    public MarkPlace MarkPlace { get; init; }

    /// <summary>Gets the size of the marks, in percent.</summary>
    public int MarkSize { get; init; } = 100;

    /// <summary>Gets the color of the progress and the marks, as <c>#rrggbb</c>, or nothing for the app's own.</summary>
    public string MarkColor { get; init; } = string.Empty;

    /// <summary>Gets how an item's own page is laid out.</summary>
    public ItemPage ItemPage { get; init; }

    /// <summary>Gets how the buttons on an item's page line up.</summary>
    public ButtonRows ButtonRows { get; init; }

    /// <summary>Gets a value indicating whether an item's page lists its cast.</summary>
    public bool ShowCast { get; init; } = true;

    /// <summary>Gets a value indicating whether an item's page suggests similar items.</summary>
    public bool ShowSimilar { get; init; } = true;

    /// <summary>Gets what a tab shows.</summary>
    public TabContent TabContent { get; init; }

    /// <summary>Gets what the tab bar looks like.</summary>
    public TabBar TabBar { get; init; }

    /// <summary>Gets where the tab bar is on a wide screen.</summary>
    public WideTabs WideTabs { get; init; }

    /// <summary>Gets how the open tab stands out.</summary>
    public TabMark TabMark { get; init; }

    /// <summary>Gets what is behind the player.</summary>
    public PlayerBackground PlayerBackground { get; init; }
}
