using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One screen of an app, which its tab bar opens.
/// </summary>
public sealed record AppScreen
{
    /// <summary>Gets the screen's id.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets the name on its tab.</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>Gets the symbol on its tab.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets the blocks from top to bottom.</summary>
    public IReadOnlyList<AppBlock> Blocks { get; init; } = [];
}
