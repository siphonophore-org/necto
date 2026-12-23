using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// What the security page shows its viewer.
/// </summary>
/// <param name="IsAdministrator">Whether the viewer is an administrator, who sees every request and nothing else.</param>
/// <param name="IsCovered">Whether the viewer's new devices need approval.</param>
/// <param name="CanEnterCode">Whether the page offers to approve a device by its Quick Connect code.</param>
/// <param name="CanUnblock">Whether the viewer may unblock their own devices, which they may not where administrators approve.</param>
/// <param name="Requests">The requests the viewer may decide, oldest first.</param>
/// <param name="Devices">The viewer's approved devices.</param>
/// <param name="Blocked">The viewer's denied devices.</param>
public sealed record MySecurityView(bool IsAdministrator, bool IsCovered, bool CanEnterCode, bool CanUnblock, IReadOnlyList<SignInRequestView> Requests, IReadOnlyList<DeviceView> Devices, IReadOnlyList<DeviceView> Blocked);
