using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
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

    /// <summary>The most services an app holds, and the most calls one of them has.</summary>
    public const int MostServices = 20;

    /// <summary>The most values, buttons, fields, or facts one block or button holds.</summary>
    public const int MostParts = 30;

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
        new(ButtonKind.Queue, ButtonLook.Icon, ButtonLook.Both, ButtonStyle.Secondary),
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

        if (ServiceProblem(app) is { } problem)
        {
            return problem;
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
            Style = Tidy(app.Style),
            Services = Each(app.Services, Tidy),
            Player = Tidy(app.Player)
        };
    }

    /// <summary>
    /// Brings what the players offer into its range.
    /// </summary>
    /// <param name="player">The choices as they were sent or kept, or <c>null</c> for a new app's.</param>
    /// <returns>The choices to use.</returns>
    public static AppPlayer Tidy(AppPlayer? player)
        => player is null ? new AppPlayer() : player with { Intros = Known(player.Intros), Next = Known(player.Next), Hidden = List(player.Hidden).Where(Enum.IsDefined).Distinct().ToList() };

    /// <summary>
    /// Tells whether a body is JSON, whose fields each stay in their own place.
    /// </summary>
    /// <param name="body">The body.</param>
    /// <param name="json">What it holds.</param>
    /// <returns><c>true</c> for an object or a list.</returns>
    internal static bool IsJson(string body, out JsonNode? json)
    {
        json = null;
        if (body.Length == 0 || body[0] is not ('{' or '['))
        {
            return false;
        }

        try
        {
            json = JsonNode.Parse(body);
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static string? ServiceProblem(AppDefinition app)
    {
        if (app.Services.Count > MostServices || app.Services.Any(s => s.Name.Length == 0 || s.Calls.Count > MostServices || s.Calls.Any(c => c.Name.Length == 0)))
        {
            return TranslationKeys.AppsErrorService;
        }

        if (app.Services.Any(s => s.Url.Length > 0 && !IsWebAddress(s.Url)))
        {
            return TranslationKeys.AppsErrorServiceAddress;
        }

        var calls = app.Services.SelectMany(s => s.Calls).ToList();
        if (calls.Any(c => c.Body.Length > 0 && c.Body[0] is '{' or '[' && !IsJson(c.Body, out _)))
        {
            return TranslationKeys.AppsErrorCallBody;
        }

        return calls.Any(c => c.Records is { } r && !StorePattern().IsMatch(r.Store)) ? TranslationKeys.AppsErrorRecordsName : null;
    }

    private static AppService Tidy(AppService service) => service with
    {
        Id = service.Id == Guid.Empty ? Guid.NewGuid() : service.Id,
        Name = Line(service.Name, LongestTitle),
        Url = Plain(service.Url, LongestUrl),
        Login = Known(service.Login),
        Username = Plain(service.Username, LongestUrl),
        Header = Header(service.Header),
        Secret = service.Secret ?? string.Empty,
        SessionHeader = Header(service.SessionHeader),
        Calls = Each(service.Calls, Tidy)
    };

    private static AppCall Tidy(AppCall call) => call with
    {
        Id = call.Id == Guid.Empty ? Guid.NewGuid() : call.Id,
        Name = Line(call.Name, LongestTitle),
        Method = Known(call.Method),
        Path = Plain(call.Path, LongestUrl),
        Body = Plain(call.Body, LongestText * 4),
        ItemsAt = Plain(call.ItemsAt, LongestTitle),
        Success = Plain(call.Success, LongestUrl),
        ErrorAt = Plain(call.ErrorAt, LongestTitle),
        Each = Plain(call.Each, LongestUrl),
        Records = call.Records is null ? null : call.Records with
        {
            Store = Plain(call.Records.Store, LongestTitle).ToLowerInvariant(),
            Use = Known(call.Records.Use),
            Key = Plain(call.Records.Key, LongestTitle),
            Match = Plain(call.Records.Match, LongestUrl),
            Label = Plain(call.Records.Label, LongestUrl),
            Data = Pairs(call.Records.Data)
        }
    };

    private static AppAction Tidy(AppAction action) => action with
    {
        Id = action.Id == Guid.Empty ? Guid.NewGuid() : action.Id,
        Label = Line(action.Label, LongestTitle),
        Symbol = Symbol(action.Symbol),
        Style = Enum.IsDefined(action.Style) ? action.Style : ButtonStyle.Secondary,
        Does = Known(action.Does),
        CallId = Picked(action.CallId),
        ScreenId = Picked(action.ScreenId),
        Url = Plain(action.Url, LongestUrl),
        When = Plain(action.When, LongestUrl),
        Ask = Plain(action.Ask, LongestUrl),
        Done = Plain(action.Done, LongestUrl),
        Fields = Each(action.Fields, f => f with
        {
            Key = Plain(f.Key, LongestTitle), Label = Line(f.Label, LongestTitle), Kind = Known(f.Kind), Value = Plain(f.Value, LongestText), Help = Plain(f.Help, LongestText), When = Plain(f.When, LongestUrl), CallId = Picked(f.CallId), Options = Pairs(f.Options, 200)
        }).Where(f => f.Key.Length > 0).Take(MostParts).ToList(),
        Audience = Known(action.Audience)
    };

    private static AppTile Tidy(AppTile tile) => tile with
    {
        Label = Line(tile.Label, LongestTitle), Symbol = Symbol(tile.Symbol), CallId = Picked(tile.CallId), Value = Plain(tile.Value, LongestUrl), Share = Plain(tile.Share, LongestUrl),
        Most = Plain(tile.Most, LongestUrl), Good = Plain(tile.Good, LongestUrl), Bad = Plain(tile.Bad, LongestUrl)
    };

    private static AppRow Tidy(AppRow? row) => row is null ? new AppRow() : row with
    {
        Title = Plain(row.Title, LongestUrl), Line = Plain(row.Line, LongestUrl), Note = Plain(row.Note, LongestUrl), Badge = Plain(row.Badge, LongestUrl), Good = Plain(row.Good, LongestUrl), Bad = Plain(row.Bad, LongestUrl),
        Symbol = Symbol(row.Symbol), Share = Plain(row.Share, LongestUrl), Most = Plain(row.Most, LongestUrl), When = Plain(row.When, LongestUrl), Sort = Plain(row.Sort, LongestUrl), Facts = Pairs(row.Facts)
    };

    private static List<AppPair> Pairs(IReadOnlyList<AppPair>? pairs, int most = MostParts)
        => Each(pairs, p => new AppPair(Plain(p.Key, LongestUrl), Plain(p.Value, LongestUrl))).Where(p => p.Key.Length > 0).Take(most).ToList();

    private static string Header(string? name) => HeaderPattern().IsMatch(name ?? string.Empty) ? name! : string.Empty;

    private static string Plain(string? text, int longest) => Cut((text ?? string.Empty).Trim(), longest);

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
            WideTabs = Known(style.WideTabs),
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
            Width = Known(block.Width),
            Audience = Known(block.Audience),
            CallId = Picked(block.CallId),
            Refresh = block.Refresh <= 0 ? 0 : Math.Clamp(block.Refresh, 2, 3600),
            View = Known(block.View),
            Row = Tidy(block.Row),
            Tiles = Each(block.Tiles, Tidy).Take(MostParts).ToList(),
            Actions = Each(block.Actions, Tidy).Take(MostParts).ToList(),
            Chart = Known(block.Chart),
            Show = Known(block.Show),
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

    [GeneratedRegex("^[A-Za-z0-9-]{1,80}\\z")]
    private static partial Regex HeaderPattern();

    [GeneratedRegex("^[a-z0-9]([a-z0-9-]{0,18}[a-z0-9])?\\z")]
    private static partial Regex StorePattern();
}
