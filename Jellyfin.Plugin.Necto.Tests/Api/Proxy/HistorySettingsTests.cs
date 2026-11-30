using Jellyfin.Plugin.Necto.Api.Proxy;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Proxy;

/// <summary>
/// A save of the visitor history settings is an event only when a setting changed.
/// </summary>
public class HistorySettingsTests
{
    /// <summary>
    /// The same settings saved again are no change, and any differing setting is one.
    /// True: every Settings save writes the history settings without filling the activity log.
    /// False: each save would log a history change, or a real change would go unlogged.
    /// </summary>
    [Fact]
    public void Changed_OnlyForADifferentSetting()
    {
        var before = new VisitorSettings { Enabled = true, HistoryDays = 90, Location = LocationDetail.Country };

        Assert.False(HistorySettings.Changed(before, new VisitorSettings { Enabled = true, HistoryDays = 90, Location = LocationDetail.Country }));
        Assert.True(HistorySettings.Changed(before, new VisitorSettings { Enabled = true, HistoryDays = 30, Location = LocationDetail.Country }));
        Assert.True(HistorySettings.Changed(before, new VisitorSettings { Enabled = true, HistoryDays = 90, Location = LocationDetail.City }));
        Assert.True(HistorySettings.Changed(null, before));
    }
}
