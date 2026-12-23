using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers who is asked about a new device, who may answer, and what each answer does.
/// </summary>
public sealed class ApprovalServiceTests : IDisposable
{
    private readonly SecurityHarness _h = new();

    public void Dispose() => _h.Dispose();

    private Task<ApprovalOutcome> SignInAsync(User user, string device = "phone") => _h.Approvals.SignInAsync(user, SecurityHarness.Phone(device), CancellationToken.None);

    private Task<ApprovalOutcome> CodeAsync(User user, bool byAdministrator = false)
        => _h.Approvals.QuickConnectAsync(user, SecurityHarness.Phone("tv"), "123456", _h.Time.Now.UtcDateTime.AddMinutes(3), byAdministrator, CancellationToken.None);

    /// <summary>
    /// An administrator signs in on any device with nothing asked, sent, or written.
    /// True: Security can never lock an administrator out.
    /// False: an administrator would wait on their own server.
    /// </summary>
    [Fact]
    public async Task Administrator_IsNeverAsked()
    {
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(ApprovalMode.Admin, ApprovalMode.Admin);

        Assert.Equal(ApprovalOutcome.Allowed, await SignInAsync(admin));
        Assert.Equal(ApprovalOutcome.Allowed, await CodeAsync(admin, true));

        Assert.Equal(0, _h.Writes);
        Assert.Empty(_h.Waiting.List());
        Assert.Empty(_h.Notifier.Keys);
    }

    /// <summary>
    /// With Security off nothing is asked, and nothing waits or can be decided.
    /// True: the tool costs nothing while off.
    /// False: an install that never turned it on would hold sign ins.
    /// </summary>
    [Fact]
    public async Task Off_AsksNothing()
    {
        var user = _h.Users.Add("viewer");
        _h.Config.Configuration.Security.Enabled = false;

        Assert.Equal(ApprovalOutcome.Allowed, await SignInAsync(user));

        Assert.Equal(0, _h.Writes);
        Assert.Empty(_h.Approvals.RequestsFor(user));
    }

    /// <summary>
    /// A new device waits, a second try joins the same request without another notification, and approving it lets the next try in.
    /// True: a late approval still counts, and the phone rings once.
    /// False: an app that gave up would ask again for ever.
    /// </summary>
    [Fact]
    public async Task NewDevice_LateApproval_LetsTheNextTryIn()
    {
        var user = _h.Users.Add("viewer");
        _h.Browsers.Add(user.Id);
        Assert.Equal(ApprovalOutcome.TimedOut, await SignInAsync(user));
        Assert.Equal(ApprovalOutcome.TimedOut, await SignInAsync(user));

        var request = Assert.Single(_h.Approvals.RequestsFor(user));
        Assert.True(await _h.Approvals.DecideAsync(request.Id, DeviceVerdict.Approved, user));

        Assert.Equal(ApprovalOutcome.Allowed, await SignInAsync(user));
        Assert.Equal(new[] { "phone" }, _h.DevicesOf(user));
        Assert.Single(await _h.SentAsync());
        Assert.Equal(new[] { "Device approved" }, _h.Activity.Names);
    }

    /// <summary>
    /// A decision made while the app waits is answered right away.
    /// True: the app signs in as soon as it is approved.
    /// False: every approval would need a second try.
    /// </summary>
    [Theory]
    [InlineData(DeviceVerdict.Approved, ApprovalOutcome.Allowed)]
    [InlineData(DeviceVerdict.Denied, ApprovalOutcome.Refused)]
    [InlineData(DeviceVerdict.Ignored, ApprovalOutcome.Refused)]
    public async Task DecisionWhileWaiting_AnswersTheApp(DeviceVerdict verdict, ApprovalOutcome expected)
    {
        var user = _h.Users.Add("viewer");
        _h.Config.Configuration.Security.WaitSeconds = 30;
        var signingIn = SignInAsync(user);
        await _h.SentAsync();

        Assert.True(await _h.Approvals.DecideAsync(_h.Approvals.RequestsFor(user).Single().Id, verdict, user));

        Assert.Equal(expected, await signingIn);
    }

    /// <summary>
    /// A denied device is refused at once with nothing sent, and is signed out where it was signed in.
    /// True: a stranger with the password cannot ring the owner's phone again.
    /// False: a denial would only last until the next try.
    /// </summary>
    [Fact]
    public async Task DeniedDevice_IsRefusedQuietly()
    {
        var user = _h.Users.Add("viewer");
        await SignInAsync(user);
        await _h.SentAsync();
        _h.SignIn(user, "phone");
        await _h.Approvals.DecideAsync(_h.Approvals.RequestsFor(user).Single().Id, DeviceVerdict.Denied, user);
        var sent = _h.Notifier.Keys.Count;

        Assert.Equal(ApprovalOutcome.Refused, await SignInAsync(user));

        Assert.Empty(_h.Waiting.List());
        Assert.Equal(sent, _h.Notifier.Keys.Count);
        Assert.Contains(_h.Sessions.Stub.Calls, c => c.Name == "Logout");
    }

    /// <summary>
    /// An ignored device may ask again once its hours are over.
    /// True: Ignore quiets a device for a while.
    /// False: it would block it for good.
    /// </summary>
    [Fact]
    public async Task IgnoredDevice_AsksAgainAfterItsHours()
    {
        var user = _h.Users.Add("viewer");
        await SignInAsync(user);
        await _h.Approvals.DecideAsync(_h.Approvals.RequestsFor(user).Single().Id, DeviceVerdict.Ignored, user);
        Assert.Equal(ApprovalOutcome.Refused, await SignInAsync(user));

        _h.Time.Now = _h.Time.Now.AddHours(24);

        Assert.Equal(ApprovalOutcome.TimedOut, await SignInAsync(user));
        Assert.Single(_h.Waiting.List());
    }

    /// <summary>
    /// A second new device is refused while one waits.
    /// True: a stolen password cannot flood its owner.
    /// False: every made up device would ring the phone.
    /// </summary>
    [Fact]
    public async Task SecondDevice_IsRefusedWhileOneWaits()
    {
        var user = _h.Users.Add("viewer");
        await SignInAsync(user);

        Assert.Equal(ApprovalOutcome.Refused, await SignInAsync(user, "other"));

        Assert.Single(await _h.SentAsync());
    }

    /// <summary>
    /// A member who may not approve their own devices, and any other member, cannot decide a request. An administrator can.
    /// True: Admin means an administrator, and nobody approves someone else's device.
    /// False: a member could approve themselves or another account.
    /// </summary>
    [Fact]
    public async Task Decide_OnlyByWhoMay()
    {
        var user = _h.Users.Add("viewer");
        var other = _h.Users.Add("other");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(ApprovalMode.Admin);
        await SignInAsync(user);
        var id = _h.Approvals.RequestsFor(admin).Single().Id;

        Assert.Empty(_h.Approvals.RequestsFor(user));
        Assert.Empty(_h.Approvals.RequestsFor(other));
        Assert.False(await _h.Approvals.DecideAsync(id, DeviceVerdict.Approved, other));
        Assert.False(await _h.Approvals.DecideAsync(id, DeviceVerdict.Approved, user));
        Assert.True(await _h.Approvals.DecideAsync(id, DeviceVerdict.Approved, admin));
        Assert.False(await _h.Approvals.DecideAsync(id, DeviceVerdict.Denied, admin));
    }

    /// <summary>
    /// The member is told when they can approve, and administrators when the member cannot or has no browser set up.
    /// True: someone always hears about a sign in that waits.
    /// False: a member with no browser would be locked out with nobody told.
    /// </summary>
    [Theory]
    [InlineData(ApprovalMode.User, true, true, false)]
    [InlineData(ApprovalMode.User, false, true, true)]
    [InlineData(ApprovalMode.Admin, true, false, true)]
    public async Task Asked_AreThoseWhoCanApprove(ApprovalMode mode, bool hasBrowser, bool asksUser, bool asksAdministrators)
    {
        var user = _h.Users.Add("viewer");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(mode);
        if (hasBrowser)
        {
            _h.Browsers.Add(user.Id);
        }

        await SignInAsync(user);
        var sent = Assert.Single(await _h.SentAsync());

        Assert.Equal(asksUser ? user.Id : null, sent.UserId);
        Assert.Equal(asksAdministrators ? new[] { admin.Id } : Array.Empty<Guid>(), sent.OtherUserIds);
        Assert.Equal(asksAdministrators ? NectoEventAudience.All : NectoEventAudience.Users, sent.Audience);
        Assert.True(sent.Required && sent.Urgent);
        Assert.Contains("viewer", sent.Body, StringComparison.Ordinal);
        Assert.Contains("Pixel", sent.Body, StringComparison.Ordinal);
    }

    /// <summary>
    /// A request ends after its minutes, and can no longer be approved.
    /// True: an old notification cannot let a stranger in the next day.
    /// False: a request would stay open for ever.
    /// </summary>
    [Fact]
    public async Task Request_Ends()
    {
        var user = _h.Users.Add("viewer");
        await SignInAsync(user);
        var id = _h.Approvals.RequestsFor(user).Single().Id;

        _h.Time.Now = _h.Time.Now.AddMinutes(10);

        Assert.Empty(_h.Approvals.RequestsFor(user));
        Assert.False(await _h.Approvals.DecideAsync(id, DeviceVerdict.Approved, user));
    }

    /// <summary>
    /// The first device of an invited account is trusted once.
    /// True: someone who joins by an invite can sign in.
    /// False: they would be asked to approve a device with no device to approve it on.
    /// </summary>
    [Fact]
    public async Task InvitedAccount_FirstDeviceIsTrusted()
    {
        var user = _h.Users.Add("joined");
        _h.Keeper.TrustNext(user.Id);

        Assert.Equal(ApprovalOutcome.Allowed, await SignInAsync(user, "first"));
        Assert.Equal(ApprovalOutcome.TimedOut, await SignInAsync(user, "second"));

        Assert.Equal(new[] { "first" }, _h.DevicesOf(user));
    }

    /// <summary>
    /// With no approval on Quick Connect, entering the code approves the device.
    /// True: a member adds a TV by entering its code.
    /// False: the TV would be signed in and then refused.
    /// </summary>
    [Fact]
    public async Task QuickConnect_None_ApprovesTheDevice()
    {
        var user = _h.Users.Add("viewer");

        Assert.Equal(ApprovalOutcome.Allowed, await CodeAsync(user));

        Assert.Equal(new[] { "tv" }, _h.DevicesOf(user));
        Assert.Empty(_h.Waiting.List());
    }

    /// <summary>
    /// With approval on Quick Connect the code waits, ends when Jellyfin's code does, and is authorized once approved.
    /// True: the TV signs in when someone approves it.
    /// False: an approved TV would need a new code.
    /// </summary>
    [Fact]
    public async Task QuickConnect_Admin_WaitsAndAuthorizesTheCode()
    {
        var user = _h.Users.Add("viewer");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(ApprovalMode.User, ApprovalMode.Admin);

        Assert.Equal(ApprovalOutcome.TimedOut, await CodeAsync(user));
        var request = _h.Approvals.RequestsFor(admin).Single();
        Assert.Equal(_h.Time.Now.UtcDateTime.AddMinutes(3), request.ExpiresUtc);
        Assert.False(await _h.Approvals.DecideAsync(request.Id, DeviceVerdict.Approved, user));
        Assert.True(await _h.Approvals.DecideAsync(request.Id, DeviceVerdict.Approved, admin));

        var authorized = Assert.Single(_h.QuickConnectStub.Calls, c => c.Name == "AuthorizeRequest");
        Assert.Equal(new object?[] { user.Id, "123456" }, authorized.Args.Take(2));
        Assert.Equal(new[] { "tv" }, _h.DevicesOf(user));
    }

    /// <summary>
    /// With browser notifications off for the server, administrators are asked for a member who had set a browser up.
    /// True: someone always hears about a sign-in that waits.
    /// False: it would wait unseen, since the member's browser gets nothing.
    /// </summary>
    [Fact]
    public async Task Asked_BrowserNotificationsOff_AsksAdministrators()
    {
        var user = _h.Users.Add("viewer");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Browsers.Add(user.Id);
        _h.Config.Configuration.Notifications.BrowserNotifications = false;

        await SignInAsync(user);

        var asked = Assert.Single(await _h.SentAsync());
        Assert.Equal(new[] { admin.Id }, asked.OtherUserIds);
        Assert.Equal(NectoEventAudience.All, asked.Audience);
    }

    /// <summary>
    /// A code Jellyfin no longer takes, because it ended or Quick Connect was turned off, leaves its device approved.
    /// True: the approval holds, and the TV signs in with its next code.
    /// False: approving would answer with an error and leave the page unsure what happened.
    /// </summary>
    /// <param name="turnedOff">Whether Quick Connect was turned off, or the code ended.</param>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task QuickConnect_CodeNoLongerTaken_KeepsTheApproval(bool turnedOff)
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User, ApprovalMode.User);
        _h.QuickConnectStub.Answer("AuthorizeRequest", _ => Task.FromException<bool>(turnedOff
            ? new MediaBrowser.Controller.Authentication.AuthenticationException("off")
            : new MediaBrowser.Common.Extensions.ResourceNotFoundException("ended")));

        await CodeAsync(user);
        Assert.True(await _h.Approvals.DecideAsync(_h.Waiting.List().Single().Id, DeviceVerdict.Approved, user));

        Assert.Equal(new[] { "tv" }, _h.DevicesOf(user));
    }

    /// <summary>
    /// Quick Connect never lets a denied device in, unless an administrator enters its code.
    /// True: a denied device has no way round.
    /// False: Quick Connect would undo a denial.
    /// </summary>
    [Fact]
    public async Task QuickConnect_DeniedDevice_IsRefused()
    {
        var user = _h.Users.Add("viewer");
        await _h.Keeper.DecideAsync(user, new KeptDevice { Id = "tv", Verdict = DeviceVerdict.Denied }, CancellationToken.None);

        Assert.Equal(ApprovalOutcome.Refused, await CodeAsync(user));
        Assert.Equal(ApprovalOutcome.Allowed, await CodeAsync(user, byAdministrator: true));
    }

    /// <summary>
    /// Removing an approved device signs it out and makes it ask again, and unblocking a denied one lets it ask.
    /// True: both undo a decision and nothing more.
    /// False: a removed device could go on, or an unblocked one would be let in unasked.
    /// </summary>
    [Fact]
    public async Task Forget_MakesTheDeviceAskAgain()
    {
        var user = _h.Users.Add("viewer");
        _h.SignIn(user, "phone");
        await _h.Keeper.SyncAsync(CancellationToken.None);

        Assert.False(await _h.Approvals.ForgetAsync(user, "phone", DeviceVerdict.Denied, CancellationToken.None));
        Assert.True(await _h.Approvals.ForgetAsync(user, "phone", DeviceVerdict.Approved, CancellationToken.None));

        Assert.Empty(_h.DevicesOf(user));
        Assert.Contains(_h.Sessions.Stub.Calls, c => c.Name == "Logout");
        Assert.Equal(ApprovalOutcome.TimedOut, await SignInAsync(user));
    }

    /// <summary>
    /// A member may no longer decide a request once their group asks for an administrator.
    /// True: tightening a group holds from that moment.
    /// False: a member could still approve what was already waiting.
    /// </summary>
    [Fact]
    public async Task Decide_AfterTheGroupAsksForAnAdministrator_IsRefusedForTheMember()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User);
        await SignInAsync(user);
        var request = _h.Waiting.List().Single();
        Assert.True(_h.Approvals.MayDecide(request, user));

        _h.Approve(ApprovalMode.Admin);

        Assert.False(await _h.Approvals.DecideAsync(request.Id, DeviceVerdict.Approved, user));
        Assert.Single(_h.Waiting.List());
    }

    /// <summary>
    /// Removing a device signs out every sign-in under its id, whatever the case.
    /// True: a removed device is out.
    /// False: one that spelled its id another way would stay signed in.
    /// </summary>
    [Fact]
    public async Task Forget_SignsOutEverySpellingOfTheId()
    {
        var user = _h.Users.Add("viewer");
        _h.SignIn(user, "ABC");
        await _h.Keeper.SyncAsync(user, CancellationToken.None);
        _h.SignIn(user, "abc");
        _h.SignIn(user, "other");

        Assert.True(await _h.Approvals.ForgetAsync(user, "ABC", DeviceVerdict.Approved, CancellationToken.None));

        Assert.Equal(2, _h.Sessions.Stub.Calls.Count(c => c.Name == "Logout"));
    }

    /// <summary>
    /// A device whose id has a comma is refused without asking anyone.
    /// True: nobody approves a device that can never sign in.
    /// False: it would be approved again and again to no effect.
    /// </summary>
    [Fact]
    public async Task IdWithAComma_IsRefused()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User);

        Assert.Equal(ApprovalOutcome.Refused, await SignInAsync(user, "a,b"));

        Assert.Empty(_h.Waiting.List());
    }
}
