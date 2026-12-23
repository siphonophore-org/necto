using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Data.Queries;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Notifications;
using MediaBrowser.Common.Extensions;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.QuickConnect;
using MediaBrowser.Controller.Session;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Decides whether a new device may sign in. It lets approved devices in, refuses denied and ignored ones, and asks
/// the member or an administrator about any other.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class ApprovalService
{
    /// <summary>Where a notification opens, relative to the server.</summary>
    public const string PageUrl = "security/";

    private readonly IConfigurationStore _store;
    private readonly IUserManager _userManager;
    private readonly DeviceKeeper _keeper;
    private readonly WaitingRequests _waiting;
    private readonly INotifier _notifier;
    private readonly IQuickConnect _quickConnect;
    private readonly ISessionManager _sessions;
    private readonly IDeviceManager _devices;
    private readonly ActivityLogger _activity;
    private readonly IServerConfigurationManager _serverConfig;
    private readonly ILogger<ApprovalService> _logger;
    private readonly IWebPushStore? _push;
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="ApprovalService"/> class.
    /// </summary>
    /// <param name="store">Reads the settings and the groups.</param>
    /// <param name="userManager">Lists the administrators.</param>
    /// <param name="keeper">Keeps what was decided about each device.</param>
    /// <param name="waiting">Holds the requests that wait.</param>
    /// <param name="notifier">Tells whoever can approve.</param>
    /// <param name="quickConnect">Authorizes a code once it is approved.</param>
    /// <param name="sessions">Signs a refused device out.</param>
    /// <param name="devices">Finds the sign-ins of a refused device.</param>
    /// <param name="activity">Writes the activity entries.</param>
    /// <param name="serverConfig">Gives the server's language.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="push">Says who has a browser to approve with, or <c>null</c> when web push is not set up.</param>
    /// <param name="time">The clock, or <c>null</c> for the system's.</param>
    public ApprovalService(
        IConfigurationStore store,
        IUserManager userManager,
        DeviceKeeper keeper,
        WaitingRequests waiting,
        INotifier notifier,
        IQuickConnect quickConnect,
        ISessionManager sessions,
        IDeviceManager devices,
        ActivityLogger activity,
        IServerConfigurationManager serverConfig,
        ILogger<ApprovalService> logger,
        IWebPushStore? push = null,
        TimeProvider? time = null)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
        _keeper = keeper ?? throw new ArgumentNullException(nameof(keeper));
        _waiting = waiting ?? throw new ArgumentNullException(nameof(waiting));
        _notifier = notifier ?? throw new ArgumentNullException(nameof(notifier));
        _quickConnect = quickConnect ?? throw new ArgumentNullException(nameof(quickConnect));
        _sessions = sessions ?? throw new ArgumentNullException(nameof(sessions));
        _devices = devices ?? throw new ArgumentNullException(nameof(devices));
        _activity = activity ?? throw new ArgumentNullException(nameof(activity));
        _serverConfig = serverConfig ?? throw new ArgumentNullException(nameof(serverConfig));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
        _push = push;
        _time = time ?? TimeProvider.System;
    }

    /// <summary>Gets a value indicating whether Security is on.</summary>
    public bool IsOn => _store.Read(c => c.Security?.Enabled == true);

    /// <summary>
    /// Works out who approves a user's new devices. It is nobody for an administrator, and while Security is off.
    /// </summary>
    /// <param name="user">The user.</param>
    /// <returns>Who approves a sign in and a Quick Connect code.</returns>
    public SecurityPermissions RulesFor(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return _store.Read(c => c.Security?.Enabled == true
            ? PermissionService.Resolve(c, user.Id, IsAdministrator(user)).Security
            : new SecurityPermissions { SignIn = ApprovalMode.None, QuickConnect = ApprovalMode.None });
    }

    /// <summary>
    /// Decides on a sign in whose password was right, and waits for an approval when the device is new.
    /// </summary>
    /// <param name="user">The account.</param>
    /// <param name="device">The device.</param>
    /// <param name="cancellationToken">Stops the wait when the app hangs up.</param>
    /// <returns>Whether the device may sign in.</returns>
    public async Task<ApprovalOutcome> SignInAsync(User user, AskingDevice device, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        ArgumentNullException.ThrowIfNull(device);
        var mode = RulesFor(user).SignIn;
        if (mode == ApprovalMode.None)
        {
            return ApprovalOutcome.Allowed;
        }

        // An account covered only now, such as one that was an administrator, first has its signed in devices trusted.
        await _keeper.SyncAsync(user, cancellationToken).ConfigureAwait(false);
        switch (_keeper.VerdictOn(user.Id, device.Id))
        {
            case DeviceVerdict.Approved:
                return ApprovalOutcome.Allowed;
            case DeviceVerdict.Denied or DeviceVerdict.Ignored:
                _logger.LogDebug("Refused a denied or ignored device of user {UserId}", user.Id);
                return ApprovalOutcome.Refused;
        }

        if (_keeper.TakeTrust(user.Id))
        {
            await RecordAsync(user, device, DeviceVerdict.Approved, null, cancellationToken).ConfigureAwait(false);
            return ApprovalOutcome.Allowed;
        }

        return await AskAsync(user, device, ApprovalKind.Password, mode, null, null, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Decides on a Quick Connect code entered for an account, and waits for an approval when its group asks for one.
    /// </summary>
    /// <param name="user">The account the code signs in to.</param>
    /// <param name="device">The device the code was made for.</param>
    /// <param name="code">The code.</param>
    /// <param name="codeExpiresUtc">When the code ends, in UTC.</param>
    /// <param name="byAdministrator">Whether an administrator entered it, which approves it.</param>
    /// <param name="cancellationToken">Stops the wait when the app hangs up.</param>
    /// <returns>Whether the device may sign in.</returns>
    public Task<ApprovalOutcome> QuickConnectAsync(User user, AskingDevice device, string code, DateTime codeExpiresUtc, bool byAdministrator, CancellationToken cancellationToken)
        => QuickConnectAsync(user, device, code, codeExpiresUtc, byAdministrator, null, cancellationToken);

    /// <summary>
    /// Lets in the device behind a code its owner entered on the security page, after seeing which device it is. That
    /// counts as their approval, and only an administrator's is still asked for.
    /// </summary>
    /// <param name="user">The account's own user.</param>
    /// <param name="device">The device the code was made for.</param>
    /// <param name="code">The code.</param>
    /// <param name="codeExpiresUtc">When the code ends, in UTC.</param>
    /// <param name="cancellationToken">Stops the wait when the browser hangs up.</param>
    /// <returns>Authorized once the device is in, allowed when it is approved but its code had ended, or why not.</returns>
    public async Task<ApprovalOutcome> EnterCodeAsync(User user, AskingDevice device, string code, DateTime codeExpiresUtc, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        var outcome = await QuickConnectAsync(user, device, code, codeExpiresUtc, false, user, cancellationToken).ConfigureAwait(false);
        return outcome == ApprovalOutcome.Allowed && await AuthorizeAsync(user.Id, code).ConfigureAwait(false) ? ApprovalOutcome.Authorized : outcome;
    }

    private async Task<ApprovalOutcome> QuickConnectAsync(User user, AskingDevice device, string code, DateTime codeExpiresUtc, bool byAdministrator, User? confirmedBy, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        ArgumentNullException.ThrowIfNull(device);
        var rules = RulesFor(user);
        if (rules.SignIn == ApprovalMode.None)
        {
            return ApprovalOutcome.Allowed;
        }

        await _keeper.SyncAsync(user, cancellationToken).ConfigureAwait(false);
        var verdict = _keeper.VerdictOn(user.Id, device.Id);
        if (verdict == DeviceVerdict.Approved)
        {
            return ApprovalOutcome.Allowed;
        }

        if (!byAdministrator && verdict is (DeviceVerdict.Denied or DeviceVerdict.Ignored))
        {
            return ApprovalOutcome.Refused;
        }

        if (byAdministrator || rules.QuickConnect == ApprovalMode.None || (confirmedBy is not null && rules.QuickConnect == ApprovalMode.User))
        {
            await RecordAsync(user, device, DeviceVerdict.Approved, confirmedBy, cancellationToken).ConfigureAwait(false);
            return ApprovalOutcome.Allowed;
        }

        return await AskAsync(user, device, ApprovalKind.QuickConnect, rules.QuickConnect, code, codeExpiresUtc, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Decides a request that waits.
    /// </summary>
    /// <param name="id">The request.</param>
    /// <param name="verdict">Approved, denied, or ignored.</param>
    /// <param name="by">Who decides, the account's own user or an administrator.</param>
    /// <returns><c>true</c> when it was decided, <c>false</c> when it is gone or not theirs to decide.</returns>
    public async Task<bool> DecideAsync(Guid id, DeviceVerdict verdict, User by)
    {
        ArgumentNullException.ThrowIfNull(by);
        if (verdict == DeviceVerdict.Unknown || !IsOn || _waiting.Take(id, r => MayDecide(r, by)) is not { } taken)
        {
            return false;
        }

        var outcome = ApprovalOutcome.Refused;
        try
        {
            if (_userManager.GetUserById(taken.Request.UserId) is not { } user)
            {
                return false;
            }

            await RecordAsync(user, taken.Request.Device, verdict, by, CancellationToken.None).ConfigureAwait(false);
            if (verdict == DeviceVerdict.Approved)
            {
                // A code Jellyfin did not take is passed on to it, so the app hears Jellyfin's own reason.
                outcome = taken.Request.Code is { } code && await AuthorizeAsync(user.Id, code).ConfigureAwait(false) ? ApprovalOutcome.Authorized : ApprovalOutcome.Allowed;
            }

            return true;
        }
        finally
        {
            taken.Answer(outcome);
        }
    }

    /// <summary>
    /// Lists the requests a user may decide: every one for an administrator, and for anyone else their own that need no administrator.
    /// </summary>
    /// <param name="user">The user.</param>
    /// <returns>The requests, oldest first.</returns>
    public IReadOnlyList<ApprovalRequest> RequestsFor(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        return Requests().Where(r => MayDecide(r, user)).ToList();
    }

    /// <summary>
    /// Lists every request that waits.
    /// </summary>
    /// <returns>The requests, oldest first, or none while Security is off.</returns>
    public IReadOnlyList<ApprovalRequest> Requests() => IsOn ? _waiting.List() : Array.Empty<ApprovalRequest>();

    /// <summary>
    /// Works out whether a user may decide a request.
    /// </summary>
    /// <param name="request">The request.</param>
    /// <param name="by">The user.</param>
    /// <returns><c>true</c> for an administrator, and for the account's own user unless it needs an administrator.</returns>
    public bool MayDecide(ApprovalRequest request, User by)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(by);
        if (IsAdministrator(by))
        {
            return true;
        }

        // The group is read again, since it may ask for an administrator by now.
        var rules = RulesFor(by);
        return request.UserId == by.Id && !request.NeedsAdministrator && (request.Kind == ApprovalKind.QuickConnect ? rules.QuickConnect : rules.SignIn) != ApprovalMode.Admin;
    }

    /// <summary>
    /// Forgets what was decided about a device, so it has to ask again, and signs it out.
    /// </summary>
    /// <param name="user">The account.</param>
    /// <param name="deviceId">The device.</param>
    /// <param name="from">The decision to forget, approved to remove a device or denied to unblock one.</param>
    /// <param name="cancellationToken">Stops the change.</param>
    /// <returns><c>true</c> when the account had such a device.</returns>
    public async Task<bool> ForgetAsync(User user, string deviceId, DeviceVerdict from, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        if (IsAdministrator(user) || !IsOn || _keeper.VerdictOn(user.Id, deviceId) != from)
        {
            return false;
        }

        if (!await _keeper.DecideAsync(user, new KeptDevice { Id = deviceId, Verdict = DeviceVerdict.Unknown }, cancellationToken).ConfigureAwait(false))
        {
            return false;
        }

        await SignOutAsync(user.Id, deviceId).ConfigureAwait(false);
        return true;
    }

    /// <summary>Signs the device behind a code in. A code Jellyfin does not take, such as one that ended, leaves the device approved for its next try.</summary>
    private async Task<bool> AuthorizeAsync(Guid userId, string code)
    {
        try
        {
            return await _quickConnect.AuthorizeRequest(userId, code).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is ResourceNotFoundException or InvalidOperationException or AuthenticationException or SecurityException)
        {
            _logger.LogDebug(ex, "Jellyfin did not take an approved Quick Connect code of user {UserId}", userId);
            return false;
        }
    }

    private static bool IsAdministrator(User user) => user.HasPermission(PermissionKind.IsAdministrator);

    private async Task<ApprovalOutcome> AskAsync(User user, AskingDevice device, ApprovalKind kind, ApprovalMode mode, string? code, DateTime? codeExpiresUtc, CancellationToken cancellationToken)
    {
        if (!DeviceKeeper.CanKeep(device.Id))
        {
            _logger.LogWarning("Refused a new device of user {UserId}, since Jellyfin's device list cannot hold an id with a comma", user.Id);
            return ApprovalOutcome.Refused;
        }

        var settings = _store.Read(c => new SecuritySettings { WaitSeconds = c.Security.WaitSeconds, KeepMinutes = c.Security.KeepMinutes });
        var now = _time.GetUtcNow().UtcDateTime;
        var expires = now.AddMinutes(Math.Max(1, settings.KeepMinutes));
        if (codeExpiresUtc < expires)
        {
            expires = codeExpiresUtc.Value;
        }

        var opened = _waiting.Open(new ApprovalRequest(Guid.NewGuid(), user.Id, user.Username, device, kind, mode == ApprovalMode.Admin, now, expires, code));
        if (opened is not { } waiting)
        {
            _logger.LogDebug("Refused a new device of user {UserId}, who has another one waiting", user.Id);
            return ApprovalOutcome.Refused;
        }

        if (waiting.IsNew)
        {
            // Sent on its own, so a slow channel never uses up the time the app waits.
            _ = Task.Run(() => _notifier.SendAsync(Requested(waiting.Request, mode), CancellationToken.None), CancellationToken.None);
        }

        return await _waiting.WaitAsync(waiting.Request, TimeSpan.FromSeconds(Math.Max(0, settings.WaitSeconds)), cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Builds the event for a request, for the member, or for the administrators when the member cannot approve it.</summary>
    private NectoEvent Requested(ApprovalRequest request, ApprovalMode mode)
    {
        var language = StolonTranslations.ServerLanguage(_serverConfig);
        var ownBrowser = _store.Read(c => c.Notifications?.BrowserNotifications != false) && _push?.GetSubscriptions(request.UserId).Count > 0;
        var asksAdministrators = mode == ApprovalMode.Admin || !ownBrowser;
        var administrators = asksAdministrators
            ? _userManager.GetUsers().Where(u => IsAdministrator(u) && !u.HasPermission(PermissionKind.IsDisabled)).Select(u => u.Id).ToList()
            : new List<Guid>();
        var device = StolonTranslations.Format(TranslationKeys.ActivitySessionsUserApps, language, request.Device.App, request.Device.Name);
        return new NectoEvent(
            SecurityEvents.Requested,
            StolonTranslations.Get(TranslationKeys.SecurityEventRequested, language),
            StolonTranslations.Format(TranslationKeys.SecurityNotifyRequested, language, request.UserName, device))
        {
            UserId = mode == ApprovalMode.User ? request.UserId : null,
            OtherUserIds = administrators,
            Audience = asksAdministrators ? NectoEventAudience.All : NectoEventAudience.Users,
            Url = PageUrl,
            Tag = "security-" + request.Id.ToString("N"),
            Subject = "security-" + request.Id.ToString("N"),
            Level = NectoEventLevel.Warning,
            Required = true,
            Urgent = true,
            Hold = false
        };
    }

    /// <summary>Keeps a decision, signs a refused device out, and writes who decided to the activity log.</summary>
    private async Task RecordAsync(User user, AskingDevice device, DeviceVerdict verdict, User? by, CancellationToken cancellationToken)
    {
        var now = _time.GetUtcNow().UtcDateTime;
        var kept = new KeptDevice
        {
            Id = device.Id,
            Name = device.Name,
            App = device.App,
            Verdict = verdict,
            DecidedUtc = now,
            UntilUtc = verdict == DeviceVerdict.Ignored ? now.AddHours(Math.Max(1, _store.Read(c => c.Security.IgnoreHours))) : null
        };
        if (!await _keeper.DecideAsync(user, kept, cancellationToken).ConfigureAwait(false))
        {
            return;
        }

        if (verdict != DeviceVerdict.Approved)
        {
            await SignOutAsync(user.Id, device.Id).ConfigureAwait(false);
        }

        if (by is null || verdict == DeviceVerdict.Ignored)
        {
            return;
        }

        var language = StolonTranslations.ServerLanguage(_serverConfig);
        var (nameKey, overviewKey, type) = verdict == DeviceVerdict.Approved
            ? (TranslationKeys.SecurityActivityApproved, TranslationKeys.SecurityActivityApprovedOverview, "Necto.Security.DeviceApproved")
            : (TranslationKeys.SecurityEventDenied, TranslationKeys.SecurityActivityDeniedOverview, "Necto.Security.DeviceDenied");
        var where = StolonTranslations.Format(TranslationKeys.ActivitySessionsUserApps, language, device.App, device.Name);
        var overview = ActivityText.Sentence(StolonTranslations.Format(overviewKey, language, by.Username, where, user.Username));
        _activity.Log(StolonTranslations.Get(nameKey, language), type, overview, userId: user.Id);
        if (verdict == DeviceVerdict.Denied)
        {
            await _notifier.SendAsync(
                new NectoEvent(SecurityEvents.Denied, StolonTranslations.Get(TranslationKeys.SecurityEventDenied, language), overview ?? string.Empty)
                {
                    Audience = NectoEventAudience.Channels,
                    ExceptUserIds = new[] { by.Id },
                    Url = PageUrl,
                    Level = NectoEventLevel.Warning
                },
                CancellationToken.None).ConfigureAwait(false);
        }
    }

    /// <summary>Signs a device out of an account. Jellyfin does so itself only for apps that keep one id, which a browser does not.</summary>
    private async Task SignOutAsync(Guid userId, string deviceId)
    {
        // Jellyfin looks an id up by its exact case, but lets a device in whatever its case.
        foreach (var signIn in _devices.GetDevices(new DeviceQuery { UserId = userId }).Items.Where(d => string.Equals(d.DeviceId, deviceId, StringComparison.OrdinalIgnoreCase)).ToList())
        {
            try
            {
                await _sessions.Logout(signIn).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Could not sign a refused device of user {UserId} out", userId);
            }
        }
    }
}
