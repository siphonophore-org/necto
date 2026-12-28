using System.IO;
using System.Xml.Serialization;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Accounts;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Configuration;

/// <summary>
/// A fresh install has Everyone, no groups, no group for new users, reset codes hidden, and every rule off.
/// </summary>
public class PluginConfigurationTests
{
    /// <summary>
    /// The defaults give nothing and enforce nothing.
    /// True: installing Necto changes no user's access or account.
    /// False: a new install would hold users to rules no one set.
    /// </summary>
    [Fact]
    public void Defaults_GiveNothingAndEnforceNothing()
    {
        var config = new PluginConfiguration();

        Assert.Empty(config.Groups);
        Assert.Equal(Group.EveryoneId, config.Everyone.Id);
        Assert.True(config.Everyone.IsEveryone);
        Assert.Null(config.GroupSettings.NewUserGroupId);
        Assert.False(config.AccountSettings.ShowResetCodes);
        var accounts = config.Everyone.Permissions.Accounts;
        Assert.False(accounts.Password.Enabled);
        Assert.True(accounts.Password.DisallowEmpty);
        Assert.Equal(8, accounts.Password.MinLength);
        Assert.Equal(PasswordChangeMode.Allowed, accounts.Password.ChangeMode);
        Assert.Null(accounts.Expiry.ExpiresOn);
        Assert.Equal(ExpiryAction.Disable, accounts.Expiry.Action);
        Assert.False(accounts.Inactivity.Enabled);
        Assert.False(accounts.Resets.ShowCodes);
        Assert.Equal(30, accounts.Inactivity.Days);
        Assert.False(accounts.Sessions.Enabled);
        Assert.False(config.Everyone.Permissions.Requests.MayRequest);
    }

    /// <summary>
    /// The style every app shares is kept in the settings file.
    /// True: a style an administrator saved is there after a restart.
    /// False: every app would go back to the default look.
    /// </summary>
    [Fact]
    public void AppStyle_SurvivesTheSettingsFile()
    {
        var config = new PluginConfiguration();
        config.Apps.Style = new AppStyle { Theme = AppTheme.Light, CardCorners = 20, ShowCount = false, MarkColor = "#ff0000" };
        var serializer = new XmlSerializer(typeof(PluginConfiguration));
        using var writer = new StringWriter();
        serializer.Serialize(writer, config);
        using var reader = new StringReader(writer.ToString());

        Assert.Equal(config.Apps.Style, ((PluginConfiguration)serializer.Deserialize(reader)!).Apps.Style);
    }

    /// <summary>
    /// Everyone gives a fresh install's users the updates about their own requests and issues, on every channel.
    /// True: a requester hears their request was approved, declined, or is available, and a reporter that their issue
    /// was decided, as the Requests plugin did by default.
    /// False: no requester would hear about their requests until an administrator set it up.
    /// </summary>
    [Fact]
    public void Defaults_EveryoneGetsTheirOwnUpdates()
    {
        var notifications = new PluginConfiguration().Everyone.Permissions.Notifications;

        var updates = new[] { "requests.approved", "requests.declined", "requests.available", "issues.updated" };
        Assert.Equal(updates, notifications.BrowserEventKeys);
        Assert.Equal(updates, notifications.MessageEventKeys);
        Assert.True(notifications.ByMethod);
        Assert.Null(new Group().Permissions.Notifications.ByMethod);
    }
}
