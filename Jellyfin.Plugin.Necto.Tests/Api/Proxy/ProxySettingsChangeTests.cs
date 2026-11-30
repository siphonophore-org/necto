using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Api.Proxy;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Proxy;

/// <summary>
/// A Settings save changes only what the page changed in the block list and country list, and keeps the stored routes.
/// </summary>
public class ProxySettingsChangeTests
{
    /// <summary>
    /// An address blocked on the Visitors tab after the Settings page loaded survives that page's save.
    /// True: a save from Settings never unblocks what the Visitors tab blocked since.
    /// False: the save would put back the list as the page loaded it, undoing the block.
    /// </summary>
    [Fact]
    public void MergedWith_KeepsABlockMadeSinceTheLoad()
    {
        var stored = new ProxySettings { Advanced = new ProxyAdvancedSettings { BlockedAddresses = new() { "203.0.113.7", "198.51.100.9" }, Countries = new() { "CN", "RU" } } };
        var change = new ProxySettingsChange
        {
            Enabled = true,
            Advanced = new ProxyAdvancedSettings { BlockedAddresses = new() { "203.0.113.7" }, Countries = new() { "CN" } },
            LoadedBlockedAddresses = new() { "203.0.113.7" },
            LoadedCountries = new() { "CN" }
        };

        var merged = change.MergedWith(stored);

        Assert.Equal(new[] { "203.0.113.7", "198.51.100.9" }, merged.Advanced.BlockedAddresses);
        Assert.Equal(new[] { "CN", "RU" }, merged.Advanced.Countries);
        Assert.True(merged.Enabled);
    }

    /// <summary>
    /// An entry the page removed goes, an entry it added joins, and every other stored entry stays.
    /// True: the administrator's own edit on Settings still applies.
    /// False: a removal on Settings would come back, or an addition would be lost.
    /// </summary>
    [Fact]
    public void MergeList_AppliesOnlyThePagesEdit()
    {
        var stored = new List<string> { "a", "b", "c" };
        var loaded = new List<string> { "a", "b" };
        var sent = new List<string> { "b", "d", " " };

        var merged = ProxySettingsChange.MergeList(stored, loaded, sent);

        Assert.Equal(new[] { "b", "c", "d" }, merged);
    }

    /// <summary>
    /// A caller that sends no loaded list saves the list as sent.
    /// True: the API keeps working for a caller that sends the whole list.
    /// False: such a caller could never clear or replace the list.
    /// </summary>
    [Fact]
    public void MergeList_WithoutALoadedList_TakesTheSentList()
    {
        Assert.Equal(new[] { "x" }, ProxySettingsChange.MergeList(new List<string> { "a" }, null, new List<string> { "x" }));
        Assert.Empty(ProxySettingsChange.MergeList(new List<string> { "a" }, null, null));
    }

    /// <summary>
    /// The routes always come from what is stored, whatever the page sent.
    /// True: a settings save never touches a route.
    /// False: a settings save could drop or change routes.
    /// </summary>
    [Fact]
    public void MergedWith_KeepsTheStoredRoutes()
    {
        var stored = new ProxySettings { Routes = new() { new ProxyRoute { Id = "a", Host = "media.example.com" } } };
        var change = new ProxySettingsChange { Routes = new() };

        Assert.Equal("a", Assert.Single(change.MergedWith(stored).Routes).Id);
    }
}
