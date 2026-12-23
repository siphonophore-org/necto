using System;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// One new device that waits for someone to approve it.
/// </summary>
/// <param name="Id">The request's id.</param>
/// <param name="UserId">The account it signs in to.</param>
/// <param name="UserName">The account's name.</param>
/// <param name="Device">The device.</param>
/// <param name="Kind">How it asked.</param>
/// <param name="NeedsAdministrator">Whether only an administrator may decide.</param>
/// <param name="CreatedUtc">When it asked, in UTC.</param>
/// <param name="ExpiresUtc">When it can no longer be approved, in UTC.</param>
/// <param name="Code">The Quick Connect code to authorize once approved, or <c>null</c>.</param>
public sealed record ApprovalRequest(Guid Id, Guid UserId, string UserName, AskingDevice Device, ApprovalKind Kind, bool NeedsAdministrator, DateTime CreatedUtc, DateTime ExpiresUtc, string? Code = null);
