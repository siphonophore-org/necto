using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One block on a screen. A block reads only the settings its type uses, and the rest keep their defaults.
/// </summary>
public sealed record AppBlock
{
    /// <summary>Gets the block's id, which its full list is opened by.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets the kind of block.</summary>
    public BlockType Type { get; init; }

    /// <summary>Gets the heading over the block.</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>Gets the paragraph of a Text block.</summary>
    public string Text { get; init; } = string.Empty;

    /// <summary>Gets the kinds of item shown, by Jellyfin's names.</summary>
    public IReadOnlyList<string> ItemTypes { get; init; } = [];

    /// <summary>Gets the library items come from, or <c>null</c> for every library the viewer can see.</summary>
    public Guid? LibraryId { get; init; }

    /// <summary>Gets the genres to match, where one is enough.</summary>
    public IReadOnlyList<string> Genres { get; init; } = [];

    /// <summary>Gets the tags to match, where one is enough.</summary>
    public IReadOnlyList<string> Tags { get; init; } = [];

    /// <summary>Gets the earliest year, or <c>null</c> for no limit.</summary>
    public int? YearFrom { get; init; }

    /// <summary>Gets the latest year, or <c>null</c> for no limit.</summary>
    public int? YearTo { get; init; }

    /// <summary>Gets the lowest community rating, or <c>null</c> for no limit.</summary>
    public double? MinRating { get; init; }

    /// <summary>Gets which items to keep by whether the viewer has watched them.</summary>
    public WatchedFilter Watched { get; init; }

    /// <summary>Gets a value indicating whether only the viewer's favorites are shown.</summary>
    public bool FavoritesOnly { get; init; }

    /// <summary>Gets what the items are ordered by.</summary>
    public BlockSort Sort { get; init; }

    /// <summary>Gets a value indicating whether the order runs from high to low.</summary>
    public bool Descending { get; init; }

    /// <summary>Gets how many items the screen shows before its full list.</summary>
    public int Limit { get; init; } = 12;

    /// <summary>Gets the shape items are drawn in.</summary>
    public CardShape Shape { get; init; }

    /// <summary>Gets a value indicating whether each item's title is under its image.</summary>
    public bool ShowTitles { get; init; } = true;

    /// <summary>Gets what a Continue block shows.</summary>
    public ContinueFeed Feed { get; init; }

    /// <summary>Gets the links of a Links block.</summary>
    public IReadOnlyList<AppLink> Links { get; init; } = [];

    /// <summary>Gets the items of a Featured block picked by hand, or none to take what its filters match.</summary>
    public IReadOnlyList<Guid> ItemIds { get; init; } = [];

    /// <summary>Gets a value indicating whether a Featured block moves to its next item by itself.</summary>
    public bool Rotate { get; init; } = true;

    /// <summary>Gets what a Browse block has a tile for.</summary>
    public BrowseKind BrowseBy { get; init; }

    /// <summary>Gets what a Requests block shows.</summary>
    public RequestsShow Requests { get; init; }

    /// <summary>Gets the component a Component block shows.</summary>
    public Guid? ComponentId { get; init; }

    /// <summary>Gets how much of a wide screen it takes.</summary>
    public BlockWidth Width { get; init; }

    /// <summary>Gets who sees it.</summary>
    public AppAudience Audience { get; init; }

    /// <summary>Gets the call it reads.</summary>
    public Guid? CallId { get; init; }

    /// <summary>Gets how many seconds pass before it is read again, or 0 for never.</summary>
    public int Refresh { get; init; }

    /// <summary>Gets how a live list is drawn.</summary>
    public RowsView View { get; init; }

    /// <summary>Gets how each row is drawn.</summary>
    public AppRow Row { get; init; } = new();

    /// <summary>Gets a value indicating whether a live list has a search box.</summary>
    public bool Searchable { get; init; }

    /// <summary>Gets a value indicating whether the service does the searching. Its call then reads what was typed as <c>{search}</c>.</summary>
    public bool Finds { get; init; }

    /// <summary>Gets the values or lights.</summary>
    public IReadOnlyList<AppTile> Tiles { get; init; } = [];

    /// <summary>Gets the buttons, on each row of a live list.</summary>
    public IReadOnlyList<AppAction> Actions { get; init; } = [];

    /// <summary>Gets how a chart is drawn.</summary>
    public ChartKind Chart { get; init; }

    /// <summary>Gets which sessions are shown.</summary>
    public SessionsShow Show { get; init; }

    /// <summary>Gets the day a Clock block counts down to.</summary>
    public DateOnly? Until { get; init; }
}
