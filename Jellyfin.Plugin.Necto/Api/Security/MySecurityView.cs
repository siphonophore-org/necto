using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// What the security page shows its viewer.
/// </summary>
/// <param name="IsAdministrator">Whether the viewer is an administrator, who sees every request and has no list of devices.</param>
/// <param name="IsCovered">Whether the viewer's new devices need approval.</param>
/// <param name="CanEnterCode">Whether the page offers to approve a device by its Quick Connect code.</param>
/// <param name="Requests">The requests that wait, oldest first.</param>
/// <param name="Devices">The viewer's approved devices.</param>
public sealed record MySecurityView(bool IsAdministrator, bool IsCovered, bool CanEnterCode, IReadOnlyList<SignInRequestView> Requests, IReadOnlyList<DeviceView> Devices);
