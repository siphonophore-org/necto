using System;
using System.Security.Claims;
using Siphonophore.Stolon;
using Jellyfin.Plugin.Necto.Services.Ddns;

namespace Jellyfin.Plugin.Necto.Api.Ddns;

/// <summary>
/// The Jellyfin user behind a request, so an activity entry for an administrator's change says who made it.
/// </summary>
public static class ActivityUser
{
    /// <summary>
    /// The name of the signed-in user, for an activity overview that says who made the change.
    /// </summary>
    /// <param name="user">The request's user.</param>
    /// <returns>The user's name, or "An administrator" in the server's language when the request carries none.</returns>
    public static string NameOf(ClaimsPrincipal? user)
    {
        var name = user?.FindFirst(ClaimTypes.Name)?.Value;
        return string.IsNullOrWhiteSpace(name) ? ServerText.Get(TranslationKeys.ActivityAnAdministrator) : name;
    }
}
