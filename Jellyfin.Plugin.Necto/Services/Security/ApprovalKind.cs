namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// How a new device asked to sign in.
/// </summary>
public enum ApprovalKind
{
    /// <summary>With the account's password.</summary>
    Password,

    /// <summary>With a Quick Connect code entered for the account.</summary>
    QuickConnect
}
