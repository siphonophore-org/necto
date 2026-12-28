using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A spot in a book the listener marked.
/// </summary>
public sealed record Bookmark
{
    /// <summary>Gets the bookmark's id, which the app makes.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets the book.</summary>
    public Guid BookId { get; init; }

    /// <summary>Gets the spot in the whole book, in ticks.</summary>
    public long Position { get; init; }

    /// <summary>Gets what the listener wrote on it.</summary>
    public string Note { get; init; } = string.Empty;

    /// <summary>Gets when it was made.</summary>
    public DateTime At { get; init; }
}
