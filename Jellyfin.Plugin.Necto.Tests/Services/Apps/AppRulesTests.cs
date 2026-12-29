using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public class AppRulesTests
{
    internal static AppDefinition App(string slug = "movies", params AppBlock[] blocks) => new()
    {
        Id = Guid.NewGuid(),
        Slug = slug,
        Name = "Movies",
        Screens = [new AppScreen { Id = Guid.NewGuid(), Title = "Home", Blocks = blocks }]
    };

    private static string? Problem(AppDefinition app, params AppDefinition[] others) => AppRules.Problem(AppRules.Tidy(app), others);

    private static AppBlock Tidied(AppBlock block) => AppRules.Tidy(App("movies", block)).Screens[0].Blocks[0];

    [Theory]
    [InlineData("movies")]
    [InlineData("a")]
    [InlineData("movie-night-2")]
    [InlineData(" Movies ")]
    public void AGoodAddressIsKept(string slug) => Assert.Null(Problem(App(slug)));

    [Theory]
    [InlineData("")]
    [InlineData("preview")]
    [InlineData("Preview")]
    [InlineData("-movies")]
    [InlineData("movies-")]
    [InlineData("my movies")]
    [InlineData("../movies")]
    [InlineData("a/b")]
    [InlineData("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")]
    public void ABadAddressIsRefused(string slug) => Assert.Equal(TranslationKeys.AppsErrorAddress, Problem(App(slug)));

    [Fact]
    public void AnAddressBelongsToOneApp()
    {
        var first = App();
        Assert.Equal(TranslationKeys.AppsErrorAddressTaken, Problem(App(), first));
        Assert.Null(Problem(first with { Name = "Films" }, first));
    }

    [Fact]
    public void AnAppNeedsANameAndNamedScreens()
    {
        Assert.Equal(TranslationKeys.AppsErrorName, Problem(App() with { Name = "  " }));
        Assert.Equal(TranslationKeys.AppsErrorScreens, Problem(App() with { Screens = [] }));
        Assert.Equal(TranslationKeys.AppsErrorScreens, Problem(App() with { Screens = Enumerable.Repeat(new AppScreen { Title = "A" }, 6).ToList() }));
        Assert.Equal(TranslationKeys.AppsErrorScreenName, Problem(App() with { Screens = [new AppScreen()] }));
        Assert.Equal(TranslationKeys.AppsErrorScreenBlocks, Problem(App("movies", Enumerable.Repeat(new AppBlock(), 31).ToArray())));
    }

    [Theory]
    [InlineData("https://example.com/a?b=c", true)]
    [InlineData("http://192.168.1.2:5055", true)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("data:text/html,x", false)]
    [InlineData("/web/", false)]
    [InlineData("", false)]
    public void ALinkIsAWebAddress(string url, bool good)
        => Assert.Equal(good ? null : TranslationKeys.AppsErrorLinkAddress, Problem(App("movies", new AppBlock { Type = BlockType.Links, Links = [new AppLink("Site", url)] })));

    [Fact]
    public void TidyingBringsEverySettingIntoRange()
    {
        var block = Tidied(new AppBlock
        {
            Title = "  Scary\n films ",
            ItemTypes = ["Person", "Movie", "Movie"],
            Genres = ["Horror", "horror", " ", "a|b"],
            YearFrom = 1999,
            YearTo = 1980,
            MinRating = 40,
            Limit = 5000,
            LibraryId = Guid.Empty
        });
        Assert.Equal("Scary films", block.Title);
        Assert.Equal(["Movie"], block.ItemTypes);
        Assert.Equal(["Horror"], block.Genres);
        Assert.Equal((1980, 1999), (block.YearFrom!.Value, block.YearTo!.Value));
        Assert.Equal(10, block.MinRating);
        Assert.Equal(AppRules.MostItems, block.Limit);
        Assert.Null(block.LibraryId);
        Assert.NotEqual(Guid.Empty, block.Id);
        Assert.Equal((null, null, null, 1), Tidied(new AppBlock { YearFrom = 0, YearTo = 99999, MinRating = -1, Limit = 0 }) is var b ? (b.YearFrom, b.YearTo, b.MinRating, b.Limit) : default);
    }

    [Fact]
    public void MissingListsAndTextAreEmpty()
    {
        var app = AppRules.Tidy(new AppDefinition { Id = Guid.NewGuid(), Name = null!, Slug = null!, Color = null!, Symbol = null!, Screens = [new AppScreen { Title = null!, Symbol = null!, Blocks = [new AppBlock { Title = null!, Text = null!, ItemTypes = null!, Genres = null!, Tags = null!, Links = null! }, null!] }] });
        Assert.Equal("#00a4dc", app.Color);
        Assert.Empty(Assert.Single(app.Screens[0].Blocks).Links);
        Assert.Empty(AppRules.Tidy(app with { Screens = null! }).Screens);
    }

    [Theory]
    [InlineData(CardShape.Wide, CardShape.Wide)]
    [InlineData((CardShape)9, CardShape.Auto)]
    public void OnlyAKnownCoverShapeIsKept(CardShape sent, CardShape kept) => Assert.Equal(kept, AppRules.Tidy(App() with { PlayerArt = sent }).PlayerArt);

    [Fact]
    public void AStyleIsBroughtIntoRange()
    {
        var plain = new AppStyle();
        Assert.Equal(plain, AppRules.Tidy(App() with { Style = null! }).Style);
        Assert.Equal(plain, AppRules.Tidy(plain));

        var sent = new AppStyle { Theme = (AppTheme)99, Font = AppFont.Serif, Background = "url(x)", MarkColor = "#FF0000", WideTabs = WideTabs.Top, CardCorners = 900, TextSize = -4, ShowCount = false };
        Assert.Equal(plain with { Font = AppFont.Serif, MarkColor = "#ff0000", WideTabs = WideTabs.Top, CardCorners = 32, TextSize = 80, ShowCount = false }, AppRules.Tidy(sent));
        Assert.Equal(WideTabs.Rail, AppRules.Tidy(new AppStyle { WideTabs = (WideTabs)9 }).WideTabs);
    }

    [Fact]
    public void AComponentIsTidied()
    {
        var piece = new AppPiece { Kind = PieceKind.Items, Text = " Hi ", Symbol = "../x", ItemId = Guid.Empty, Block = new AppBlock { Type = BlockType.Component, Limit = 900 } };
        var made = Assert.Single(AppRules.Tidy(App() with { Components = [new AppComponent { Name = " Hero ", Layout = (PieceLayout)9, Pieces = [piece, null!, piece with { Kind = PieceKind.Text }] }, null!] }).Components);
        Assert.NotEqual(Guid.Empty, made.Id);
        Assert.Equal(("Hero", PieceLayout.Stack, 2), (made.Name, made.Layout, made.Pieces.Count));
        // A component never holds a component.
        Assert.Equal((BlockType.PosterRow, AppRules.MostItems), (made.Pieces[0].Block!.Type, made.Pieces[0].Block!.Limit));
        Assert.Equal(("Hi", null, null), (made.Pieces[1].Text, made.Pieces[1].ItemId, made.Pieces[1].Block));
        Assert.Empty(AppRules.Tidy(App() with { Components = null! }).Components);
        // A count keeps its filters, since it says how many items match them.
        var count = AppRules.Tidy(App() with { Components = [new AppComponent { Pieces = [new AppPiece { Kind = PieceKind.Count, Block = new AppBlock { Type = BlockType.Progress, Genres = ["Drama"] } }] }] });
        Assert.Equal("Drama", Assert.Single(count.Components[0].Pieces[0].Block!.Genres));
    }

    [Fact]
    public void AComponentNeedsANameAndGoodAddresses()
    {
        static AppDefinition With(AppPiece piece, string name = "Hero") => App() with { Components = [new AppComponent { Name = name, Pieces = [piece] }] };
        var button = new AppPiece { Kind = PieceKind.Button, Target = PieceTarget.Link };
        Assert.Equal(TranslationKeys.AppsErrorComponent, Problem(With(new AppPiece(), " ")));
        Assert.Equal(TranslationKeys.AppsErrorComponent, Problem(App() with { Components = [new AppComponent { Name = "Hero", Pieces = Enumerable.Repeat(new AppPiece(), 21).ToList() }] }));
        Assert.Equal(TranslationKeys.AppsErrorLinkAddress, Problem(With(button with { Url = "javascript:alert(1)" })));
        Assert.Null(Problem(With(button with { Url = "https://example.com" })));
        Assert.Null(Problem(With(button with { Target = PieceTarget.Screen })));
    }

    [Fact]
    public void PickedItemsAreKeptOnceInTheirOrder()
    {
        var (first, second) = (Guid.NewGuid(), Guid.NewGuid());
        var block = Tidied(new AppBlock { Type = BlockType.Featured, ItemIds = [second, Guid.Empty, first, second], BrowseBy = (BrowseKind)9 });
        Assert.Equal([second, first], block.ItemIds);
        Assert.Equal(BrowseKind.Genres, block.BrowseBy);
    }

    [Fact]
    public void ACutKeepsAnEmojiWhole()
        => Assert.Equal(new string('a', 79), AppRules.Tidy(App() with { Name = new string('a', 79) + "😀" }).Name);
}
