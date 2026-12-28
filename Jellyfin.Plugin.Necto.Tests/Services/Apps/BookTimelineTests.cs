using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public class BookTimelineTests
{
    private static readonly DateTime Noon = new(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);

    private static BookGroup Book(params long[] lengths)
        => new(Guid.NewGuid(), "Book", lengths.Select((l, i) => new BookPart(Guid.NewGuid(), "File " + (i + 1), Guid.Empty, null, null, null, null, "x", l)).ToList());

    [Fact]
    public void FilesFollowEachOther()
        => Assert.Equal([0, 100, 150], BookTimeline.Files(Book(100, 50, 25)).Select(f => f.Start));

    [Fact]
    public void EachFileOfASplitBookIsAChapterUnlessItHasItsOwn()
    {
        var book = Book(100, 50);
        var chapters = BookTimeline.Chapters(book, id => id == book.Parts[1].Id ? [new("Two A", 0), new("Two B", 20)] : []);
        Assert.Equal([("File 1", 0L), ("Two A", 100L), ("Two B", 120L)], chapters.Select(c => (c.Name!, c.Start)));
    }

    [Fact]
    public void ASingleFileWithoutChaptersHasNone() => Assert.Empty(BookTimeline.Chapters(Book(100), _ => []));

    [Fact]
    public void AChapterPastTheEndIsLeftOut()
        => Assert.Equal(2, BookTimeline.Chapters(Book(100), _ => [new("A", 0), new("B", 50), new("C", 100)]).Count);

    [Fact]
    public void ALaterPlaceFromAnotherAppWinsOnTheWholeTimeline()
    {
        var book = Book(100, 50);
        var kept = new Place { Position = 10, At = Noon, Speed = 1.5 };
        var latest = BookTimeline.Latest(book, kept, new Dictionary<Guid, (long, DateTime)> { [book.Parts[1].Id] = (20, Noon.AddMinutes(5)) });
        Assert.Equal(120, latest!.Position);
        Assert.Equal(1.5, latest.Speed);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(-60)]
    public void ItsOwnReportOrAnOlderPlaceNeverWins(int minutes)
    {
        var book = Book(100);
        var kept = new Place { Position = 10, At = Noon };
        Assert.Same(kept, BookTimeline.Latest(book, kept, new Dictionary<Guid, (long, DateTime)> { [book.Parts[0].Id] = (90, Noon.AddMinutes(minutes)) }));
    }

    [Fact]
    public void ABookNeverStartedHasNoPlace() => Assert.Null(BookTimeline.Latest(Book(100), null, new Dictionary<Guid, (long, DateTime)>()));
}
