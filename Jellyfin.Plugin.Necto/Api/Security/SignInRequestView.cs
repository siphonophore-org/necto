using System;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// A new device that waits for approval, as the pages show it. It leaves out the device's id and its Quick Connect code.
/// </summary>
/// <param name="Id">The request's id.</param>
/// <param name="UserId">The account it signs in to.</param>
/// <param name="UserName">The account's name.</param>
/// <param name="Device">The device's name.</param>
/// <param name="App">Its app.</param>
/// <param name="Address">The address it asked from, or empty.</param>
/// <param name="IsQuickConnect">Whether it asked with a Quick Connect code.</param>
/// <param name="MayDecide">Whether the caller may decide it.</param>
/// <param name="CreatedUtc">When it asked, in UTC.</param>
/// <param name="ExpiresUtc">When it can no longer be approved, in UTC.</param>
public sealed record SignInRequestView(Guid Id, Guid UserId, string UserName, string Device, string App, string Address, bool IsQuickConnect, bool MayDecide, DateTime CreatedUtc, DateTime ExpiresUtc);
