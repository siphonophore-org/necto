using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One audio file of a library, before the files of a split book are put together.
/// </summary>
/// <param name="Id">The Jellyfin item.</param>
/// <param name="Name">The file's title.</param>
/// <param name="FolderId">The folder that holds the file.</param>
/// <param name="FolderName">The folder's name, or <c>null</c> when it is the library itself, which never names a book.</param>
/// <param name="Album">The album tag, which is a split book's title.</param>
/// <param name="Disc">The disc number tag.</param>
/// <param name="Track">The track number tag.</param>
/// <param name="Path">The file's path, which orders files with no track numbers.</param>
/// <param name="Ticks">The file's length.</param>
public sealed record BookPart(Guid Id, string Name, Guid FolderId, string? FolderName, string? Album, int? Disc, int? Track, string Path, long Ticks);
