using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Notifications;
using Jellyfin.Plugin.Necto.Services.Invites;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Notifications;

/// <summary>
/// An event for users goes to the users it is about by the methods their group picks for it, and every event to each
/// administrators' channel that picks it. An event that is not for users never reaches a member.
/// </summary>
public class NotificationRouterTests
{
    private static readonly Guid Viewer = Guid.NewGuid();
    private static readonly Guid Admin = Guid.NewGuid();

    private static NotificationUser[] Users(bool viewerDisabled = false) => new[]
    {
        new NotificationUser(Viewer, false, viewerDisabled),
        new NotificationUser(Admin, true, false)
    };

    private static PluginConfiguration Config(Action<NotificationSettings>? settings = null, params string[] viewerEvents)
    {
        var group = TestGroups.Make("Family", p => p.Notifications.EventKeys.AddRange(viewerEvents), Viewer);
        var config = TestGroups.Config(group);
        config.Notifications = NotificationNormalizer.Normalize(new NotificationSettings());
        config.Notifications.Channels[0].AllEvents = false;
        settings?.Invoke(config.Notifications);
        return config;
    }

    private static NectoEvent Used(Guid? user) => new(InvitesEvents.Used, "Invite used", "viewer joined") { UserId = user };

    /// <summary>
    /// A user facing event goes to its user's browsers and apps when their groups give it.
    /// True: a member hears about their own invite being used.
    /// False: a member who asked for the event would never get it.
    /// </summary>
    [Fact]
    public void Plan_UserEventTheGroupsGive_GoesToTheUsersBrowsersAndApps()
    {
        var sends = NotificationRouter.Plan(Config(null, InvitesEvents.Used), Used(Viewer), Users());

        Assert.Equal(new[] { NotificationTarget.UserBrowsers, NotificationTarget.UserApps }, sends.Select(s => s.Target));
        Assert.All(sends, s => Assert.Equal(new[] { Viewer }, s.Recipients));
    }

    /// <summary>
    /// A user whose groups do not give the event gets nothing.
    /// True: groups decide who hears an event.
    /// False: every user would be sent every event about them.
    /// </summary>
    [Fact]
    public void Plan_EventTheGroupsDoNotGive_ReachesNoUser()
    {
        Assert.Empty(NotificationRouter.Plan(Config(), Used(Viewer), Users()));
    }

    /// <summary>
    /// A required event reaches its user in their browsers though no group gives it.
    /// True: a member always hears about a sign-in only they can approve.
    /// False: a group with the event off would lock its members out of new devices.
    /// </summary>
    [Fact]
    public void Plan_RequiredEvent_ReachesItsUserWhateverTheGroupGives()
    {
        var asked = new NectoEvent(Jellyfin.Plugin.Necto.Services.Security.SecurityEvents.Requested, "New device sign-in", string.Empty) { UserId = Viewer, Required = true };

        var sends = NotificationRouter.Plan(Config(), asked, Users());

        Assert.Contains(sends, s => s.Target == NotificationTarget.UserBrowsers && s.Recipients.Contains(Viewer));
        Assert.Empty(NotificationRouter.Plan(Config(), asked, Users(viewerDisabled: true)));
    }

    /// <summary>
    /// A disabled account gets nothing, even when its groups give the event.
    /// True: a disabled user is never notified.
    /// False: a disabled account would keep getting notifications.
    /// </summary>
    [Fact]
    public void Plan_DisabledUser_GetsNothing()
    {
        Assert.Empty(NotificationRouter.Plan(Config(null, InvitesEvents.Used), Used(Viewer), Users(viewerDisabled: true)));
    }

    /// <summary>
    /// An event that is not for users reaches no member, even from a stored group that picked it.
    /// True: tool events such as proxy bans go only through the administrators' channels.
    /// False: a member could get an event meant for administrators.
    /// </summary>
    [Fact]
    public void Plan_EventNotForUsers_ReachesNoMember()
    {
        var expired = new NectoEvent(InvitesEvents.Expired, "Invites expired", string.Empty);

        Assert.Empty(NotificationRouter.Plan(Config(null, InvitesEvents.Expired), expired, Users()));
    }

    /// <summary>
    /// Each method follows the group's pick for the event.
    /// True: a group that sends an event only as a message never sends it to browsers.
    /// False: one pick would turn on both methods.
    /// </summary>
    [Fact]
    public void Plan_UserEvent_FollowsTheMethodPicked()
    {
        var config = Config();
        config.Groups[0].Permissions.Notifications.ByMethod = true;
        config.Groups[0].Permissions.Notifications.BrowserEventKeys = new();
        config.Groups[0].Permissions.Notifications.MessageEventKeys = new() { InvitesEvents.Used };

        var sends = NotificationRouter.Plan(config, Used(Viewer), Users());

        Assert.Equal(NotificationTarget.UserApps, Assert.Single(sends).Target);
    }

    /// <summary>
    /// An event for users is never sent to a group's members, only to the users it is about.
    /// True: a group that picks Invite used hears only of its own members' invites.
    /// False: every member would hear of every other member's invite.
    /// </summary>
    [Fact]
    public void Plan_UserEvent_NeverGoesToTheWholeGroup()
    {
        var other = Guid.NewGuid();
        var users = Users().Append(new NotificationUser(other, false, false)).ToArray();
        var config = Config(null, InvitesEvents.Used);
        config.Groups[0].MemberIds.Add(other);

        var sends = NotificationRouter.Plan(config, Used(Viewer), users);

        Assert.NotEmpty(sends);
        Assert.All(sends, s => Assert.Equal(new[] { Viewer }, s.Recipients));
    }

    /// <summary>
    /// A group chooses the channels its members get their events on.
    /// True: a group with browser notifications off gets its events only as Jellyfin messages.
    /// False: a group could not keep its members' browsers quiet.
    /// </summary>
    [Fact]
    public void Plan_GroupChannels_PickWhereMembersGetEvents()
    {
        var config = Config(null, InvitesEvents.Used);
        config.Groups[0].Permissions.Notifications.BrowserNotifications = false;

        var sends = NotificationRouter.Plan(config, Used(Viewer), Users());

        Assert.Equal(NotificationTarget.UserApps, Assert.Single(sends).Target);
    }

    /// <summary>
    /// An event for users only skips the channels, and one for channels only skips the users.
    /// True: a request's words for its requester and its words for administrators each go where they belong.
    /// False: a requester would read the server's error, or a channel would get the event twice.
    /// </summary>
    [Fact]
    public void Plan_Audience_PicksUsersOrChannels()
    {
        var config = Config(s => s.Channels[0].AllEvents = true, InvitesEvents.Used);

        var users = NotificationRouter.Plan(config, Used(Viewer) with { Audience = NectoEventAudience.Users }, Users());
        var channels = NotificationRouter.Plan(config, Used(Viewer) with { Audience = NectoEventAudience.Channels }, Users());

        Assert.NotEmpty(users);
        Assert.DoesNotContain(users, s => s.Target == NotificationTarget.Administrators);
        Assert.Equal(NotificationTarget.Administrators, Assert.Single(channels).Target);
    }

    /// <summary>
    /// Turning off browser notifications or Jellyfin messages drops that channel only.
    /// True: each user channel is switched on its own.
    /// False: a channel turned off in Settings would still send.
    /// </summary>
    [Fact]
    public void Plan_UserChannelTurnedOff_IsLeftOut()
    {
        var sends = NotificationRouter.Plan(Config(s => s.BrowserNotifications = false, InvitesEvents.Used), Used(Viewer), Users());

        Assert.Equal(NotificationTarget.UserApps, Assert.Single(sends).Target);
    }

    /// <summary>
    /// Each administrators' channel that picks the event gets it, and one that does not, or is off, gets nothing.
    /// True: each channel picks its own events.
    /// False: a channel would get events it did not pick.
    /// </summary>
    [Fact]
    public void Plan_AdministratorsChannels_GetOnlyTheEventsTheyPick()
    {
        var config = Config(s =>
        {
            s.Channels.Add(new NotificationChannel { Id = "d", Name = "Discord", Kind = NotificationChannelKind.Discord, EventKeys = { InvitesEvents.Used } });
            s.Channels.Add(new NotificationChannel { Id = "w", Name = "Hook", Kind = NotificationChannelKind.Webhook, EventKeys = { InvitesEvents.Locked } });
            s.Channels.Add(new NotificationChannel { Id = "e", Name = "Mail", Kind = NotificationChannelKind.Email, AllEvents = true, Enabled = false });
        });

        var sends = NotificationRouter.Plan(config, Used(null), Users());

        Assert.Equal("d", Assert.Single(sends).ChannelId);
    }

    /// <summary>
    /// The Administrators channel goes to every administrator, and once only to an administrator who gets it as a user.
    /// True: an administrator never gets the same event twice.
    /// False: an administrator would see a doubled notification.
    /// </summary>
    [Fact]
    public void Plan_AdministratorsChannel_SkipsAnAdministratorWhoGetsItAsAUser()
    {
        var config = Config(s => s.Channels[0].AllEvents = true);

        var forViewer = NotificationRouter.Plan(config, Used(Viewer), Users());
        var forAdmin = NotificationRouter.Plan(config, Used(Admin), Users());

        Assert.Equal(new[] { Admin }, forViewer.Single(s => s.Target == NotificationTarget.Administrators).Recipients);
        Assert.DoesNotContain(forAdmin, s => s.Target == NotificationTarget.Administrators);
        Assert.Contains(forAdmin, s => s.Target == NotificationTarget.UserApps && s.Recipients.Contains(Admin));
    }

    /// <summary>
    /// A stored activity log channel plans no send, even before the normalizer drops it.
    /// True: an event is written to the activity log once, by its tool.
    /// False: an event the channel picked would be written twice.
    /// </summary>
    [Fact]
    public void Plan_ActivityLogChannel_SendsNothing()
    {
        var config = Config(s => s.Channels.Add(new NotificationChannel { Id = "activity-log", Kind = NotificationChannelKind.ActivityLog, AllEvents = true }));

        Assert.Empty(NotificationRouter.Plan(config, Used(null), Users()));
    }

    /// <summary>
    /// Each other user an event names gets it too, when their groups give it, once each.
    /// True: everyone who joined a request hears about it.
    /// False: only the first user an event names would hear about it.
    /// </summary>
    [Fact]
    public void Plan_OtherUsers_GetItWhenTheirGroupsGiveIt()
    {
        var stranger = Guid.NewGuid();
        var users = Users().Append(new NotificationUser(stranger, false, false)).ToArray();
        var e = Used(Viewer) with { OtherUserIds = new[] { Viewer, Admin, stranger } };

        var apps = NotificationRouter.Plan(Config(null, InvitesEvents.Used), e, users).Single(s => s.Target == NotificationTarget.UserApps);

        Assert.Equal(new[] { Viewer, Admin }, apps.Recipients);
    }

    /// <summary>
    /// The Administrators channel leaves out the users the event excepts.
    /// True: the administrator who approved a request is not told about their own approval.
    /// False: an administrator would be told what they just did.
    /// </summary>
    [Fact]
    public void Plan_ExceptedAdministrator_IsLeftOut()
    {
        var config = Config(s => s.Channels[0].AllEvents = true);

        var sends = NotificationRouter.Plan(config, Used(null) with { ExceptUserIds = new[] { Admin } }, Users());

        Assert.DoesNotContain(sends, s => s.Target == NotificationTarget.Administrators);
    }

    /// <summary>
    /// A stored configuration whose Everyone picked events with both methods loads with those events on both methods.
    /// True: an upgrade keeps the updates users got about their own requests and issues.
    /// False: an upgrade would silence every user in no group.
    /// </summary>
    [Fact]
    public void StoredEveryone_KeepsItsEventsOnBothMethods()
    {
        const string Xml = """
            <?xml version="1.0" encoding="utf-8"?>
            <PluginConfiguration xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
              <Everyone>
                <Id>5a1f0c7e-0000-4000-8000-000000000001</Id>
                <Name>Everyone</Name>
                <Permissions>
                  <Notifications>
                    <AllEvents>false</AllEvents>
                    <EventKeys><string>requests.approved</string><string>proxy.banned</string></EventKeys>
                    <BrowserNotifications>true</BrowserNotifications>
                    <JellyfinMessages>false</JellyfinMessages>
                  </Notifications>
                </Permissions>
              </Everyone>
            </PluginConfiguration>
            """;
        var config = (PluginConfiguration)new System.Xml.Serialization.XmlSerializer(typeof(PluginConfiguration)).Deserialize(new System.IO.StringReader(Xml.Trim()))!;

        Jellyfin.Plugin.Necto.Services.Groups.GroupNormalizer.Normalize(config);

        Assert.Equal(new[] { "requests.approved" }, config.Everyone.Permissions.Notifications.BrowserEventKeys);
        Assert.Empty(config.Everyone.Permissions.Notifications.MessageEventKeys!);
    }
}
