using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// One account whose device list Necto keeps, with the list it had before, so it can be put back.
/// </summary>
public class KeptAccount
{
    /// <summary>Gets or sets a value indicating whether Necto keeps the account's device list. Decisions outlive it.</summary>
    public bool Limited { get; set; }

    /// <summary>Gets or sets a value indicating whether the account could use every device before.</summary>
    public bool HadAllDevices { get; set; } = true;

    /// <summary>Gets or sets the devices the account was limited to before.</summary>
    public List<string> HadDevices { get; set; } = new();

    /// <summary>Gets or sets a value indicating whether the account became an administrator's while Necto kept its list.</summary>
    public bool WasAdministrator { get; set; }

    /// <summary>Gets or sets a value indicating whether the next device to sign in is approved, as for an account an invite made.</summary>
    public bool TrustsNext { get; set; }

    /// <summary>Gets or sets the devices something was decided about.</summary>
    public List<KeptDevice> Devices { get; set; } = new();
}
