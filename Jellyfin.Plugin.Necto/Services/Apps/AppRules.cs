using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The rules an app must pass before it is kept, and the tidying it gets.
/// </summary>
public static partial class AppRules
{
    /// <summary>The address the builder's preview is served at, which no app can take.</summary>
    public const string PreviewSlug = "preview";

    /// <summary>The most screens an app holds, which is what a phone's tab bar has room for.</summary>
    public const int MostScreens = 5;

    /// <summary>The most blocks a screen holds.</summary>
    public const int MostBlocks = 30;

    /// <summary>The most items a block shows before its full list.</summary>
    public const int MostItems = 60;

    /// <summary>The most components an app holds.</summary>
    public const int MostComponents = 30;

    /// <summary>The most pieces a component holds.</summary>
    public const int MostPieces = 20;

    private const int MostPicked = 20;
    private const int MostLinks = 30;
    private const int MostValues = 50;
    private const int LongestTitle = 80;
    private const int LongestText = 4000;
    private const int LongestUrl = 2000;

    /// <summary>
    /// The kinds of item a block can show, by Jellyfin's names.
    /// </summary>
    public static readonly IReadOnlyList<string> ItemTypes =
        ["Movie", "Series", "Episode", "BoxSet", "Playlist", "MusicAlbum", "Audio", "AudioBook", "Book", "MusicVideo", "Video"];

    /// <summary>
    /// The buttons as a new app has them, in their order.
    /// </summary>
    public static readonly IReadOnlyList<AppButton> Buttons =
    [
        new(ButtonKind.Play, ButtonLook.Both, ButtonLook.Both, ButtonStyle.Primary),
        new(ButtonKind.StartOver, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
        new(ButtonKind.Shuffle, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
        new(ButtonKind.Download, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
        new(ButtonKind.Favorite, ButtonLook.Icon, ButtonLook.Icon, ButtonStyle.Secondary),
        new(ButtonKind.Played, ButtonLook.Icon, ButtonLook.Icon, ButtonStyle.Secondary),
        new(ButtonKind.Details, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
        new(ButtonKind.Another, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
        new(ButtonKind.Jellyfin, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary)
    ];

    /// <summary>
    /// Finds the first reason an app cannot be kept.
    /// </summary>
    /// <param name="app">The app, already tidied.</param>
    /// <param name="others">Every other app, whose addresses are taken.</param>
    /// <returns>The key of a sentence saying why, or <c>null</c> when it can be kept.</returns>
    public static string? Problem(AppDefinition app, IEnumerable<AppDefinition> others)
    {
        ArgumentNullException.ThrowIfNull(app);
        ArgumentNullException.ThrowIfNull(others);

        if (app.Id == Guid.Empty || app.Name.Length == 0)
        {
            return TranslationKeys.AppsErrorName;
        }

        if (!SlugPattern().IsMatch(app.Slug) || app.Slug == PreviewSlug)
        {
            return TranslationKeys.AppsErrorAddress;
        }

        if (others.Any(o => o.Id != app.Id && string.Equals(o.Slug, app.Slug, StringComparison.Ordinal)))
        {
            return TranslationKeys.AppsErrorAddressTaken;
        }

        if (app.Screens.Count is 0 or > MostScreens)
        {
            return TranslationKeys.AppsErrorScreens;
        }

        if (app.Screens.Any(s => s.Title.Length == 0))
        {
            return TranslationKeys.AppsErrorScreenName;
        }

        if (app.Screens.Any(s => s.Blocks.Count > MostBlocks))
        {
            return TranslationKeys.AppsErrorScreenBlocks;
        }

        if (app.Components.Count > MostComponents || app.Components.Any(c => c.Name.Length == 0 || c.Pieces.Count > MostPieces))
        {
            return TranslationKeys.AppsErrorComponent;
        }

        return app.Screens.SelectMany(s => s.Blocks).SelectMany(b => b.Links).All(l => IsWebAddress(l.Url) && l.Title.Length > 0)
            && app.Components.SelectMany(c => c.Pieces).All(p => p.Kind != PieceKind.Button || p.Target != PieceTarget.Link || IsWebAddress(p.Url))
            ? null
            : TranslationKeys.AppsErrorLinkAddress;
    }

    /// <summary>
    /// Trims an app's text, drops what is not known, and brings every number into its range.
    /// </summary>
    /// <param name="app">The app as it was sent.</param>
    /// <returns>The app to keep.</returns>
    public static AppDefinition Tidy(AppDefinition app)
    {
        ArgumentNullException.ThrowIfNull(app);
        return app with
        {
            Slug = Line(app.Slug, LongestTitle).ToLowerInvariant(),
            Name = Line(app.Name, LongestTitle),
            Color = Color(app.Color, new AppDefinition().Color),
            Symbol = Symbol(app.Symbol),
            IconStyle = Enum.IsDefined(app.IconStyle) ? app.IconStyle : IconStyle.Symbol,
            Screens = Each(app.Screens, Tidy),
            Components = Each(app.Components, Tidy),
            Buttons = Tidy(app.Buttons),
            PlayerArt = Enum.IsDefined(app.PlayerArt) ? app.PlayerArt : CardShape.Auto,
            Style = Tidy(app.Style)
        };
    }

    /// <summary>
    /// Lists every button once in its own order, with the look of a new app for one that is missing or not known.
    /// </summary>
    /// <param name="buttons">The buttons as they were sent or kept.</param>
    /// <returns>All of the buttons.</returns>
    public static IReadOnlyList<AppButton> Tidy(IReadOnlyList<AppButton>? buttons)
        => Buttons.Select(b => List(buttons).FirstOrDefault(k => k is not null && k.Button == b.Button && Enum.IsDefined(k.Narrow) && Enum.IsDefined(k.Wide) && Enum.IsDefined(k.Style)) ?? b).ToList();

    /// <summary>
    /// Brings every setting of a look into its range, with a new app's for one that is not known.
    /// </summary>
    /// <param name="style">The look as it was sent or kept, or <c>null</c> for a new app's.</param>
    /// <returns>The look to use.</returns>
    public static AppStyle Tidy(AppStyle? style)
    {
        var plain = new AppStyle();
        return style is null ? plain : style with
        {
            Theme = Known(style.Theme),
            Background = Color(style.Background, plain.Background),
            Tint = Known(style.Tint),
            Font = Known(style.Font),
            HeadingFont = Known(style.HeadingFont),
            HeadingWeight = Known(style.HeadingWeight),
            TextSize = Math.Clamp(style.TextSize, 80, 140),
            CardCorners = Math.Clamp(style.CardCorners, 0, 32),
            ButtonCorners = Math.Clamp(style.ButtonCorners, 0, 24),
            PanelCorners = Math.Clamp(style.PanelCorners, 0, 32),
            CardSize = Math.Clamp(style.CardSize, 70, 160),
            GridAcross = Math.Clamp(style.GridAcross, 2, 6),
            CardGap = Math.Clamp(style.CardGap, 2, 32),
            CardOutline = Known(style.CardOutline),
            CardShadow = Known(style.CardShadow),
            TitlePlace = Known(style.TitlePlace),
            TitleAlign = Known(style.TitleAlign),
            Progress = Known(style.Progress),
            ProgressSize = Math.Clamp(style.ProgressSize, 2, 12),
            Watched = Known(style.Watched),
            MarkPlace = Known(style.MarkPlace),
            MarkSize = Math.Clamp(style.MarkSize, 75, 175),
            MarkColor = Color(style.MarkColor, plain.MarkColor),
            ItemPage = Known(style.ItemPage),
            ButtonRows = Known(style.ButtonRows),
            TabContent = Known(style.TabContent),
            TabBar = Known(style.TabBar),
            TabMark = Known(style.TabMark),
            PlayerBackground = Known(style.PlayerBackground)
        };
    }

    /// <summary>
    /// Tells whether a link's address is a plain web address, so one can never run a script.
    /// </summary>
    /// <param name="url">The address.</param>
    /// <returns><c>true</c> for an http or https address.</returns>
    internal static bool IsWebAddress(string url)
        => Uri.TryCreate(url, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);

    private static AppScreen Tidy(AppScreen screen) => screen with
    {
        Id = screen.Id == Guid.Empty ? Guid.NewGuid() : screen.Id,
        Title = Line(screen.Title, LongestTitle),
        Symbol = Symbol(screen.Symbol),
        Blocks = Each(screen.Blocks, Tidy)
    };

    private static AppComponent Tidy(AppComponent component) => component with
    {
        Id = component.Id == Guid.Empty ? Guid.NewGuid() : component.Id,
        Name = Line(component.Name, LongestTitle),
        Layout = Known(component.Layout),
        Align = Known(component.Align),
        Background = Known(component.Background),
        ItemId = Picked(component.ItemId),
        Pieces = Each(component.Pieces, Tidy)
    };

    private static AppPiece Tidy(AppPiece piece) => piece with
    {
        Kind = Known(piece.Kind),
        Text = Cut((piece.Text ?? string.Empty).Trim(), LongestText),
        Size = Known(piece.Size),
        Symbol = Symbol(piece.Symbol),
        Shape = Known(piece.Shape),
        ItemId = Picked(piece.ItemId),
        Target = Known(piece.Target),
        ScreenId = Picked(piece.ScreenId),
        Url = Cut((piece.Url ?? string.Empty).Trim(), LongestUrl),
        Style = Known(piece.Style),
        // A component inside a component could hold itself.
        Block = piece.Kind is not (PieceKind.Items or PieceKind.Count) || piece.Block is null ? null : Tidy(piece.Block.Type == BlockType.Component ? piece.Block with { Type = BlockType.PosterRow } : piece.Block)
    };

    private static Guid? Picked(Guid? id) => id == Guid.Empty ? null : id;

    private static AppBlock Tidy(AppBlock block)
    {
        var from = Year(block.YearFrom);
        var to = Year(block.YearTo);
        if (from > to)
        {
            (from, to) = (to, from);
        }

        return block with
        {
            Id = block.Id == Guid.Empty ? Guid.NewGuid() : block.Id,
            Title = Line(block.Title, LongestTitle),
            Text = Cut((block.Text ?? string.Empty).Trim(), LongestText),
            ItemTypes = ItemTypes.Where(t => List(block.ItemTypes).Contains(t, StringComparer.Ordinal)).ToList(),
            LibraryId = Picked(block.LibraryId),
            ComponentId = Picked(block.ComponentId),
            ItemIds = List(block.ItemIds).Where(i => i != Guid.Empty).Distinct().Take(MostPicked).ToList(),
            BrowseBy = Known(block.BrowseBy),
            Requests = Known(block.Requests),
            Genres = Values(block.Genres),
            Tags = Values(block.Tags),
            YearFrom = from,
            YearTo = to,
            MinRating = block.MinRating is > 0 ? Math.Round(Math.Min(block.MinRating.Value, 10), 1) : null,
            Limit = Math.Clamp(block.Limit, 1, MostItems),
            Links = Each(block.Links, l => new AppLink(Line(l.Title, LongestTitle), Cut((l.Url ?? string.Empty).Trim(), LongestUrl))).Take(MostLinks).ToList()
        };
    }

    // The first choice of each setting is a new app's.
    private static T Known<T>(T choice)
        where T : struct, Enum
        => Enum.IsDefined(choice) ? choice : default;

    private static string Color(string? color, string otherwise) => ColorPattern().IsMatch(color ?? string.Empty) ? color!.ToLowerInvariant() : otherwise;

    // A year outside what a film could carry is no limit at all.
    private static int? Year(int? year) => year is >= 1800 and <= 2200 ? year : null;

    // The genres and tags are sent to Jellyfin in one value split by a bar, so none may hold one.
    private static List<string> Values(IReadOnlyList<string>? values)
        => List(values).Select(v => Line(v, LongestTitle)).Where(v => v.Length > 0 && !v.Contains('|', StringComparison.Ordinal)).Distinct(StringComparer.OrdinalIgnoreCase).Take(MostValues).ToList();

    private static string Symbol(string? symbol) => SymbolPattern().IsMatch(symbol ?? string.Empty) ? symbol! : string.Empty;

    private static IReadOnlyList<T> List<T>(IReadOnlyList<T>? list) => list ?? [];

    private static List<T> Each<T>(IReadOnlyList<T>? list, Func<T, T> tidy)
        where T : class
        => List(list).Where(i => i is not null).Select(tidy).ToList();

    private static string Line(string? text, int longest)
        => Cut(string.Join(' ', (text ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)), longest);

    // A cut never splits an emoji or an accented letter.
    private static string Cut(string text, int longest)
        => text.Length <= longest ? text : string.Concat(StringInfo.GetTextElementEnumerator(text).Elements().TakeWhile(e => e.End <= longest).Select(e => e.Text)).TrimEnd();

    private static IEnumerable<(string Text, int End)> Elements(this TextElementEnumerator elements)
    {
        while (elements.MoveNext())
        {
            var text = elements.GetTextElement();
            yield return (text, elements.ElementIndex + text.Length);
        }
    }

    [GeneratedRegex("^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?\\z")]
    private static partial Regex SlugPattern();

    [GeneratedRegex("^#[0-9a-fA-F]{6}\\z")]
    private static partial Regex ColorPattern();

    [GeneratedRegex("^[a-z0-9_]{1,60}\\z")]
    private static partial Regex SymbolPattern();
}
