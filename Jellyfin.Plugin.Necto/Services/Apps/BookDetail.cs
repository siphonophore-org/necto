using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A book as the player needs it.
/// </summary>
/// <param name="Book">The book as a block shows it.</param>
/// <param name="Overview">What the book is about.</param>
/// <param name="Narrator">Who reads it.</param>
/// <param name="Parts">The files, in listening order.</param>
/// <param name="Chapters">The chapters of the whole book.</param>
public sealed record BookDetail(BookSummary Book, string? Overview, string? Narrator, IReadOnlyList<BookFile> Parts, IReadOnlyList<BookChapter> Chapters);
