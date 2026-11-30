namespace Jellyfin.Plugin.Necto.Services.Requests.Models;

/// <summary>
/// The body of a decline.
/// </summary>
public class DeclineRequest
{
    /// <summary>Gets or sets the reason shown to the requester, if any.</summary>
    public string? Reason { get; set; }
}
