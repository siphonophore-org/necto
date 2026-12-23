using Jellyfin.Plugin.Necto.Configuration.Security;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Configuration;

/// <summary>
/// Covers the Security settings.
/// </summary>
public class SecuritySettingsTests
{
    /// <summary>
    /// Security starts off, and numbers out of range are brought back in on a save.
    /// True: an update changes nothing until it is turned on, and no app waits for minutes.
    /// False: a typo would hold every sign in open.
    /// </summary>
    [Fact]
    public void Clamp_KeepsNumbersInRange()
    {
        var settings = new SecuritySettings();
        settings.Clamp();
        Assert.False(settings.Enabled);
        Assert.Equal((15, 10, 24), (settings.WaitSeconds, settings.KeepMinutes, settings.IgnoreHours));

        settings = new SecuritySettings { WaitSeconds = 9999, KeepMinutes = 0, IgnoreHours = -1 };
        settings.Clamp();
        Assert.Equal((60, 1, 1), (settings.WaitSeconds, settings.KeepMinutes, settings.IgnoreHours));
    }
}
