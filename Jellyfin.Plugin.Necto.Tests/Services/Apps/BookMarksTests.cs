using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller.Chapters;
using MediaBrowser.Controller.Drawing;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Audio;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

public sealed class BookMarksTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "necto-apps-" + Guid.NewGuid().ToString("N"));
    private readonly User _user = new("listener", "provider", "provider");
    private readonly List<BaseItem> _files;
    private readonly Dictionary<Guid, UserItemData> _data;
    private readonly BookLibrary _books;

    public BookMarksTests()
    {
        var parent = Guid.NewGuid();
        _files = Enumerable.Range(1, 2).Select(n => (BaseItem)new AudioBook { Id = Guid.NewGuid(), Name = "Part " + n, Album = "Split", ParentId = parent, IndexNumber = n, RunTimeTicks = 100, Path = "/books/split/" + n + ".mp3" }).ToList();
        _data = _files.ToDictionary(f => f.Id, f => new UserItemData { Key = f.Id.ToString("N") });
        var library = InterfaceStub.Of<ILibraryManager>(("GetItemList", _ => _files), ("GetItemById", _ => null));
        var userData = InterfaceStub.Of<IUserDataManager>(
            ("GetUserData", a => _data[((BaseItem)a[1]!).Id]),
            ("GetUserDataBatch", _ => _data));
        _books = new BookLibrary(library, userData, InterfaceStub.Of<IChapterManager>(), new PlaceStore(_folder, NullLogger<PlaceStore>.Instance, TimeProvider.System), new CoverShapes(InterfaceStub.Of<IImageProcessor>()));
    }

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private BookSummary Book() => Assert.Single(_books.List(_user));

    [Fact]
    public void ASplitBookIsOneFavoriteAndLeavesNoneBehind()
    {
        Assert.False(Book().Favorite);
        Assert.True(_books.SetFavorite(_user, Book().Id, true));
        Assert.True(Book().Favorite);
        Assert.Single(_data.Values, d => d.IsFavorite);

        // Another Jellyfin app can mark any of the files.
        _data[_files[1].Id].IsFavorite = true;
        _books.SetFavorite(_user, Book().Id, false);
        Assert.False(Book().Favorite);
        Assert.DoesNotContain(_data.Values, d => d.IsFavorite);
    }

    [Fact]
    public void PlayedMarksEveryFileAndKeepsTheSpeed()
    {
        var id = Book().Id;
        _books.Save(_user, id, new Place { Position = 120, Speed = 1.5, At = DateTime.UtcNow.AddHours(-1) });
        _data[_files[1].Id].PlaybackPositionTicks = 20;

        var place = _books.SetPlayed(_user, id, true)!;
        Assert.True(place.Finished);
        Assert.Equal(1.5, place.Speed);
        Assert.All(_data.Values, d => Assert.True(d is { Played: true, PlaybackPositionTicks: 0, LastPlayedDate: not null }));
        Assert.True(Book().Place!.Finished);
    }

    [Fact]
    public void NotPlayedStartsTheBookOver()
    {
        var id = Book().Id;
        _books.SetPlayed(_user, id, true);
        _books.SetPlayed(_user, id, false);
        Assert.All(_data.Values, d => Assert.True(d is { Played: false, PlayCount: 0, LastPlayedDate: null }));
        Assert.True(Book().Place is { Finished: false, Position: 0 });
    }

    [Fact]
    public void ABookTheListenerCannotSeeIsLeftAlone()
    {
        Assert.Null(_books.SetPlayed(_user, Guid.NewGuid(), true));
        Assert.False(_books.SetFavorite(_user, Guid.NewGuid(), true));
        Assert.All(_data.Values, d => Assert.False(d.Played || d.IsFavorite));
    }
}
