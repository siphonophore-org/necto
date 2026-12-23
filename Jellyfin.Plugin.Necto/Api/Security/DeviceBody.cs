using System;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// A device to remove or unblock. Its id is sent in the body, since an app may put any character in it.
/// </summary>
/// <param name="DeviceId">The device's id.</param>
/// <param name="UserId">The account, which only an administrator names.</param>
public sealed record DeviceBody(string? DeviceId, Guid? UserId = null);
