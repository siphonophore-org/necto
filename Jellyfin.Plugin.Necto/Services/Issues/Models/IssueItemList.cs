using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Issues.Models;

/// <summary>
/// The playable items the issue page lists: its suggestions, or what a search found.
/// </summary>
public class IssueItemList
{
    /// <summary>Gets or sets the items.</summary>
    public List<IssueItem> Items { get; set; } = new();
}
