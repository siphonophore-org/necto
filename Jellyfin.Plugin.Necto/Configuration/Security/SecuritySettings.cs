using System;

namespace Jellyfin.Plugin.Necto.Configuration.Security;

/// <summary>
/// The Security settings, in the Security section of Settings.
/// </summary>
public class SecuritySettings
{
    /// <summary>Gets or sets a value indicating whether Security is on. While it is off, no sign in waits and no device list is kept.</summary>
    public bool Enabled { get; set; }

    /// <summary>Gets or sets how long a sign in waits for an approval, in seconds.</summary>
    public int WaitSeconds { get; set; } = 15;

    /// <summary>Gets or sets how long a request can still be approved, in minutes.</summary>
    public int KeepMinutes { get; set; } = 10;

    /// <summary>Gets or sets how long an ignored device is refused, in hours.</summary>
    public int IgnoreHours { get; set; } = 24;

    /// <summary>Keeps every number within what the tool works with, as the Settings page does.</summary>
    public void Clamp()
    {
        WaitSeconds = Math.Clamp(WaitSeconds, 5, 60);
        KeepMinutes = Math.Clamp(KeepMinutes, 1, 60);
        IgnoreHours = Math.Clamp(IgnoreHours, 1, 720);
    }
}
