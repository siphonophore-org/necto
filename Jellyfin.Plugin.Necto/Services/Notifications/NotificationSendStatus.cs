using System.Text.Json.Serialization;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// What became of one send, as the send log shows it.
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter))]
public enum NotificationSendStatus
{
    /// <summary>It reached the channel.</summary>
    Sent,

    /// <summary>There was nowhere to send it, or it was dropped before an app came online.</summary>
    Skipped,

    /// <summary>It waits for an app to come online.</summary>
    Waiting,

    /// <summary>It did not reach the channel.</summary>
    Failed
}
