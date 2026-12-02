using System;
using System.Runtime.CompilerServices;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Tasks.Accounts;
using Jellyfin.Plugin.Necto.Tasks.CustomPages;
using Jellyfin.Plugin.Necto.Tasks.Ddns;
using Jellyfin.Plugin.Necto.Tasks.Invites;
using Jellyfin.Plugin.Necto.Tasks.Issues;
using Jellyfin.Plugin.Necto.Tasks.Policies;
using Jellyfin.Plugin.Necto.Tasks.Proxy;
using Jellyfin.Plugin.Necto.Tasks.Requests;
using Jellyfin.Plugin.Necto.Tasks.Scripts;
using Jellyfin.Plugin.Necto.Tasks.Storage;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Model.Tasks;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Tasks;

/// <summary>
/// A tool's scheduled tasks are listed only while the tool is on.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class HiddenTaskTests
{
    /// <summary>
    /// A task is hidden while its tool is off and listed as soon as it is on.
    /// True: Scheduled Tasks lists only what the server uses, with no restart.
    /// False: tasks of a tool that is off would be listed, or a tool's tasks would be missing.
    /// </summary>
    [Theory]
    [InlineData(typeof(CertificateRenewalTask), ToolSwitches.Proxy)]
    [InlineData(typeof(ExternalAccessTask), ToolSwitches.Proxy)]
    [InlineData(typeof(LocationDatabaseTask), ToolSwitches.Proxy)]
    [InlineData(typeof(LocationDatabaseTask), ToolSwitches.WireGuard)]
    [InlineData(typeof(DdnsUpdateTask), ToolSwitches.Ddns)]
    [InlineData(typeof(CheckStorageTask), ToolSwitches.Storage)]
    [InlineData(typeof(SyncProgressTask), ToolSwitches.Requests)]
    [InlineData(typeof(SweepRequestsTask), ToolSwitches.Requests)]
    [InlineData(typeof(RefreshDiscoveryTask), ToolSwitches.Requests)]
    [InlineData(typeof(CleanupRequestsTask), ToolSwitches.Requests)]
    [InlineData(typeof(CleanupIssuesTask), ToolSwitches.Issues)]
    [InlineData(typeof(InviteExpiryTask), ToolSwitches.Invites)]
    [InlineData(typeof(StoreRetentionTask), ToolSwitches.Pages)]
    public void IsHidden_FollowsTheTool(Type type, string tool)
    {
        var plugin = TestPlugin.CreateWithSettings();
        var task = (IConfigurableScheduledTask)RuntimeHelpers.GetUninitializedObject(type);

        Only(plugin, null);
        Assert.True(task.IsHidden);

        Only(plugin, tool);
        Assert.False(task.IsHidden);
        Assert.True(task.IsEnabled);
    }

    /// <summary>
    /// The tasks of the tools that are always on are listed whatever is off.
    /// True: the group rules can always be run from Scheduled Tasks.
    /// False: turning tools off would take the group tasks with them.
    /// </summary>
    [Theory]
    [InlineData(typeof(AccountRulesTask))]
    [InlineData(typeof(PasswordRulesTask))]
    [InlineData(typeof(SessionCleanupTask))]
    [InlineData(typeof(PolicyTemplatesTask))]
    public void IsHidden_GroupTasks_AreAlwaysListed(Type type)
    {
        Only(TestPlugin.CreateWithSettings(), null);

        Assert.False(((IConfigurableScheduledTask)RuntimeHelpers.GetUninitializedObject(type)).IsHidden);
    }

    /// <summary>
    /// A scheduled script's task is hidden while Scripts is off.
    /// True: a script's task leaves the list with its tool and comes back with it.
    /// False: Scheduled Tasks would list scripts that cannot run.
    /// </summary>
    [Fact]
    public void IsHidden_ScriptTask_FollowsScripts()
    {
        var plugin = TestPlugin.CreateWithSettings();
        var script = new ScriptDefinition { Id = Guid.NewGuid(), Name = "Nightly", Enabled = true, Triggers = { ScriptTrigger.Schedule } };
        plugin.MutateConfiguration(c =>
        {
            c.Scripts.Scripts.Add(script);
            return false;
        });
        var task = new NightlyTask();
        task.Initialize(script.Id, null!, null!);

        Only(plugin, ToolSwitches.Scripts);
        Assert.False(task.IsHidden);

        Only(plugin, null);
        Assert.True(task.IsHidden);
    }

    // Turns one tool on and every other off.
    private static void Only(Plugin plugin, string? tool)
        => plugin.MutateConfiguration(c =>
        {
            c.Requests.Enabled = tool == ToolSwitches.Requests;
            c.Issues.Enabled = tool == ToolSwitches.Issues;
            c.InviteSettings.Enabled = tool == ToolSwitches.Invites;
            c.Proxy.Enabled = tool == ToolSwitches.Proxy;
            c.Ddns.Enabled = tool == ToolSwitches.Ddns;
            c.WireGuard.Enabled = tool == ToolSwitches.WireGuard;
            c.Scripts.Enabled = tool == ToolSwitches.Scripts;
            c.CustomPages.Enabled = tool == ToolSwitches.Pages;
            c.Storage.Enabled = tool == ToolSwitches.Storage;
            return false;
        });

    private sealed class NightlyTask : ScriptScheduledTask
    {
    }
}
