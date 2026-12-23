using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// The events Security sends. A request reaches whoever can approve it whatever their group sends, so the group editor
/// does not list it.
/// </summary>
public static class SecurityEvents
{
    /// <summary>The key of a new device that waits for approval.</summary>
    public const string Requested = "security.requested";

    /// <summary>The key of a device someone denied.</summary>
    public const string Denied = "security.denied";

    /// <summary>Gets the events Security sends.</summary>
    public static IReadOnlyList<NectoEventInfo> All { get; } = new[]
    {
        new NectoEventInfo(Requested, TranslationKeys.SecurityEventRequested),
        new NectoEventInfo(Denied, TranslationKeys.SecurityEventDenied)
    };
}
