using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Data.Queries;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Policies;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Users;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Keeps the devices each account may sign in from, on Jellyfin's own list for that account, and puts the list back
/// as it was once Security stops covering the account. An administrator's account is never written to.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class DeviceKeeper
{
    /// <summary>The file the decisions are kept in, in the plugin configurations folder.</summary>
    public const string FileName = "Jellyfin.Plugin.Necto.Security.json";

    private readonly JsonFileStore<SecurityState> _file;
    private readonly IConfigurationStore _store;
    private readonly IUserManager _userManager;
    private readonly IDeviceManager _devices;
    private readonly ILogger<DeviceKeeper> _logger;
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="DeviceKeeper"/> class.
    /// </summary>
    /// <param name="paths">Gives the folder the decisions are kept in.</param>
    /// <param name="store">Reads the settings and the groups.</param>
    /// <param name="userManager">Reads and writes the accounts' policies.</param>
    /// <param name="devices">Lists the devices an account is signed in on.</param>
    /// <param name="logger">Writes the server log.</param>
    public DeviceKeeper(IApplicationPaths paths, IConfigurationStore store, IUserManager userManager, IDeviceManager devices, ILogger<DeviceKeeper> logger)
        : this(Path.Join((paths ?? throw new ArgumentNullException(nameof(paths))).PluginConfigurationsPath, FileName), store, userManager, devices, logger, null)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="DeviceKeeper"/> class with its file at a path.
    /// </summary>
    /// <param name="path">The file.</param>
    /// <param name="store">Reads the settings and the groups.</param>
    /// <param name="userManager">Reads and writes the accounts' policies.</param>
    /// <param name="devices">Lists the devices an account is signed in on.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="time">The clock, or <c>null</c> for the system's.</param>
    internal DeviceKeeper(string path, IConfigurationStore store, IUserManager userManager, IDeviceManager devices, ILogger<DeviceKeeper> logger, TimeProvider? time)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
        _devices = devices ?? throw new ArgumentNullException(nameof(devices));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
        _file = new JsonFileStore<SecurityState>(path, logger);
        _time = time ?? TimeProvider.System;
    }

    /// <summary>
    /// Works out who approves a new device for a user.
    /// </summary>
    /// <param name="config">The configuration that holds the settings and the groups.</param>
    /// <param name="user">The user.</param>
    /// <returns>Who approves it, which is nobody for an administrator or while Security is off.</returns>
    public static ApprovalMode ModeFor(PluginConfiguration config, User user)
    {
        ArgumentNullException.ThrowIfNull(config);
        ArgumentNullException.ThrowIfNull(user);
        return config.Security?.Enabled == true
            ? PermissionService.Resolve(config, user.Id, user.HasPermission(PermissionKind.IsAdministrator)).Security.SignIn
            : ApprovalMode.None;
    }

    /// <summary>
    /// Reads what was decided about a device for an account. An ignored device is unknown again once its time ends.
    /// </summary>
    /// <param name="userId">The account.</param>
    /// <param name="deviceId">The device.</param>
    /// <returns>What was decided.</returns>
    public DeviceVerdict VerdictOn(Guid userId, string? deviceId)
    {
        var kept = _file.Load().Accounts.GetValueOrDefault(userId)?.Devices.FirstOrDefault(d => Same(d.Id, deviceId));
        return kept is null || (kept.Verdict == DeviceVerdict.Ignored && kept.UntilUtc <= _time.GetUtcNow().UtcDateTime)
            ? DeviceVerdict.Unknown
            : kept.Verdict;
    }

    /// <summary>
    /// Brings every account in line with the settings. An account Security covers is limited to the devices it is
    /// signed in on, and any other gets back the list it had before.
    /// </summary>
    /// <param name="cancellationToken">Stops the run between accounts.</param>
    /// <returns>How many accounts were written to.</returns>
    public async Task<int> SyncAsync(CancellationToken cancellationToken)
    {
        var changed = 0;
        foreach (var user in _userManager.GetUsers().ToList())
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                if (await SyncAsync(user, cancellationToken).ConfigureAwait(false))
                {
                    changed++;
                }
            }
            // One account that cannot be written must not leave the rest limited.
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogError(ex, "Could not bring the device list of user {UserId} in line", user.Id);
            }
        }

        return changed;
    }

    /// <summary>
    /// Brings one account in line with the settings.
    /// </summary>
    /// <param name="user">The account.</param>
    /// <param name="cancellationToken">Stops the wait for another write.</param>
    /// <returns><c>true</c> when the account was written to.</returns>
    public async Task<bool> SyncAsync(User user, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);

        if (user.HasPermission(PermissionKind.IsAdministrator))
        {
            NoteRole(user);
            return false;
        }

        var account = _file.Load().Accounts.GetValueOrDefault(user.Id);
        if (!Covers(user))
        {
            // The approval an invite gives is for a first device that needs one. Left behind, it would let in a stranger's later.
            if (account?.TrustsNext == true)
            {
                TakeTrust(user.Id);
            }

            if (account?.Limited != true)
            {
                return false;
            }
        }

        NoteRole(user);
        var restored = false;
        return await PolicyWrites.ChangeAsync(
            _userManager,
            user.Id,
            policy =>
            {
                if (policy.IsAdministrator)
                {
                    return false;
                }

                // Read again here, so two runs at once never keep Necto's own list as the one to put back.
                var limited = _file.Load().Accounts.GetValueOrDefault(user.Id)?.Limited == true;
                if (!Covers(user))
                {
                    restored = limited;
                    return limited && Restore(policy, user.Id);
                }

                if (!limited)
                {
                    // Saved before the policy changes, so a crash between the two can still be undone.
                    _file.Update(state => Begin(Account(state, user.Id), user.Id, policy));
                }

                return SetList(policy, user.Id) || !limited;
            },
            () =>
            {
                if (restored)
                {
                    End(user.Id);
                }
            },
            cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Remembers that an account became an administrator's, and once it is a member's again, trusts the devices it
    /// signed in on meanwhile. It writes only Necto's own file.
    /// </summary>
    /// <param name="user">The account as it is now.</param>
    public void NoteRole(User user)
    {
        ArgumentNullException.ThrowIfNull(user);
        var administrator = user.HasPermission(PermissionKind.IsAdministrator);
        if (_file.Load().Accounts.GetValueOrDefault(user.Id) is not { Limited: true } kept || kept.WasAdministrator == administrator)
        {
            return;
        }

        _file.Update(state =>
        {
            var account = Account(state, user.Id);
            if (!administrator && account.WasAdministrator)
            {
                Trust(account, SignedIn(user.Id));
            }

            account.WasAdministrator = administrator;
        });
    }

    /// <summary>
    /// Records what was decided about a device, and lets an approved one in or takes any other off the account's list.
    /// </summary>
    /// <param name="user">The account.</param>
    /// <param name="device">The device, with the decision.</param>
    /// <param name="cancellationToken">Stops the wait for another write.</param>
    /// <returns><c>true</c> when it was recorded, <c>false</c> for an administrator's account, which is left alone.</returns>
    public async Task<bool> DecideAsync(User user, KeptDevice device, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        ArgumentNullException.ThrowIfNull(device);
        if (user.HasPermission(PermissionKind.IsAdministrator) || !CanKeep(device.Id))
        {
            return false;
        }

        var limited = false;
        _file.Update(state =>
        {
            var account = Account(state, user.Id);
            account.Devices.RemoveAll(d => Same(d.Id, device.Id));
            if (device.Verdict != DeviceVerdict.Unknown)
            {
                account.Devices.Add(device);
            }

            // The first device is in, so the approval an invite gave is used up.
            account.TrustsNext &= device.Verdict != DeviceVerdict.Approved;
            limited = account.Limited;
        });

        if (limited)
        {
            await WriteListAsync(user, cancellationToken).ConfigureAwait(false);
        }

        return true;
    }

    /// <summary>
    /// Lists the devices something was decided about, for every account or one. An ignored device whose time ended is left out.
    /// </summary>
    /// <param name="userId">The account, or <c>null</c> for all of them.</param>
    /// <returns>Each device with its account.</returns>
    public IReadOnlyList<(Guid UserId, KeptDevice Device)> Devices(Guid? userId = null)
    {
        var now = _time.GetUtcNow().UtcDateTime;
        return _file.Load().Accounts
            .Where(a => userId is null || a.Key == userId)
            .SelectMany(a => a.Value.Devices.Where(d => d.Verdict != DeviceVerdict.Ignored || d.UntilUtc > now).Select(d => (a.Key, d)))
            .ToList();
    }

    /// <summary>
    /// Has the next device an account signs in with approved, such as the first device of an account an invite made.
    /// </summary>
    /// <param name="userId">The account.</param>
    public void TrustNext(Guid userId) => _file.Update(state => Account(state, userId).TrustsNext = true);

    /// <summary>
    /// Uses up the approval <see cref="TrustNext"/> gave.
    /// </summary>
    /// <param name="userId">The account.</param>
    /// <returns><c>true</c> once, for the first device after it was given.</returns>
    public bool TakeTrust(Guid userId) => _file.UpdateIf(state =>
    {
        if (state.Accounts.GetValueOrDefault(userId) is not { TrustsNext: true } account)
        {
            return false;
        }

        account.TrustsNext = false;
        return true;
    });

    /// <summary>
    /// Drops everything kept about a deleted user.
    /// </summary>
    /// <param name="userId">The user.</param>
    /// <returns><c>true</c> when something was kept.</returns>
    public bool Forget(Guid userId) => _file.UpdateIf(state => state.Accounts.Remove(userId));

    /// <summary>
    /// Tells whether Jellyfin's device list can hold a device. The list is stored split by commas, so an id with one
    /// would read back as two others.
    /// </summary>
    /// <param name="deviceId">The device.</param>
    /// <returns><c>true</c> when it can.</returns>
    public static bool CanKeep(string? deviceId) => !string.IsNullOrWhiteSpace(deviceId) && !deviceId.Contains(',', StringComparison.Ordinal);

    private static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    private static KeptAccount Account(SecurityState state, Guid userId)
    {
        if (!state.Accounts.TryGetValue(userId, out var account))
        {
            account = new KeptAccount();
            state.Accounts[userId] = account;
        }

        return account;
    }

    private bool Covers(User user) => _store.Read(c => ModeFor(c, user)) != ApprovalMode.None;

    /// <summary>Lists the devices an account is signed in on.</summary>
    private IEnumerable<KeptDevice> SignedIn(Guid userId) => _devices.GetDevices(new DeviceQuery { UserId = userId }).Items
        .Where(d => CanKeep(d.DeviceId))
        .Select(d => new KeptDevice { Id = d.DeviceId, Name = d.DeviceName ?? string.Empty, App = d.AppName ?? string.Empty });

    /// <summary>Approves devices nothing was decided about yet.</summary>
    private void Trust(KeptAccount account, IEnumerable<KeptDevice> devices)
    {
        foreach (var device in devices.Where(d => !account.Devices.Exists(kept => Same(kept.Id, d.Id))).DistinctBy(d => d.Id, StringComparer.OrdinalIgnoreCase).ToList())
        {
            device.Verdict = DeviceVerdict.Approved;
            device.DecidedUtc = _time.GetUtcNow().UtcDateTime;
            account.Devices.Add(device);
        }
    }

    /// <summary>Keeps the list an account has, and trusts the devices it may already use.</summary>
    private void Begin(KeptAccount account, Guid userId, UserPolicy policy)
    {
        account.Limited = true;
        account.WasAdministrator = false;
        account.HadAllDevices = policy.EnableAllDevices;
        account.HadDevices = (policy.EnabledDevices ?? Array.Empty<string>()).ToList();

        // A device already signed in is trusted, or turning Security on would sign people out. An account limited by
        // hand keeps to that limit.
        Trust(account, SignedIn(userId).Where(d => account.HadAllDevices || account.HadDevices.Exists(id => Same(id, d.Id))));
        if (!account.HadAllDevices)
        {
            Trust(account, account.HadDevices.Where(CanKeep).Select(id => new KeptDevice { Id = id }));
        }
    }

    /// <summary>Writes the approved devices onto the account when its list differs.</summary>
    private Task<bool> WriteListAsync(User user, CancellationToken cancellationToken)
        => PolicyWrites.ChangeAsync(_userManager, user.Id, policy => !policy.IsAdministrator && _file.Load().Accounts.GetValueOrDefault(user.Id)?.Limited == true && SetList(policy, user.Id), cancellationToken);

    /// <summary>Limits a policy to the approved devices, and tells whether that changed it.</summary>
    private bool SetList(UserPolicy policy, Guid userId)
    {
        var allowed = _file.Load().Accounts.GetValueOrDefault(userId)?.Devices.Where(d => d.Verdict == DeviceVerdict.Approved).Select(d => d.Id).ToArray() ?? Array.Empty<string>();
        if (!policy.EnableAllDevices && new HashSet<string>(policy.EnabledDevices ?? Array.Empty<string>(), StringComparer.OrdinalIgnoreCase).SetEquals(allowed))
        {
            return false;
        }

        policy.EnableAllDevices = false;
        policy.EnabledDevices = allowed;
        return true;
    }

    /// <summary>Puts back the list the account had before Security covered it.</summary>
    private bool Restore(UserPolicy policy, Guid userId)
    {
        var account = _file.Load().Accounts[userId];
        policy.EnableAllDevices = account.HadAllDevices;
        policy.EnabledDevices = account.HadDevices.ToArray();
        return true;
    }

    /// <summary>
    /// Stops keeping an account's list, after it was put back, so a failed write is tried again. Which devices were
    /// approved is kept only while Security covers the account, so covering it again starts from those signed in then.
    /// </summary>
    private void End(Guid userId)
    {
        _file.Update(state =>
        {
            var account = Account(state, userId);
            account.Limited = false;
            account.TrustsNext = false;
            account.WasAdministrator = false;
            account.Devices.RemoveAll(d => d.Verdict == DeviceVerdict.Approved);
        });
        _logger.LogDebug("Gave user {UserId} back the device list they had before Security", userId);
    }
}
