namespace Jellyfin.Plugin.Necto.Services.Issues.Models;

/// <summary>
/// An administrator's note with a decision on an issue.
/// </summary>
public class IssueDecision
{
    /// <summary>Gets or sets the note, shown to the reporters with the issue. Optional.</summary>
    public string? Note { get; set; }
}
