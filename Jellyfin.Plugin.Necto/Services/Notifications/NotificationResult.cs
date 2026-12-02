namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// What a test or a send to one channel did, in a sentence a person reads.
/// </summary>
/// <param name="Status">What became of it.</param>
/// <param name="Message">What happened.</param>
public sealed record NotificationResult(NotificationSendStatus Status, string Message)
{
    /// <summary>Gets a value indicating whether it did not fail.</summary>
    public bool Ok => Status != NotificationSendStatus.Failed;
}
