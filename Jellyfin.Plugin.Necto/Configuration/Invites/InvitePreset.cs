using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Configuration.Invites;

/// <summary>
/// A named set of invite settings that Add invite fills a new invite from. It holds no link, name, PIN, or uses.
/// </summary>
public class InvitePreset
{
    /// <summary>Gets or sets the preset's id.</summary>
    public Guid Id { get; set; }

    /// <summary>Gets or sets the name Add invite shows.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets the welcome message the signup page shows.</summary>
    public string Message { get; set; } = string.Empty;

    /// <summary>Gets or sets the links shown to a new user once the account is made.</summary>
    public List<InviteResource> Resources { get; set; } = new();

    /// <summary>Gets or sets the group a new account joins, Everyone's id for no group, or <c>null</c> for the group set for new users.</summary>
    public Guid? GroupId { get; set; }

    /// <summary>Gets or sets how many days after it is made a new invite stops working. 0 is never.</summary>
    public int ExpiryDays { get; set; }

    /// <summary>Gets or sets how many accounts a new invite may make. 0 is no limit.</summary>
    public int MaxUses { get; set; }
}
