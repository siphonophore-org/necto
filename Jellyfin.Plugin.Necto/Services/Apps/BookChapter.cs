using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One chapter on the book's own timeline.
/// </summary>
/// <param name="Name">The chapter's name, or <c>null</c> when it has none and the page numbers it.</param>
/// <param name="Start">Where the chapter starts in the book, in ticks.</param>
public sealed record BookChapter(string? Name, long Start);
