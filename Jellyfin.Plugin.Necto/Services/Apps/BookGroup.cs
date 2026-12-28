using System;
using System.Collections.Generic;
using System.Linq;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A book, made of one file or of the files of a split book in listening order.
/// </summary>
/// <param name="Id">The book. A single file keeps its item id, and a split book has one made from its folder and title.</param>
/// <param name="Title">The book's title.</param>
/// <param name="Parts">The files, in listening order.</param>
public sealed record BookGroup(Guid Id, string Title, IReadOnlyList<BookPart> Parts)
{
    /// <summary>Gets the length of the whole book.</summary>
    public long Ticks => Parts.Sum(p => p.Ticks);
}
