using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A book as a block shows it.
/// </summary>
/// <param name="Id">The book.</param>
/// <param name="Title">The book's title.</param>
/// <param name="Author">Who wrote it, or <c>null</c> when the files do not say.</param>
/// <param name="Year">The year it came out.</param>
/// <param name="ImageItemId">The item whose cover is the book's, or <c>null</c> for none.</param>
/// <param name="ImageTag">The cover's version, which changes with the image.</param>
/// <param name="ImageRatio">The cover's width over its height, or <c>null</c> when it is not known.</param>
/// <param name="ImageBlurHash">The cover's blur hash, which its colors are read from, or <c>null</c> when there is none.</param>
/// <param name="Ticks">The length of the whole book.</param>
/// <param name="Added">When the book came into the library.</param>
/// <param name="PartIds">The Jellyfin items that make up the book, which the page turns into the book.</param>
/// <param name="Place">Where the listener is, or <c>null</c> when they have not started it.</param>
/// <param name="Favorite">Whether any of its files is one of the listener's favorites.</param>
public sealed record BookSummary(Guid Id, string Title, string? Author, int? Year, Guid? ImageItemId, string? ImageTag, double? ImageRatio, string? ImageBlurHash, long Ticks, DateTime Added, IReadOnlyList<Guid> PartIds, Place? Place, bool Favorite);
