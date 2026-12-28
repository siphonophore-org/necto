using System;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One value or one light in a block.
/// </summary>
public sealed record AppTile
{
    /// <summary>Gets its name.</summary>
    public string Label { get; init; } = string.Empty;

    /// <summary>Gets its icon.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets the call it reads.</summary>
    public Guid? CallId { get; init; }

    /// <summary>Gets what it shows.</summary>
    public string Value { get; init; } = string.Empty;

    /// <summary>Gets how full its bar is, or an empty text for no bar.</summary>
    public string Share { get; init; } = string.Empty;

    /// <summary>Gets what a full bar stands for.</summary>
    public string Most { get; init; } = string.Empty;

    /// <summary>Gets what must be true for it to be green.</summary>
    public string Good { get; init; } = string.Empty;

    /// <summary>Gets what must be true for it to be red.</summary>
    public string Bad { get; init; } = string.Empty;
}
