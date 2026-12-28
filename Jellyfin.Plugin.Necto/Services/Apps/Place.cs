using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Where a listener is in a book.
/// </summary>
public sealed record Place
{
    /// <summary>Gets the place on the whole book's timeline, in ticks.</summary>
    public long Position { get; init; }

    /// <summary>Gets a value indicating whether the listener finished the book.</summary>
    public bool Finished { get; init; }

    /// <summary>Gets the speed the listener plays the book at.</summary>
    public double Speed { get; init; } = 1;

    /// <summary>Gets when the listener was there. The latest one wins, so a phone that was offline never undoes newer listening.</summary>
    public DateTime At { get; init; }
}
