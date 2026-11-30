using System;
using Jellyfin.Plugin.Necto.Configuration.Accounts;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Configuration.Invites;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Groups;

/// <summary>
/// A user's group is the one that lists them, the first in list order should a stored config list them twice, or Everyone,
/// and a user who is gone leaves no trace.
/// </summary>
public class GroupMembershipTests
{
    /// <summary>
    /// A user is in one group, so a stored config that lists them twice gives only the first.
    /// True: one group decides everything a user may do.
    /// False: a second group would still add to a user's permissions.
    /// </summary>
    [Fact]
    public void GroupOf_UserListedTwice_GetsTheFirst()
    {
        var user = Guid.NewGuid();
        var a = TestGroups.Make("A", user);
        var b = TestGroups.Make("B");
        var c = TestGroups.Make("C", user);

        var group = GroupMembership.GroupOf(TestGroups.Config(a, b, c), user);

        Assert.Equal(a.Id, group.Id);
    }

    /// <summary>
    /// A user in no group takes Everyone.
    /// True: every user has exactly one source of permissions or more.
    /// False: an ungrouped user would have no group at all.
    /// </summary>
    [Fact]
    public void GroupOf_UserInNoGroup_GetsEveryone()
    {
        var groups = GroupMembership.GroupIdsOf(TestGroups.Config(TestGroups.Make("A", Guid.NewGuid())), Guid.NewGuid());

        Assert.Equal(new[] { Group.EveryoneId }, groups);
    }

    /// <summary>
    /// Forgetting a user drops them from every group, the password rule records, and the invites they made, and leaves
    /// everyone else alone.
    /// True: a deleted or half made account leaves no membership and no working link behind.
    /// False: a gone user would stay a member, or their links would keep making accounts.
    /// </summary>
    [Fact]
    public void Forget_DropsTheUserEverywhere()
    {
        var gone = Guid.NewGuid();
        var other = Guid.NewGuid();
        var config = TestGroups.Config(TestGroups.Make("A", gone, other), TestGroups.Make("B", gone));
        config.ProviderEnrollments.Add(new ProviderEnrollment { UserId = gone });
        config.ProviderEnrollments.Add(new ProviderEnrollment { UserId = other });
        config.Invites.Add(new Invite { Id = Guid.NewGuid(), CreatedBy = gone });
        config.Invites.Add(new Invite { Id = Guid.NewGuid(), CreatedBy = other });
        config.Invites.Add(new Invite { Id = Guid.NewGuid() });

        var removed = GroupMembership.Forget(config, gone);

        Assert.Equal(4, removed);
        Assert.Equal(new[] { other }, config.Groups[0].MemberIds);
        Assert.Empty(config.Groups[1].MemberIds);
        Assert.Equal(other, Assert.Single(config.ProviderEnrollments).UserId);
        Assert.Equal(2, config.Invites.Count);
        Assert.DoesNotContain(config.Invites, i => i.CreatedBy == gone);
        Assert.Equal(0, GroupMembership.Forget(config, gone));
    }
}
