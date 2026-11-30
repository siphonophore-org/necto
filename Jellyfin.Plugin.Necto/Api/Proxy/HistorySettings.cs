using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Api.Ddns;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Proxy;

/// <summary>
/// What follows a save of the visitor history settings, from the Settings page or the history's own route.
/// </summary>
internal static class HistorySettings
{
    /// <summary>
    /// Tells whether a save changed the visitor history settings, so only a real change is an event.
    /// </summary>
    /// <param name="before">The settings before, or <c>null</c> when there were none.</param>
    /// <param name="after">The settings saved.</param>
    /// <returns><c>true</c> when any setting differs.</returns>
    public static bool Changed(VisitorSettings? before, VisitorSettings after)
        => before is null || before.Enabled != after.Enabled || before.HistoryDays != after.HistoryDays || before.Location != after.Location;

    /// <summary>
    /// Logs a change to the visitor history settings, then loads or downloads the location database they need and
    /// prunes the history to its new length.
    /// </summary>
    /// <param name="before">The settings before, or <c>null</c> when there were none.</param>
    /// <param name="after">The settings saved.</param>
    /// <param name="user">The administrator who saved them.</param>
    /// <param name="activity">Writes the activity log.</param>
    /// <param name="geo">Loads the location database.</param>
    /// <param name="people">Prunes the history.</param>
    public static void Saved(VisitorSettings? before, VisitorSettings after, ClaimsPrincipal user, ActivityLogger activity, GeoIpService geo, VisitorService people)
    {
        if (Changed(before, after))
        {
            var overview = after.Enabled
                ? ServerText.Format(TranslationKeys.ProxyActivityHistoryOn, ActivityUser.NameOf(user), after.HistoryDays, after.Location)
                : ServerText.Format(TranslationKeys.ProxyActivityHistoryOff, ActivityUser.NameOf(user));
            activity.Log(ServerText.Get(TranslationKeys.ProxyActivityHistorySettingsChanged), "Necto.Proxy.HistorySettingsChanged", overview, userId: ActivityUser.Of(user));
        }

        // Loading or downloading the database can take a while. The status shows progress.
        _ = Task.Run(() => geo.EnsureAsync(VisitorService.RequiredLocation, CancellationToken.None));
        people.Prune();
    }
}
