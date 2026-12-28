using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// How a call uses the records people keep on this server through an app.
/// </summary>
public sealed record AppRecords
{
    /// <summary>Gets the name of the list the records are in.</summary>
    public string Store { get; init; } = string.Empty;

    /// <summary>Gets a value indicating whether every app that names the list has the same one.</summary>
    public bool Shared { get; init; }

    /// <summary>Gets what the call does with them.</summary>
    public RecordsUse Use { get; init; }

    /// <summary>Gets the field of a record that says what it belongs to.</summary>
    public string Key { get; init; } = string.Empty;

    /// <summary>Gets the text that is compared with the key.</summary>
    public string Match { get; init; } = string.Empty;

    /// <summary>Gets the name of a new record.</summary>
    public string Label { get; init; } = string.Empty;

    /// <summary>Gets the fields of a new record.</summary>
    public IReadOnlyList<AppPair> Data { get; init; } = [];
}
