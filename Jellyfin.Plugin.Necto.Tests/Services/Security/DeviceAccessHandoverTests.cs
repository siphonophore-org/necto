using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers giving members the devices back that their group's old device list took.
/// </summary>
public class DeviceAccessHandoverTests
{
    private readonly FakeUsers _users = new();
    private readonly FakeConfigurationStore _config = new();

    private Task<int> RunAsync() => new DeviceAccessHandover(_config, _users.Manager, NullLogger<DeviceAccessHandover>.Instance).RunAsync(CancellationToken.None);

    private Jellyfin.Database.Implementations.Entities.User Limited(string name, bool admin = false)
    {
        var user = _users.Add(name, admin);
        _users.Policies[user.Id].EnableAllDevices = false;
        _users.Policies[user.Id].EnabledDevices = new[] { "old" };
        return user;
    }

    /// <summary>
    /// Members of a group that wrote a device list get every device back once. Administrators, and members limited by hand in other groups, are left alone.
    /// True: nobody stays limited by a setting that has no page.
    /// False: a member would be stuck, or a limit set by hand would be lost.
    /// </summary>
    [Fact]
    public async Task Run_GivesOnlyItsMembersEveryDevice()
    {
        var member = Limited("member");
        var byHand = Limited("byhand");
        var admin = Limited("admin", admin: true);
        var group = TestGroups.Make("Kids", member.Id, admin.Id);
        group.Template.Enabled = true;
        group.Template.Access.WroteDevices = true;
        _config.Configuration.Groups.Add(group);

        Assert.Equal(1, await RunAsync());

        Assert.True(_users.Policies[member.Id].EnableAllDevices);
        Assert.False(_users.Policies[byHand.Id].EnableAllDevices);
        Assert.False(_users.Policies[admin.Id].EnableAllDevices);
        Assert.False(group.Template.Access.WroteDevices);

        _users.Policies[member.Id].EnableAllDevices = false;
        Assert.Equal(0, await RunAsync());
        Assert.False(_users.Policies[member.Id].EnableAllDevices);
    }

    /// <summary>
    /// A member who could not be written to is tried again at the next start.
    /// True: one failed write does not leave someone limited for good.
    /// False: the group would be marked done with a member still limited.
    /// </summary>
    [Fact]
    public async Task Run_FailedWrite_IsTriedAgain()
    {
        var member = Limited("member");
        var group = TestGroups.Make("Kids", member.Id);
        group.Template.Enabled = true;
        group.Template.Access.WroteDevices = true;
        _config.Configuration.Groups.Add(group);
        _users.Stub.Answer("UpdatePolicyAsync", _ => throw new InvalidOperationException("busy"));

        Assert.Equal(0, await RunAsync());

        Assert.True(group.Template.Access.WroteDevices);
    }
}
