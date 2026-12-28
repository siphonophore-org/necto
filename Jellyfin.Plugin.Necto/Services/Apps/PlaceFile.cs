using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One listener's places, as their file holds them.
/// </summary>
public sealed class PlaceFile
{
    /// <summary>Gets or sets the place in each book, by book.</summary>
    [SuppressMessage("Usage", "CA2227", Justification = "Setter required for JSON deserialization")]
    public Dictionary<Guid, Place> Places { get; set; } = [];

    /// <summary>Gets or sets the listener's bookmarks, by their ids.</summary>
    [SuppressMessage("Usage", "CA2227", Justification = "Setter required for JSON deserialization")]
    public Dictionary<Guid, Bookmark> Bookmarks { get; set; } = [];
}
