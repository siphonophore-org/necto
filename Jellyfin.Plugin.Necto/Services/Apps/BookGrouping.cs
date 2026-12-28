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
    /// Groups files into books. Files belong together when they share a folder and an album, or, with no album, when their names differ only by a part number or all start with a number.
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
            foreach (var group in folder.GroupBy(p => KeyOf(p, numbered), StringComparer.OrdinalIgnoreCase))
            {
                books.Add(ToBook(group.Key, group.ToList()));
            }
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

    private static BookGroup ToBook(string key, List<BookPart> parts)
    {
        if (parts.Count == 1)
        {
            return new BookGroup(parts[0].Id, parts[0].Name, parts);
        }

        // Track numbers only order the files when every file has its own.
        var byTrack = parts.All(p => p.Track is not null) && parts.Select(p => (p.Disc ?? 1, p.Track)).Distinct().Count() == parts.Count;
        var ordered = byTrack
            ? parts.OrderBy(p => p.Disc ?? 1).ThenBy(p => p.Track).ToList()
            : parts.OrderBy(p => Digits().Replace(p.Path, m => m.Value.PadLeft(12, '0')), StringComparer.OrdinalIgnoreCase).ToList();
        var first = ordered[0];
        var title = !string.IsNullOrWhiteSpace(first.Album) ? first.Album.Trim()
            : key.StartsWith("name:", StringComparison.Ordinal) ? key["name:".Length..]
            : first.FolderName ?? first.Name;
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(first.FolderId.ToString("N") + "|" + key.ToUpperInvariant()));
        return new BookGroup(new Guid(hash.AsSpan(0, 16)), title, ordered);
    }

    private static string FileName(BookPart part) => System.IO.Path.GetFileNameWithoutExtension(part.Path);

    [GeneratedRegex(@"^\s*\d+")]
    private static partial Regex LeadingNumber();

    [GeneratedRegex(@"[\s\-_.,(\[]*\b(?:part|pt|chapter|ch|disc|disk|cd|track)[\s\-_.]*\d+(?:\s*of\s*\d+)?\b[)\]]?", RegexOptions.IgnoreCase)]
    private static partial Regex PartNumber();

    [GeneratedRegex(@"\d+")]
    private static partial Regex Digits();
}
