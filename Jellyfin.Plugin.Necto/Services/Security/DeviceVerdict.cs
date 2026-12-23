namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// What was decided about one device of one account.
/// </summary>
public enum DeviceVerdict
{
    /// <summary>Nothing was decided, so a sign in asks for approval.</summary>
    Unknown,

    /// <summary>The device may sign in.</summary>
    Approved,

    /// <summary>The device is refused until an administrator unblocks it.</summary>
    Denied,

    /// <summary>The device is refused until a set time.</summary>
    Ignored
}
