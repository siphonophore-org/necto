using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Configuration.Invites;

namespace Jellyfin.Plugin.Necto.Services.Invites;

/// <summary>
/// What a new or changed invite preset holds, as the Invites tool sends it.
/// </summary>
public class InvitePresetRequest
{
    /// <summary>Gets or sets the preset's name.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets the welcome message the signup page shows.</summary>
    public string Message { get; set; } = string.Empty;

    /// <summary>Gets or sets the links shown to a new user once the account is made.</summary>
    public List<InviteResource> Resources { get; set; } = new();

    /// <summary>Gets or sets the group a new account joins, or <c>null</c> for the group set for new users.</summary>
    public Guid? GroupId { get; set; }

    /// <summary>Gets or sets how many days after it is made a new invite stops working. 0 is never.</summary>
    public int ExpiryDays { get; set; }

    /// <summary>Gets or sets how many accounts a new invite may make. 0 is no limit.</summary>
    public int MaxUses { get; set; }
}
