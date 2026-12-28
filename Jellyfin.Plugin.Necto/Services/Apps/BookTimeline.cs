using System;
using System.Collections.Generic;
using System.Linq;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Lays a book's files and chapters out on one timeline.
/// </summary>
public static class BookTimeline
{
    /// <summary>
    /// Places each file after the one before it.
    /// </summary>
    /// <param name="book">The book.</param>
    /// <returns>The files with where each starts.</returns>
    public static IReadOnlyList<BookFile> Files(BookGroup book)
    {
        ArgumentNullException.ThrowIfNull(book);
        var files = new List<BookFile>(book.Parts.Count);
        var start = 0L;
        foreach (var part in book.Parts)
        {
            files.Add(new BookFile(part.Id, start, part.Ticks));
            start += part.Ticks;
        }

        return files;
    }

    /// <summary>
    /// Lists the chapters of a whole book. A split book's file with fewer than two chapters of its own is one chapter named after the file.
    /// </summary>
    /// <param name="book">The book.</param>
    /// <param name="chaptersOf">Reads the chapters inside a file.</param>
    /// <returns>The chapters, or none for a single file without any.</returns>
    public static IReadOnlyList<BookChapter> Chapters(BookGroup book, Func<Guid, IReadOnlyList<BookChapter>> chaptersOf)
    {
        ArgumentNullException.ThrowIfNull(book);
        ArgumentNullException.ThrowIfNull(chaptersOf);
        var chapters = new List<BookChapter>();
        foreach (var (file, part) in Files(book).Zip(book.Parts))
        {
            var inside = chaptersOf(part.Id).Where(c => c.Start < part.Ticks).OrderBy(c => c.Start).ToList();
            if (inside.Count > 1)
            {
                chapters.AddRange(inside.Select(c => c with { Start = file.Start + c.Start }));
            }
            else if (book.Parts.Count > 1)
            {
                chapters.Add(new BookChapter(part.Name, file.Start));
            }
        }

        return chapters;
    }

    /// <summary>
    /// Picks the later of the place Necto keeps and the places other Jellyfin apps left in the book's files.
    /// </summary>
    /// <param name="book">The book.</param>
    /// <param name="kept">The place Necto keeps.</param>
    /// <param name="elsewhere">The place in each file that another app left, with when it was played.</param>
    /// <returns>The place to continue from, or <c>null</c> when the book has not been started.</returns>
    public static Place? Latest(BookGroup book, Place? kept, IReadOnlyDictionary<Guid, (long Position, DateTime At)> elsewhere)
    {
        ArgumentNullException.ThrowIfNull(elsewhere);

        // Necto reports its own playback to Jellyfin moments after it saves, so a small lead is the same listening.
        var newer = Files(book)
            .Where(f => elsewhere.TryGetValue(f.Id, out var there) && there.Position > 0 && (kept is null || there.At > kept.At + SameListening))
            .OrderByDescending(f => elsewhere[f.Id].At)
            .FirstOrDefault();
        return newer is null
            ? kept
            : new Place { Position = newer.Start + elsewhere[newer.Id].Position, At = elsewhere[newer.Id].At, Speed = kept?.Speed ?? 1 };
    }

    private static readonly TimeSpan SameListening = TimeSpan.FromMinutes(2);
}
