using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public class BookGroupingTests
{
    private static readonly Guid Folder = Guid.NewGuid();

    private static BookPart Part(string file, string? album = null, int? track = null, string? folder = "Harbor Tales", int? disc = null, string? name = null)
        => new(Guid.NewGuid(), name ?? file, Folder, folder, album, disc, track, "/books/" + file, 100);

    [Fact]
    public void FilesOfOneAlbumAreOneBookInTrackOrder()
    {
        var book = Assert.Single(BookGrouping.Group([Part("b.mp3", "Tales", 2), Part("a.mp3", "Tales", 3), Part("c.mp3", "Tales", 1)]));
        Assert.Equal("Tales", book.Title);
        Assert.Equal([1, 2, 3], book.Parts.Select(p => p.Track!.Value));
        Assert.Equal(300, book.Ticks);
    }

    [Fact]
    public void DiscsComeBeforeTracks()
    {
        var book = Assert.Single(BookGrouping.Group([Part("a.mp3", "T", 1, disc: 2), Part("b.mp3", "T", 2, disc: 1), Part("c.mp3", "T", 1, disc: 1)]));
        Assert.Equal(["/books/c.mp3", "/books/b.mp3", "/books/a.mp3"], book.Parts.Select(p => p.Path));
    }

    [Fact]
    public void RepeatedTrackNumbersFallBackToTheFileNames()
    {
        var book = Assert.Single(BookGrouping.Group([Part("Part 10.mp3", "T", 1), Part("Part 2.mp3", "T", 1)]));
        Assert.Equal(["/books/Part 2.mp3", "/books/Part 10.mp3"], book.Parts.Select(p => p.Path));
    }

    [Theory]
    [InlineData("Short Crossing Part 01.mp3", "Short Crossing Part 02.mp3")]
    [InlineData("Short Crossing (Part 1 of 2).mp3", "Short Crossing (Part 2 of 2).mp3")]
    [InlineData("Short Crossing - CD1.mp3", "Short Crossing - CD2.mp3")]
    public void UntaggedPartsAreOneBookNamedWithoutThePart(string first, string second)
        => Assert.Equal("Short Crossing", Assert.Single(BookGrouping.Group([Part(first), Part(second)])).Title);

    [Fact]
    public void UntaggedNumberedFilesTakeTheFoldersName()
        => Assert.Equal("Harbor Tales", Assert.Single(BookGrouping.Group([Part("01 - The Quay.mp3"), Part("02 - Gulls.mp3")])).Title);

    [Fact]
    public void NumberedFilesLooseInTheLibraryStayApart()
        => Assert.Equal(2, BookGrouping.Group([Part("1984.m4b", folder: null), Part("2001 A Space Odyssey.m4b", folder: null)]).Count);

    [Fact]
    public void DifferentBooksInOneFolderStayApart()
        => Assert.Equal(2, BookGrouping.Group([Part("Emma.m4b"), Part("Persuasion.m4b")]).Count);

    [Fact]
    public void ASingleFileKeepsItsItemIdAndASplitBookKeepsItsOwnAsItGrows()
    {
        var one = Part("Emma.m4b");
        Assert.Equal(one.Id, Assert.Single(BookGrouping.Group([one])).Id);
        var parts = new[] { Part("a.mp3", "T", 1), Part("b.mp3", "T", 2) };
        Assert.Equal(BookGrouping.Group(parts).Single().Id, BookGrouping.Group([.. parts, Part("0.mp3", "T", 0)]).Single().Id);
    }

    [Theory]
    [InlineData(null, null, "Chamber of Secrets")]
    [InlineData(1, 1, "Chamber of Secrets")]
    [InlineData(1, 2, "Chamber of Secrets")]
    [InlineData(1, null, "Chamber of Secrets")]
    [InlineData(null, null, null)]
    public void TwoEditionsInOneFolderAreTwoBooks(int? first, int? second, string? album)
    {
        var plain = Part("Chamber of Secrets (1998).m4b", album, first, name: "Chamber of Secrets");
        var cast = Part("Chamber of Secrets (1998) - [Full Cast].m4b", album, second, name: "Chamber of Secrets");
        var books = BookGrouping.Group([cast, plain]).ToDictionary(b => b.Id, b => b.Title);
        Assert.Equal(2, books.Count);
        Assert.Equal("Chamber of Secrets", books[plain.Id]);
        Assert.Equal("Chamber of Secrets [Full Cast]", books[cast.Id]);
    }

    [Fact]
    public void AnEditionNamedWithoutBracketsIsItsOwnBook()
        => Assert.Equal(["Dune", "Dune [Dramatized]"], BookGrouping.Group([Part("Dune.m4b", "Dune", name: "Dune"), Part("Dune - Dramatized.m4b", "Dune", name: "Dune")]).Select(b => b.Title).Order());

    [Fact]
    public void AnEditionInPartsKeepsItsParts()
    {
        var books = BookGrouping.Group([Part("Dune Part 1.mp3", "Dune", 1), Part("Dune Part 2.mp3", "Dune", 2), Part("Dune Part 1 [Full Cast].mp3", "Dune", 1), Part("Dune Part 2 [Full Cast].mp3", "Dune", 2)]);
        Assert.Equal(["Dune", "Dune [Full Cast]"], books.Select(b => b.Title).Order());
        Assert.All(books, b => Assert.Equal(2, b.Parts.Count));
        Assert.Equal(2, books.Select(b => b.Id).Distinct().Count());
    }

    [Fact]
    public void AMarkOnOneChapterDoesNotSplitABook()
        => Assert.Single(BookGrouping.Group([Part("01 - The Quay.mp3", "Tales"), Part("02 - Gulls [Bonus].mp3", "Tales"), Part("03 - Low Tide (Reprise).mp3", "Tales")]));

    [Fact]
    public void AnAlbumOfUnnumberedFilesIsStillOneBook()
        => Assert.Single(BookGrouping.Group([Part("The Quay.mp3", "Tales"), Part("Gulls [Bonus].mp3", "Tales"), Part("Low Tide.mp3", "Tales")]));

    [Fact]
    public void AnEditionWithoutTheYearIsItsOwnBook()
        => Assert.Equal(2, BookGrouping.Group([Part("Dune (1965).m4b", "Dune", 1), Part("Dune [Full Cast].m4b", "Dune", 2)]).Count);

    [Theory]
    [InlineData("mp3")]
    [InlineData("mp4")]
    [InlineData("m4a")]
    public void AnAlbumOfFilesNamedAfterTheirChaptersIsOneBook(string kind)
        => Assert.Equal(3, Assert.Single(BookGrouping.Group([Part("The Quay." + kind, "Tales", 1), Part("Gulls." + kind, "Tales", 2), Part("Low Tide." + kind, "Tales", 3)])).Parts.Count);

    [Theory]
    [InlineData("Emma.m4b", "Persuasion.m4b", "Austen")]
    [InlineData("Harry Potter 1 - Stone.m4b", "Harry Potter 2 - Chamber.m4b", "Harry Potter")]
    [InlineData("01 - Stone.m4b", "02 - Chamber.M4B", "Harry Potter")]
    [InlineData("01 - Stone.m4b", "02 - Chamber.m4b", null)]
    public void AnM4BIsAWholeBook(string first, string second, string? album)
        => Assert.All(BookGrouping.Group([Part(first, album, 1), Part(second, album, 2)]), b => Assert.Single(b.Parts));

    [Theory]
    [InlineData("Dune Part 1.m4b", "Dune Part 2.m4b", "Dune")]
    [InlineData("Dune Part 1.m4b", "Dune Part 2.m4b", null)]
    [InlineData("Dune - Part 1 - Arrakis.m4b", "Dune - Part 2 - The Prophet.m4b", "Dune")]
    [InlineData("Dune (1 of 2).m4b", "Dune (2 of 2).m4b", "Dune")]
    [InlineData("01 - Dune.m4b", "02 - Dune.m4b", "Dune")]
    [InlineData("01.m4b", "02.m4b", "Dune")]
    [InlineData("Dune (1965) CD1 [Full Cast].m4b", "Dune (1965) CD2 [Full Cast].m4b", null)]
    public void AnM4BSplitIntoNumberedPartsIsOneBook(string first, string second, string? album)
    {
        var book = Assert.Single(BookGrouping.Group([Part(second, album), Part(first, album)]));
        Assert.Equal("Dune", book.Title);
        Assert.Equal(["/books/" + first, "/books/" + second], book.Parts.Select(p => p.Path));
    }

    [Fact]
    public void AnM4BNextToTheSameBookInFilesIsItsOwnBook()
    {
        var books = BookGrouping.Group([Part("Dune.m4b", "Dune"), Part("Dune 01.mp3", "Dune", 1), Part("Dune 02.mp3", "Dune", 2)]);
        Assert.Equal([1, 2], books.Select(b => b.Parts.Count).Order());
    }

    [Fact]
    public void EveryBookOfAFolderHasItsOwnId()
    {
        string[] names = ["Dune Part 1", "Dune Part 2", "Dune Part 1 [Full Cast]", "Dune Part 2 [Full Cast]"];
        var books = BookGrouping.Group(names.SelectMany(n => new[] { Part(n + ".m4b", "Dune"), Part(n + ".mp3", "Dune") }));
        Assert.Equal(4, books.Select(b => b.Id).Distinct().Count());
        Assert.All(books, b => Assert.Equal(2, b.Parts.Count));
    }
}
