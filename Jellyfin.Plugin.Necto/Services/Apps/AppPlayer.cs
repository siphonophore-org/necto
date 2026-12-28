using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What the players of an app offer.
/// </summary>
public sealed record AppPlayer
{
    /// <summary>Gets a value indicating whether a book goes back a little after a pause.</summary>
    public bool Rewind { get; init; } = true;

    /// <summary>Gets what happens at the opening and the credits of a film.</summary>
    public IntroSkip Intros { get; init; }

    /// <summary>Gets what happens near the end of an episode.</summary>
    public NextFilm Next { get; init; }

    /// <summary>Gets the buttons the players leave out.</summary>
    public IReadOnlyList<PlayerTool> Hidden { get; init; } = [];
}
