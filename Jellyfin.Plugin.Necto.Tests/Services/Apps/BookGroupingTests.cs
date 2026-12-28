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
}
