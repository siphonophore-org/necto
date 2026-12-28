using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One file of a book on the book's own timeline.
/// </summary>
/// <param name="Id">The Jellyfin item, which streams the file.</param>
/// <param name="Start">Where the file starts in the book, in ticks.</param>
/// <param name="Ticks">The file's length.</param>
public sealed record BookFile(Guid Id, long Start, long Ticks);
