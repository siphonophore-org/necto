using System;
using System.Threading.Tasks;
using Jellyfin.Data.Events.Users;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Security;
using MediaBrowser.Controller.Events;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Groups;

/// <summary>
/// Drops a deleted user from every group and the password rule records, and removes the invites they made and their device
/// decisions, at once.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IEventConsumer<UserDeletedEventArgs>))]
public sealed class UserDeletedConsumer : IEventConsumer<UserDeletedEventArgs>
{
    private readonly IConfigurationStore _store;
    private readonly DeviceKeeper _devices;
    private readonly ILogger<UserDeletedConsumer> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="UserDeletedConsumer"/> class.
    /// </summary>
    /// <param name="store">Changes the groups and the invites.</param>
    /// <param name="devices">Keeps the user's device decisions.</param>
    /// <param name="logger">Writes the server log.</param>
    public UserDeletedConsumer(IConfigurationStore store, DeviceKeeper devices, ILogger<UserDeletedConsumer> logger)
    {
        ArgumentNullException.ThrowIfNull(store);
        ArgumentNullException.ThrowIfNull(devices);
        ArgumentNullException.ThrowIfNull(logger);
        _store = store;
        _devices = devices;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task OnEvent(UserDeletedEventArgs eventArgs)
    {
        ArgumentNullException.ThrowIfNull(eventArgs);
        var userId = eventArgs.Argument.Id;
        try
        {
            _store.Mutate(c => GroupMembership.Forget(c, userId) > 0);
            _devices.Forget(userId);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Could not drop deleted user {UserId} from the groups and the device lists", userId);
        }

        return Task.CompletedTask;
    }
}
