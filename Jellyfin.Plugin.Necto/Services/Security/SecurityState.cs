using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Everything Security stores, by account.
/// </summary>
public class SecurityState
{
    /// <summary>Gets or sets the accounts, by user id.</summary>
    public Dictionary<Guid, KeptAccount> Accounts { get; set; } = new();
}
