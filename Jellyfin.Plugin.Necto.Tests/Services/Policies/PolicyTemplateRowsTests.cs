using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Policies;
using Jellyfin.Plugin.Necto.Services.Policies;
using MediaBrowser.Model.Configuration;
using MediaBrowser.Model.Users;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Policies;

/// <summary>
/// Every row a group template sets is a real Jellyfin setting.
/// </summary>
public class PolicyTemplateRowsTests
{
    /// <summary>
    /// Access rows map to user policy properties.
    /// True: each Access value is a property of Jellyfin's user policy.
    /// False: the group editor offers a setting Jellyfin does not have.
    /// </summary>
    [Fact]
    public void AccessRows_MapToUserPolicy()
    {
        var missing = PolicyTemplateRows.Of(typeof(AccessTemplate))
            .SelectMany(r => r.Values)
            .Where(v => typeof(UserPolicy).GetProperty(v.Name) is null)
            .Select(v => v.Name)
            .ToList();

        Assert.Empty(missing);
    }

    /// <summary>
    /// Preferences rows map to user configuration properties.
    /// True: each Preferences value is a property of Jellyfin's user configuration, or the home sections of the
    /// display preferences.
    /// False: the group editor offers a setting Jellyfin does not have.
    /// </summary>
    [Fact]
    public void PreferencesRows_MapToUserConfiguration()
    {
        var missing = PolicyTemplateRows.Of(typeof(PreferencesTemplate))
            .SelectMany(r => r.Values)
            .Where(v => v.Name != nameof(PreferencesTemplate.HomeSections))
            .Where(v => typeof(UserConfiguration).GetProperty(v.Name) is null)
            .Select(v => v.Name)
            .ToList();

        Assert.Empty(missing);
    }

    /// <summary>
    /// Every template property belongs to a row.
    /// True: no template value sits outside a Manage switch.
    /// False: a value would be stored that no row writes.
    /// </summary>
    [Theory]
    [InlineData(typeof(AccessTemplate))]
    [InlineData(typeof(PreferencesTemplate))]
    public void EveryProperty_BelongsToARow(Type partType)
    {
        var rows = PolicyTemplateRows.Of(partType);
        var covered = rows.SelectMany(r => r.Values.Append(r.Switch)).Select(p => p.Name).ToHashSet();
        // Read from a stored configuration only, so members get back every device a group took.
        var loose = partType.GetProperties().Select(p => p.Name).Where(n => !covered.Contains(n) && n != nameof(AccessTemplate.WroteDevices)).ToList();

        Assert.Empty(loose);
    }
}
