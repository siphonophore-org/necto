namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// What a device that asked gets back.
/// </summary>
public enum ApprovalOutcome
{
    /// <summary>The device may sign in.</summary>
    Allowed,

    /// <summary>The device's Quick Connect code was authorized while it waited, so nothing is left to do.</summary>
    Authorized,

    /// <summary>Someone refused the device, or it was refused before.</summary>
    Refused,

    /// <summary>Nobody decided in time. The request can still be approved until it expires.</summary>
    TimedOut
}
