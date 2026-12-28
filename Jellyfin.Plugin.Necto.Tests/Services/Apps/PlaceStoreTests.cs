using System;
using System.IO;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public sealed class PlaceStoreTests : IDisposable
{
    private static readonly DateTime Past = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "necto-apps-" + Guid.NewGuid().ToString("N"));
    private readonly Guid _user = Guid.NewGuid();
    private readonly Guid _book = Guid.NewGuid();

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private PlaceStore Store() => new(_folder, NullLogger<PlaceStore>.Instance, TimeProvider.System);

    [Fact]
    public void APlaceIsKeptToTheTickAcrossARestart()
    {
        Store().Save(_user, _book, new Place { Position = 1234567, At = Past, Speed = 1.25 }, 9999999);
        var kept = Store().Get(_user)[_book];
        Assert.Equal(1234567, kept.Position);
        Assert.Equal(1.25, kept.Speed);
        Assert.Equal(Past, kept.At);
    }

    [Fact]
    public void AnOlderPlaceFromAPhoneThatWasOfflineNeverUndoesALaterOne()
    {
        var store = Store();
        store.Save(_user, _book, new Place { Position = 500, At = Past.AddHours(1) }, 1000);
        Assert.Equal(500, store.Save(_user, _book, new Place { Position = 100, At = Past }, 1000).Position);
        Assert.Equal(500, store.Get(_user)[_book].Position);
    }

    [Fact]
    public void AClockThatRunsAheadIsHeldToNow()
        => Assert.True(Store().Save(_user, _book, new Place { At = DateTime.UtcNow.AddYears(1) }, 10).At <= DateTime.UtcNow);

    [Theory]
    [InlineData(-5, 0)]
    [InlineData(5000, 1000)]
    public void APlaceStaysInsideTheBook(long sent, long kept)
        => Assert.Equal(kept, Store().Save(_user, _book, new Place { Position = sent, At = Past }, 1000).Position);

    [Fact]
    public void ListenersNeverShareAPlace()
    {
        var store = Store();
        store.Save(_user, _book, new Place { Position = 5, At = Past }, 10);
        Assert.Empty(store.Get(Guid.NewGuid()));
    }

    [Fact]
    public void ABookmarkIsKeptInsideItsBookAndReplacedByItsId()
    {
        var store = Store();
        var mark = new Bookmark { Id = Guid.NewGuid(), BookId = _book, Position = 5000, Note = "  The storm  ", At = DateTime.UtcNow.AddYears(1) };
        var kept = store.Save(_user, mark, 1000);
        Assert.Equal((1000, "The storm"), (kept.Position, kept.Note));
        Assert.True(kept.At <= DateTime.UtcNow);
        store.Save(_user, mark with { Note = "Later" }, 1000);
        Assert.Equal("Later", Assert.Single(Store().Bookmarks(_user)).Note);
    }

    [Fact]
    public void BookmarksStandLatestFirstAndStayWithTheirListener()
    {
        var store = Store();
        var (old, late) = (new Bookmark { Id = Guid.NewGuid(), At = Past }, new Bookmark { Id = Guid.NewGuid(), At = Past.AddDays(1) });
        store.Save(_user, old, 10);
        store.Save(_user, late, 10);
        Assert.Equal([late.Id, old.Id], store.Bookmarks(_user).Select(b => b.Id));
        Assert.Empty(store.Bookmarks(Guid.NewGuid()));
        store.DeleteBookmark(_user, late.Id);
        store.DeleteBookmark(_user, late.Id);
        Assert.Equal(old.Id, Assert.Single(store.Bookmarks(_user)).Id);
    }

    [Fact]
    public void APlaceAndABookmarkNeverUndoEachOther()
    {
        var store = Store();
        store.Save(_user, new Bookmark { Id = Guid.NewGuid(), BookId = _book, At = Past }, 10);
        store.Save(_user, _book, new Place { Position = 5, At = Past }, 10);
        Assert.Single(store.Bookmarks(_user));
        Assert.Single(store.Get(_user));
    }
}
