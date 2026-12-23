namespace Jellyfin.Plugin.Necto.Configuration.Security;

/// <summary>
/// Who approves a new device for a group's members.
/// </summary>
public enum ApprovalMode
{
    /// <summary>Nobody has to, so a new device signs in at once.</summary>
    None,

    /// <summary>The member approves it on another device, or an administrator does.</summary>
    User,

    /// <summary>Only an administrator approves it.</summary>
    Admin
}
