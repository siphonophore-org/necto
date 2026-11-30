using System;

namespace Jellyfin.Plugin.Necto.Services.Requests.Models;

/// <summary>
/// Someone who joined another person's request for a title they want too, to be told as its requester is.
/// </summary>
public class RequestJoiner
{
    /// <summary>Gets or sets who joined. Empty when the viewer may not see who.</summary>
    public Guid UserId { get; set; }

    /// <summary>Gets or sets their name. Empty when the viewer may not see who.</summary>
    public string UserName { get; set; } = string.Empty;

    /// <summary>Gets or sets when they joined.</summary>
    public DateTime JoinedUtc { get; set; }
}
