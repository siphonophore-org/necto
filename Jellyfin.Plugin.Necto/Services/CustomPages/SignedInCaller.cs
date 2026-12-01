using System;
using System.Security.Authentication;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Common.Extensions;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Http;

namespace Jellyfin.Plugin.Necto.Services.CustomPages;

/// <summary>
/// Decides whether the credentials on a request to an anonymous Pages route count as a signed in caller. It applies
/// the checks Jellyfin's own sign-in applies to every other route, since reading a token alone skips them.
/// </summary>
public static class SignedInCaller
{
    /// <summary>
    /// Reads a request's credentials and keeps them only when they count as a signed in caller.
    /// </summary>
    /// <param name="authorization">Reads the token on the request.</param>
    /// <param name="network">Tells whether the request comes from the local network.</param>
    /// <param name="request">The request.</param>
    /// <returns>The caller's authorization, or <c>null</c> for a caller that counts as not signed in.</returns>
    public static async Task<AuthorizationInfo?> ResolveAsync(IAuthorizationContext authorization, INetworkManager network, HttpRequest request)
    {
        ArgumentNullException.ThrowIfNull(authorization);
        ArgumentNullException.ThrowIfNull(network);
        ArgumentNullException.ThrowIfNull(request);

        AuthorizationInfo info;
        try
        {
            info = await authorization.GetAuthorizationInfo(request).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is AuthenticationException or SecurityException)
        {
            return null;
        }

        // The same address Jellyfin's sign-in checks, which comes from X-Forwarded-For only behind a known proxy.
        var local = network.IsInLocalNetwork(request.HttpContext.GetNormalizedRemoteIP());
        return Admits(info, local) ? info : null;
    }

    /// <summary>
    /// Works out whether resolved credentials count as a signed in caller. The token must be valid, and a user must be
    /// enabled, allowed to connect from outside when the request is not local, and inside their access schedule.
    /// </summary>
    /// <param name="info">The resolved credentials.</param>
    /// <param name="fromLocalNetwork">Whether the request comes from the local network.</param>
    /// <returns><c>true</c> when the caller counts as signed in.</returns>
    public static bool Admits(AuthorizationInfo info, bool fromLocalNetwork)
    {
        ArgumentNullException.ThrowIfNull(info);

        if (!info.IsAuthenticated)
        {
            return false;
        }

        if (info.IsApiKey)
        {
            return true;
        }

        var user = info.User;
        if (user is null || user.Id == Guid.Empty || user.HasPermission(PermissionKind.IsDisabled))
        {
            return false;
        }

        if (!fromLocalNetwork && !user.HasPermission(PermissionKind.EnableRemoteAccess))
        {
            return false;
        }

        // Jellyfin leaves administrators out of the access schedule, so the pages do too.
        return user.HasPermission(PermissionKind.IsAdministrator) || user.IsParentalScheduleAllowed();
    }
}
