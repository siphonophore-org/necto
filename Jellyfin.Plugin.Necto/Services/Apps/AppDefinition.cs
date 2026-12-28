using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One app as the administrator built it.
/// </summary>
public sealed record AppDefinition
{
    /// <summary>Gets the app's id, which stays the same when its address changes.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets the last part of its address, such as <c>movies</c>.</summary>
    public string Slug { get; init; } = string.Empty;

    /// <summary>Gets the name under its icon.</summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>Gets the accent color, as <c>#rrggbb</c>.</summary>
    public string Color { get; init; } = "#00a4dc";

    /// <summary>Gets the symbol its icon is drawn with.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets the way its icon is drawn from the symbol.</summary>
    public IconStyle IconStyle { get; init; }

    /// <summary>Gets the screens in the order of its tab bar.</summary>
    public IReadOnlyList<AppScreen> Screens { get; init; } = [];

    /// <summary>Gets the blocks the administrator made, which its screens show by their id.</summary>
    public IReadOnlyList<AppComponent> Components { get; init; } = [];

    /// <summary>Gets how the buttons on an item's page look, one for each of them.</summary>
    public IReadOnlyList<AppButton> Buttons { get; init; } = [];

    /// <summary>Gets the shape the player shows a cover in.</summary>
    public CardShape PlayerArt { get; init; }

    /// <summary>Gets a value indicating whether it looks as <see cref="Style"/> says, and not as the settings say for every app.</summary>
    public bool OwnStyle { get; init; }

    /// <summary>Gets how it looks when it has a style of its own.</summary>
    public AppStyle Style { get; init; } = new();

    /// <summary>Gets the programs it calls through the server.</summary>
    public IReadOnlyList<AppService> Services { get; init; } = [];

    /// <summary>Gets what its players offer.</summary>
    public AppPlayer Player { get; init; } = new();

    /// <summary>Gets when it was last saved.</summary>
    public DateTime Updated { get; init; }
}
