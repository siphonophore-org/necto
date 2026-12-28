using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A button in a block.
/// </summary>
public sealed record AppAction
{
    /// <summary>Gets the button's id.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets its name.</summary>
    public string Label { get; init; } = string.Empty;

    /// <summary>Gets its icon.</summary>
    public string Symbol { get; init; } = string.Empty;

    /// <summary>Gets its look. A destructive one asks first.</summary>
    public ButtonStyle Style { get; init; } = ButtonStyle.Secondary;

    /// <summary>Gets what it does.</summary>
    public ActionDoes Does { get; init; }

    /// <summary>Gets the call it runs.</summary>
    public Guid? CallId { get; init; }

    /// <summary>Gets the screen it opens.</summary>
    public Guid? ScreenId { get; init; }

    /// <summary>Gets the web address it opens.</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>Gets what must be true of a row for the button to be on it.</summary>
    public string When { get; init; } = string.Empty;

    /// <summary>Gets the question it asks first, or an empty text for none.</summary>
    public string Ask { get; init; } = string.Empty;

    /// <summary>Gets what it says once the call worked.</summary>
    public string Done { get; init; } = string.Empty;

    /// <summary>Gets the form it opens first, or none.</summary>
    public IReadOnlyList<AppField> Fields { get; init; } = [];

    /// <summary>Gets who sees it.</summary>
    public AppAudience Audience { get; init; }
}
