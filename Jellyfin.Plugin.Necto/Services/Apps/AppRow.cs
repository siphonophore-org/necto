using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// How a live list draws each row. Every text may hold fields in braces.
/// </summary>
public sealed record AppRow
{
    /// <summary>Gets its first line.</summary>
    public string Title { get; init; } = string.Empty;

    /// <summary>Gets its second line.</summary>
    public string Line { get; init; } = string.Empty;

    /// <summary>Gets the text at its end.</summary>
    public string Note { get; init; } = string.Empty;

    /// <summary>Gets its state.</summary>
    public string Badge { get; init; } = string.Empty;

    /// <summary>Gets what must be true for the state to be green.</summary>
    public string Good { get; init; } = string.Empty;

    /// <summary>Gets what must be true for the state to be red.</summary>
    public string Bad { get; init; } = string.Empty;

    /// <summary>Gets its icon.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets how full its bar is, or an empty text for no bar.</summary>
    public string Share { get; init; } = string.Empty;

    /// <summary>Gets what a full bar stands for.</summary>
    public string Most { get; init; } = string.Empty;

    /// <summary>Gets what must be true for a row to show.</summary>
    public string When { get; init; } = string.Empty;

    /// <summary>Gets what the rows are ordered by.</summary>
    public string Sort { get; init; } = string.Empty;

    /// <summary>Gets a value indicating whether the order runs from high to low.</summary>
    public bool Descending { get; init; }

    /// <summary>Gets more about a row: the columns of a table, and what a tap on it opens.</summary>
    public IReadOnlyList<AppPair> Facts { get; init; } = [];
}
