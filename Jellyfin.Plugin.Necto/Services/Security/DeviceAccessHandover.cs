using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Policies;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Gives members every device back when their group's stored settings hold a device list, which no group writes.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class DeviceAccessHandover
{
    private readonly IConfigurationStore _store;
    private readonly IUserManager _userManager;
    private readonly ILogger<DeviceAccessHandover> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="DeviceAccessHandover"/> class.
    /// </summary>
    /// <param name="store">Reads and changes the groups.</param>
    /// <param name="userManager">Reads and writes the members' policies.</param>
    /// <param name="logger">Writes the server log.</param>
    public DeviceAccessHandover(IConfigurationStore store, IUserManager userManager, ILogger<DeviceAccessHandover> logger)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>
    /// Gives the members their devices back, once.
    /// </summary>
    /// <param name="cancellationToken">Stops the run between members.</param>
    /// <returns>How many members were given every device.</returns>
    public async Task<int> RunAsync(CancellationToken cancellationToken)
    {
        var groups = _store.Read(c => All(c).Where(g => g.Template?.Access?.WroteDevices == true).Select(g => (g.Id, g.Template.Enabled)).ToList());
        if (groups.Count == 0)
        {
            return 0;
        }

        var given = 0;
        var failed = false;
        foreach (var user in _userManager.GetUsers().Where(u => !u.HasPermission(PermissionKind.IsAdministrator)).ToList())
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!groups.Contains((_store.Read(c => GroupMembership.GroupOf(c, user.Id).Id), true)))
            {
                continue;
            }

            try
            {
                var changed = await PolicyWrites.ChangeAsync(
                    _userManager,
                    user.Id,
                    policy =>
                    {
                        if (policy.IsAdministrator || policy.EnableAllDevices)
                        {
                            return false;
                        }

                        policy.EnableAllDevices = true;
                        policy.EnabledDevices = Array.Empty<string>();
                        return true;
                    },
                    cancellationToken).ConfigureAwait(false);
                given += changed ? 1 : 0;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                failed = true;
                _logger.LogWarning(ex, "Could not give user {UserId} every device back, which is tried again at the next start", user.Id);
            }
        }

        if (!failed)
        {
            _store.Mutate(c =>
            {
                foreach (var group in All(c).Where(g => g.Template?.Access is not null))
                {
                    group.Template.Access.WroteDevices = false;
                }

                return true;
            });
        }

        _logger.LogInformation("Gave {Count} members of groups with a device list every device back", given);
        return given;
    }

    private static IEnumerable<Group> All(PluginConfiguration config)
        => (config.Groups ?? new List<Group>()).Append(config.Everyone).Where(g => g is not null);
}
