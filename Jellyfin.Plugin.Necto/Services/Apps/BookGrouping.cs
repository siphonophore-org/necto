using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Puts the files of a split book together, since Jellyfin lists each file as a book of its own.
/// </summary>
public static partial class BookGrouping
{
    /// <summary>
    /// Groups files into books. Files belong together when they share a folder and an album, or, with no album, when their names differ only by a part number or all start with a number. An M4B is a whole book unless its name says it is a part, and two editions in one folder stay two books, even with the same album.
    /// </summary>
    /// <param name="parts">Every file the listener can see.</param>
    /// <returns>The books.</returns>
    public static IReadOnlyList<BookGroup> Group(IEnumerable<BookPart> parts)
    {
        ArgumentNullException.ThrowIfNull(parts);
        var books = new List<BookGroup>();
        foreach (var folder in parts.GroupBy(p => p.FolderId))
        {
            // Without an album, a folder of numbered files is one book, but loose files in the library itself never are.
            var untagged = folder.Where(p => string.IsNullOrWhiteSpace(p.Album)).ToList();
            var numbered = untagged.Count > 1 && untagged[0].FolderName is not null && untagged.All(p => LeadingNumber().IsMatch(FileName(p)));
            books.AddRange(Named(folder.GroupBy(p => KeyOf(p, numbered), StringComparer.OrdinalIgnoreCase).SelectMany(g => Whole(g.Key, g.ToList()))));
        }

        return books;
    }

    private static string KeyOf(BookPart part, bool numbered)
    {
        if (!string.IsNullOrWhiteSpace(part.Album))
        {
            return "album:" + part.Album.Trim();
        }

        if (numbered)
        {
            return "folder";
        }

        var name = PartNumber().Replace(FileName(part), string.Empty).Trim(' ', '-', '_', '.', ',', '(', ')', '[', ']');
        return name.Length == 0 ? "file:" + part.Id.ToString("N") : "name:" + name;
    }

    // An M4B holds a whole book, so an album of them is a series or a set of editions. Only those that differ by a number are parts, and none belongs with files of another kind.
    private static IEnumerable<(BookGroup Book, string Edition)> Whole(string key, List<BookPart> parts)
    {
        var groups = parts.GroupBy(p => IsWhole(p) ? "m4b:" + WholeName(FileName(p)) : string.Empty, StringComparer.OrdinalIgnoreCase).ToList();
        return groups.SelectMany(g => Editions(groups.Count == 1 || g.Key.Length == 0 ? key : key + "|" + g.Key, g.ToList()));
    }

    private static bool IsWhole(BookPart part) => string.Equals(System.IO.Path.GetExtension(part.Path), ".m4b", StringComparison.OrdinalIgnoreCase);

    // A name up to its part number, or without its numbers when nothing says part.
    private static string WholeName(string name)
    {
        var plain = Unmarked(name);
        var part = PartNumber().Match(plain);
        return (part.Success ? LeadingNumber().Replace(plain[..part.Index], string.Empty) : Digits().Replace(Counted().Replace(plain, string.Empty), string.Empty)).Trim(' ', '-', '_', '.', ',', '(', ')', '[', ']');
    }

    // An album can hold several editions of a book. Parts are told apart by a number, and editions by a mark such as [Full Cast] or by nothing at all.
    private static IEnumerable<(BookGroup Book, string Edition)> Editions(string key, List<BookPart> parts)
    {
        if (parts.Count == 1)
        {
            return [(ToBook(key, parts), MarkOf(parts[0]))];
        }

        // Files named alike but for their marks are never parts, whatever their tags say. Files whose names have nothing in common are.
        var names = parts.ConvertAll(p => Unmarked(FileName(p)));
        var alike = names.Distinct(StringComparer.OrdinalIgnoreCase).Count() < parts.Count;
        var related = alike || names.TrueForAll(n => n.StartsWith(names.MinBy(o => o.Length)!, StringComparison.OrdinalIgnoreCase));
        var numbers = parts.ConvertAll(NumberOf);
        var counted = numbers.TrueForAll(n => n.Length > 0) && numbers.Distinct(StringComparer.Ordinal).Count() == parts.Count;
        if (!related || (!alike && (counted || TracksDiffer(parts))))
        {
            var marks = parts.Select(MarkOf).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            return [(ToBook(key, parts), marks.Count == 1 ? marks[0] : string.Empty)];
        }

        var shortest = parts.Select(FileName).MinBy(n => n.Length)!;
        return parts.GroupBy(MarkOf, StringComparer.OrdinalIgnoreCase).SelectMany(edition =>
        {
            var files = edition.ToList();
            var split = files.Count == 1 || files.Select(NumberOf).Distinct(StringComparer.Ordinal).Count() > 1 || !files.TrueForAll(f => FileName(f).StartsWith(shortest, StringComparison.OrdinalIgnoreCase));
            return split
                ? [(ToBook(edition.Key.Length == 0 ? key : key + "|" + edition.Key, files), edition.Key)]
                : files.Select(f => (ToBook(key, [f]), edition.Key));
        });
    }

    // Editions often carry the same title, so each that has a mark shows it. One marked without brackets shows what its file name has over the shortest.
    private static IEnumerable<BookGroup> Named(IEnumerable<(BookGroup Book, string Edition)> editions)
        => editions.GroupBy(e => e.Book.Title, StringComparer.OrdinalIgnoreCase).SelectMany(alike =>
        {
            var shortest = alike.Select(e => Unmarked(FileName(e.Book.Parts[0]))).MinBy(n => n.Length)!;
            return alike.Select(e =>
            {
                var edition = e.Edition.Length > 0 || e.Book.Parts.Count > 1 ? e.Edition : RestOf(Unmarked(FileName(e.Book.Parts[0])), shortest);
                return alike.Count() == 1 || edition.Length == 0 || e.Book.Title.Contains(edition, StringComparison.OrdinalIgnoreCase)
                    ? e.Book
                    : e.Book with { Title = e.Book.Title + " [" + edition + "]" };
            });
        });

    private static bool TracksDiffer(List<BookPart> parts)
        => parts.All(p => p.Track is not null) && parts.Select(p => (p.Disc ?? 1, p.Track)).Distinct().Count() == parts.Count;

    // The words in brackets in a file's name, without a year or a part number.
    private static string MarkOf(BookPart part)
        => string.Join(", ", Brackets().Matches(FileName(part)).Select(m => m.Groups[1].Value.Trim()).Where(IsMark));

    // Every number in a file's name that can tell parts apart, which a year or a mark cannot.
    private static string NumberOf(BookPart part)
        => string.Join('.', Digits().Matches(Brackets().Replace(FileName(part), m => IsMark(m.Groups[1].Value) || Year().IsMatch(m.Groups[1].Value) ? " " : m.Value)).Select(m => m.Value.TrimStart('0').PadLeft(1, '0')));

    private static string Unmarked(string name)
        => Brackets().Replace(name, m => IsMark(m.Groups[1].Value) || Year().IsMatch(m.Groups[1].Value) ? string.Empty : m.Value).Trim(' ', '-', '_', '.', ',');

    private static bool IsMark(string text) => text.Any(char.IsLetter) && !PartNumber().IsMatch(text) && !Count().IsMatch(text);

    private static string RestOf(string name, string shortest)
        => name.StartsWith(shortest, StringComparison.OrdinalIgnoreCase) ? name[shortest.Length..].Trim(' ', '-', '_', '.', ',') : string.Empty;

    private static BookGroup ToBook(string key, List<BookPart> parts)
    {
        if (parts.Count == 1)
        {
            return new BookGroup(parts[0].Id, parts[0].Name, parts);
        }

        // Track numbers only order the files when every file has its own.
        var ordered = TracksDiffer(parts)
            ? parts.OrderBy(p => p.Disc ?? 1).ThenBy(p => p.Track).ToList()
            : parts.OrderBy(p => Digits().Replace(p.Path, m => m.Value.PadLeft(12, '0')), StringComparer.OrdinalIgnoreCase).ToList();
        var first = ordered[0];
        var title = !string.IsNullOrWhiteSpace(first.Album) ? first.Album.Trim()
            : key.StartsWith("name:", StringComparison.Ordinal) ? Unmarked(PartNumber().Replace(FileName(first), string.Empty))
            : first.FolderName ?? first.Name;
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(first.FolderId.ToString("N") + "|" + key.ToUpperInvariant()));
        return new BookGroup(new Guid(hash.AsSpan(0, 16)), title, ordered);
    }

    private static string FileName(BookPart part) => System.IO.Path.GetFileNameWithoutExtension(part.Path);

    [GeneratedRegex(@"^\s*\d+")]
    private static partial Regex LeadingNumber();

    [GeneratedRegex(@"[\s\-_.,(\[]*\b(?:part|pt|chapter|ch|disc|disk|cd|track)[\s\-_.]*\d+(?:\s*of\s*\d+)?\b[)\]]?", RegexOptions.IgnoreCase)]
    private static partial Regex PartNumber();

    [GeneratedRegex(@"[\[({]([^\])}]*)[\])}]")]
    private static partial Regex Brackets();

    [GeneratedRegex(@"^\s*(?:19|20)\d\d\s*$")]
    private static partial Regex Year();

    [GeneratedRegex(@"^\s*\d+\s*of\s*\d+\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex Count();

    [GeneratedRegex(@"\d+\s*of\s*\d+", RegexOptions.IgnoreCase)]
    private static partial Regex Counted();

    [GeneratedRegex(@"\d+")]
    private static partial Regex Digits();
}
