using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One field of a form.
/// </summary>
public sealed record AppField
{
    /// <summary>Gets the name the call reads the answer by.</summary>
    public string Key { get; init; } = string.Empty;

    /// <summary>Gets the name over it.</summary>
    public string Label { get; init; } = string.Empty;

    /// <summary>Gets the kind of field.</summary>
    public FieldKind Kind { get; init; }

    /// <summary>Gets a value indicating whether the form needs it.</summary>
    public bool Required { get; init; }

    /// <summary>Gets what it starts with.</summary>
    public string Value { get; init; } = string.Empty;

    /// <summary>Gets the line under it.</summary>
    public string Help { get; init; } = string.Empty;

    /// <summary>Gets what a choice is made from, each a value and its name.</summary>
    public IReadOnlyList<AppPair> Options { get; init; } = [];

    /// <summary>Gets the call whose rows a choice or a list is made from. Each option is then a text with the fields of a row.</summary>
    public Guid? CallId { get; init; }

    /// <summary>Gets what must hold for the form to ask for it, which may name the fields around it. An empty one always does.</summary>
    public string When { get; init; } = string.Empty;

    /// <summary>Gets a value indicating whether it waits under More options.</summary>
    public bool More { get; init; }
}
