using System;
using System.Linq;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Policies;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Policies;

/// <summary>
/// Covers the one way Necto changes a user's policy, one change after another.
/// </summary>
public class PolicyWritesTests
{
    /// <summary>
    /// Changes made at the same time all land.
    /// True: a group's rules and a device approval saved at once both hold.
    /// False: the later one would write back an old copy and undo the other.
    /// </summary>
    [Fact]
    public async Task ChangeAsync_AtTheSameTime_KeepsEveryChange()
    {
        var users = new FakeUsers();
        var user = users.Add("viewer");
        users.Policies[user.Id].EnabledDevices = Array.Empty<string>();

        await Task.WhenAll(Enumerable.Range(0, 25).Select(i => Task.Run(() => PolicyWrites.ChangeAsync(users.Manager, user.Id, policy =>
        {
            policy.EnabledDevices = policy.EnabledDevices.Append("device" + i).ToArray();
            return true;
        }))));

        Assert.Equal(25, users.Policies[user.Id].EnabledDevices.Distinct().Count());
    }

    /// <summary>
    /// Nothing is written when nothing changes or the user is gone, and a change that fails lets the next one through.
    /// True: a sync writes only what differs, and one failure never blocks the rest.
    /// False: every sync would write every user, or one failure would hold every later change.
    /// </summary>
    [Fact]
    public async Task ChangeAsync_WritesOnlyWhatChanges_AndSurvivesAFailure()
    {
        var users = new FakeUsers();
        var user = users.Add("viewer");

        Assert.False(await PolicyWrites.ChangeAsync(users.Manager, user.Id, _ => false));
        Assert.False(await PolicyWrites.ChangeAsync(users.Manager, Guid.NewGuid(), _ => true));
        await Assert.ThrowsAsync<InvalidOperationException>(() => PolicyWrites.ChangeAsync(users.Manager, user.Id, _ => throw new InvalidOperationException("failed")));

        Assert.DoesNotContain(users.Stub.Calls, c => c.Name == "UpdatePolicyAsync");
        Assert.True(await PolicyWrites.ChangeAsync(users.Manager, user.Id, _ => true));
    }
}
