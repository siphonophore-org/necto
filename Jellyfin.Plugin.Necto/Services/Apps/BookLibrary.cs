using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller.Chapters;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Reads the audiobooks a listener can see from Jellyfin's libraries.
/// </summary>
public sealed class BookLibrary
{
    // The page asks for a book right after the list, and saves its place every few seconds.
    private readonly ExpiringMap<Guid, Shelf> _shelves = new(50, TimeSpan.FromSeconds(30));

    private readonly ILibraryManager _library;
    private readonly IUserDataManager _userData;
    private readonly IChapterManager _chapters;
    private readonly PlaceStore _places;
    private readonly CoverShapes _covers;

    /// <summary>
    /// Initializes a new instance of the <see cref="BookLibrary"/> class.
    /// </summary>
    /// <param name="library">Finds the audiobooks, limited to what the listener may see.</param>
    /// <param name="userData">Knows where other Jellyfin apps left off.</param>
    /// <param name="chapters">Reads the chapters Jellyfin found in a file.</param>
    /// <param name="places">Keeps where each listener is.</param>
    /// <param name="covers">Knows the shape of each cover.</param>
    public BookLibrary(ILibraryManager library, IUserDataManager userData, IChapterManager chapters, PlaceStore places, CoverShapes covers)
    {
        _library = library;
        _userData = userData;
        _chapters = chapters;
        _places = places;
        _covers = covers;
    }

    /// <summary>
    /// Lists every book a listener can see.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <returns>The books by title.</returns>
    public IReadOnlyList<BookSummary> List(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        var shelf = Read(user);
        _shelves.Set(user.Id, shelf);
        var kept = _places.Get(user.Id);
        var data = _userData.GetUserDataBatch(shelf.Items.Values.ToList(), user);
        var elsewhere = Elsewhere(data);
        return shelf.Books.Values
            .Select(b => Summary(b, shelf, BookTimeline.Latest(b, kept.GetValueOrDefault(b.Id), elsewhere), data))
            .OrderBy(b => b.Title, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    /// <summary>
    /// Reads one book with its files and chapters.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="bookId">The book, or any item it is made of.</param>
    /// <returns>The book, or <c>null</c> when the listener cannot see one with that id.</returns>
    public BookDetail? Get(User user, Guid bookId)
    {
        ArgumentNullException.ThrowIfNull(user);
        if (Find(user, bookId) is not var (book, shelf))
        {
            return null;
        }

        var items = book.Parts.Select(p => shelf.Items[p.Id]).ToList();
        var data = _userData.GetUserDataBatch(items, user);
        var place = BookTimeline.Latest(book, _places.Get(user.Id).GetValueOrDefault(book.Id), Elsewhere(data));
        var people = _library.GetPeople(items[0]);
        return new BookDetail(
            Summary(book, shelf, place, data),
            items.Select(i => i.Overview).FirstOrDefault(o => !string.IsNullOrWhiteSpace(o)),
            Names(people.Where(p => p.Type == PersonKind.Narrator).Select(p => p.Name)),
            BookTimeline.Files(book),
            BookTimeline.Chapters(book, id => _chapters.GetChapters(id).Select(c => new BookChapter(string.IsNullOrWhiteSpace(c.Name) ? null : c.Name, c.StartPositionTicks)).ToList()));
    }

    /// <summary>
    /// Saves where a listener is in a book.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="bookId">The book.</param>
    /// <param name="place">Where they are.</param>
    /// <param name="late">Whether they listened away from the server, so Jellyfin has to be told as well.</param>
    /// <returns>The place that is kept, or <c>null</c> when the listener cannot see the book.</returns>
    public Place? Save(User user, Guid bookId, Place place, bool late = false)
    {
        ArgumentNullException.ThrowIfNull(user);
        if (Find(user, bookId) is not var (book, shelf))
        {
            return null;
        }

        var kept = _places.Save(user.Id, book.Id, place, book.Ticks);
        if (late)
        {
            Tell(user, book, shelf, kept);
        }

        return kept;
    }

    /// <summary>
    /// Marks a book as played or not, for Necto and in each of its files for other Jellyfin apps.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="bookId">The book.</param>
    /// <param name="played">Whether they have played it. A book that is not starts over.</param>
    /// <returns>The place that is kept, or <c>null</c> when the listener cannot see the book.</returns>
    public Place? SetPlayed(User user, Guid bookId, bool played)
    {
        ArgumentNullException.ThrowIfNull(user);
        if (Find(user, bookId) is not var (book, shelf))
        {
            return null;
        }

        var now = DateTime.UtcNow;
        foreach (var item in book.Parts.Select(p => shelf.Items[p.Id]))
        {
            if (_userData.GetUserData(user, item) is not { } data)
            {
                continue;
            }

            data.Played = played;
            data.PlaybackPositionTicks = 0;
            data.PlayCount = played ? Math.Max(data.PlayCount, 1) : 0;
            data.LastPlayedDate = played ? data.LastPlayedDate ?? now : null;
            _userData.SaveUserData(user, item, data, UserDataSaveReason.TogglePlayed, CancellationToken.None);
        }

        var speed = _places.Get(user.Id).GetValueOrDefault(book.Id)?.Speed ?? 1;
        return _places.Save(user.Id, book.Id, new Place { Position = played ? book.Ticks : 0, Finished = played, Speed = speed, At = now }, book.Ticks);
    }

    /// <summary>
    /// Adds a book to a listener's favorites or takes it out. Its first file stands for the book, so a split book is one favorite.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="bookId">The book.</param>
    /// <param name="favorite">Whether it is a favorite.</param>
    /// <returns>Whether the listener can see the book.</returns>
    public bool SetFavorite(User user, Guid bookId, bool favorite)
    {
        ArgumentNullException.ThrowIfNull(user);
        if (Find(user, bookId) is not var (book, shelf))
        {
            return false;
        }

        foreach (var item in book.Parts.Take(favorite ? 1 : book.Parts.Count).Select(p => shelf.Items[p.Id]))
        {
            if (_userData.GetUserData(user, item) is { } data && data.IsFavorite != favorite)
            {
                data.IsFavorite = favorite;
                _userData.SaveUserData(user, item, data, UserDataSaveReason.UpdateUserRating, CancellationToken.None);
            }
        }

        return true;
    }

    /// <summary>
    /// Reads the listener's bookmarks in every book.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <returns>The bookmarks, the latest first.</returns>
    public IReadOnlyList<Bookmark> Bookmarks(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return _places.Bookmarks(user.Id);
    }

    /// <summary>
    /// Saves a bookmark in a book the listener can see.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="bookmark">The bookmark.</param>
    /// <returns>The bookmark that is kept, or <c>null</c> when there is no such book.</returns>
    public Bookmark? Save(User user, Bookmark bookmark)
    {
        ArgumentNullException.ThrowIfNull(user);
        ArgumentNullException.ThrowIfNull(bookmark);
        return Find(user, bookmark.BookId) is var (book, _) ? _places.Save(user.Id, bookmark with { BookId = book.Id }, book.Ticks) : null;
    }

    /// <summary>
    /// Deletes a bookmark.
    /// </summary>
    /// <param name="user">The listener.</param>
    /// <param name="id">The bookmark.</param>
    public void DeleteBookmark(User user, Guid id)
    {
        ArgumentNullException.ThrowIfNull(user);
        _places.DeleteBookmark(user.Id, id);
    }

    // Writes a place into the file it is in, so other Jellyfin apps continue there. A file played later stays as it is.
    private void Tell(User user, BookGroup book, Shelf shelf, Place place)
    {
        var there = BookTimeline.Files(book).LastOrDefault(f => f.Start <= place.Position);
        foreach (var file in BookTimeline.Files(book).Where(f => place.Finished || f == there))
        {
            var item = shelf.Items[file.Id];
            if (_userData.GetUserData(user, item) is not { } data || (data.LastPlayedDate is { } played && UtcTime.AsUtc(played) >= place.At))
            {
                continue;
            }

            data.Played = place.Finished || data.Played;
            data.PlaybackPositionTicks = place.Finished ? 0 : Math.Clamp(place.Position - file.Start, 0, file.Ticks);
            data.LastPlayedDate = place.At;
            _userData.SaveUserData(user, item, data, UserDataSaveReason.PlaybackProgress, CancellationToken.None);
        }
    }

    private (BookGroup Book, Shelf Shelf)? Find(User user, Guid bookId)
    {
        if (_shelves.TryGet(user.Id, out var shelf) && Match(shelf, bookId) is { } known)
        {
            return (known, shelf);
        }

        shelf = Read(user);
        _shelves.Set(user.Id, shelf);
        return Match(shelf, bookId) is { } book ? (book, shelf) : null;
    }

    // A search finds a file, and the page opens the book it belongs to.
    private static BookGroup? Match(Shelf shelf, Guid id)
        => shelf.Books.GetValueOrDefault(id) ?? shelf.Books.Values.FirstOrDefault(b => b.Parts.Any(p => p.Id == id));

    private Shelf Read(User user)
    {
        var items = _library.GetItemList(new InternalItemsQuery(user)
        {
            IncludeItemTypes = [BaseItemKind.AudioBook],
            Recursive = true,
            IsVirtualItem = false,
            DtoOptions = new DtoOptions(false) { EnableImages = true, ImageTypes = [ImageType.Primary] }
        });
        var folders = new Dictionary<Guid, BaseItem?>();
        var parts = items.Select(item =>
        {
            if (!folders.TryGetValue(item.ParentId, out var folder))
            {
                folder = _library.GetItemById(item.ParentId);
                folders[item.ParentId] = folder;
            }

            return new BookPart(item.Id, item.Name, item.ParentId, folder is null || folder.IsTopParent ? null : folder.Name, item.Album, item.ParentIndexNumber, item.IndexNumber, item.Path ?? string.Empty, item.RunTimeTicks ?? 0);
        }).ToList();
        return new Shelf(BookGrouping.Group(parts).ToDictionary(b => b.Id), items.ToDictionary(i => i.Id), folders);
    }

    private BookSummary Summary(BookGroup book, Shelf shelf, Place? place, Dictionary<Guid, UserItemData> data)
    {
        var items = book.Parts.Select(p => shelf.Items[p.Id]).ToList();
        var cover = items.FirstOrDefault(i => i.HasImage(ImageType.Primary))
            ?? (items.Count > 1 && shelf.Folders.GetValueOrDefault(items[0].ParentId) is { } folder && folder.HasImage(ImageType.Primary) ? folder : null);
        var image = cover?.GetImageInfo(ImageType.Primary, 0);
        var audio = items[0] as MediaBrowser.Controller.Entities.Audio.Audio;
        var author = Names(audio?.AlbumArtists) ?? Names(audio?.Artists);
        return new BookSummary(
            book.Id,
            book.Title,
            author,
            items[0].ProductionYear,
            cover?.Id,
            image?.DateModified.Ticks.ToString("x", System.Globalization.CultureInfo.InvariantCulture),
            image is null ? null : _covers.RatioOf(image),
            image?.BlurHash,
            book.Ticks,
            items.Max(i => i.DateCreated),
            book.Parts.Select(p => p.Id).ToList(),
            place,
            book.Parts.Any(p => data.GetValueOrDefault(p.Id) is { IsFavorite: true }));
    }

    private Dictionary<Guid, (long Position, DateTime At)> Elsewhere(Dictionary<Guid, UserItemData> data)
        => data
            .Where(d => d.Value is { PlaybackPositionTicks: > 0, LastPlayedDate: not null })
            .ToDictionary(d => d.Key, d => (d.Value.PlaybackPositionTicks, UtcTime.AsUtc(d.Value.LastPlayedDate!.Value)));

    private static string? Names(IEnumerable<string>? names)
    {
        var joined = string.Join(", ", (names ?? []).Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase));
        return joined.Length == 0 ? null : joined;
    }

    // What one read of the library found.
    private sealed record Shelf(Dictionary<Guid, BookGroup> Books, Dictionary<Guid, BaseItem> Items, Dictionary<Guid, BaseItem?> Folders);
}
