using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data.Events.Users;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Brings a user's device list in line after a change to the user, so one who stops being an administrator is covered
/// or freed at once.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IEventConsumer<UserUpdatedEventArgs>))]
public sealed class UserUpdatedConsumer : IEventConsumer<UserUpdatedEventArgs>
{
    private readonly DeviceKeeper _keeper;
    private readonly IUserManager _userManager;
    private readonly ILogger<UserUpdatedConsumer> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="UserUpdatedConsumer"/> class.
    /// </summary>
    /// <param name="keeper">Keeps the device lists.</param>
    /// <param name="userManager">Reads the user as they are now.</param>
    /// <param name="logger">Writes the server log.</param>
    public UserUpdatedConsumer(DeviceKeeper keeper, IUserManager userManager, ILogger<UserUpdatedConsumer> logger)
    {
        _keeper = keeper ?? throw new ArgumentNullException(nameof(keeper));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <summary>Gets the last run, which a test waits for.</summary>
    internal Task Last { get; private set; } = Task.CompletedTask;

    /// <inheritdoc />
    public Task OnEvent(UserUpdatedEventArgs eventArgs)
    {
        ArgumentNullException.ThrowIfNull(eventArgs);
        var user = eventArgs.Argument;

        // Jellyfin signs unlisted devices out right after this, so which ones the user had is read first.
        _keeper.NoteRole(user);

        // Necto's own policy writes raise this too, while they hold back every other write, so the run is on its own.
        Last = Task.Run(() => SyncAsync(user.Id));
        return Task.CompletedTask;
    }

    private async Task SyncAsync(Guid userId)
    {
        try
        {
            if (_userManager.GetUserById(userId) is { } user)
            {
                await _keeper.SyncAsync(user, CancellationToken.None).ConfigureAwait(false);
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Could not bring the device list of user {UserId} in line", userId);
        }
    }
}
