using Jellyfin.Plugin.Necto.Configuration.Security;

namespace Jellyfin.Plugin.Necto.Configuration.Groups;

/// <summary>
/// Who approves new devices for a group's members, while Security is on.
/// </summary>
public class SecurityPermissions
{
    /// <summary>Gets or sets who approves a sign in with a password.</summary>
    public ApprovalMode SignIn { get; set; } = ApprovalMode.User;

    /// <summary>Gets or sets who approves a Quick Connect code. It counts only while <see cref="SignIn"/> is not <see cref="ApprovalMode.None"/>.</summary>
    public ApprovalMode QuickConnect { get; set; } = ApprovalMode.None;
}
