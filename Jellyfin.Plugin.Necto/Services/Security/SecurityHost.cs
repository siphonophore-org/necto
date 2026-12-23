using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using MediaBrowser.Model.Plugins;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Keeps every account's device list in line with the settings and the groups: at start, after each save, and after a
/// change to the groups.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class SecurityHost : IHostedService, IDisposable
{
    private readonly DeviceKeeper _keeper;
    private readonly DeviceAccessHandover _handover;
    private readonly WaitingRequests _waiting;
    private readonly GroupStore _groups;
    private readonly IConfigurationStore _store;
    private readonly ILogger<SecurityHost> _logger;
    private readonly SemaphoreSlim _running = new(1, 1);
    private readonly CancellationTokenSource _stopping = new();
    private int _asked;

    /// <summary>
    /// Initializes a new instance of the <see cref="SecurityHost"/> class.
    /// </summary>
    /// <param name="keeper">Keeps the device lists.</param>
    /// <param name="handover">Gives members of groups with a device list every device back.</param>
    /// <param name="waiting">Holds the requests that wait.</param>
    /// <param name="groups">Says when the groups change.</param>
    /// <param name="store">Reads whether Security is on.</param>
    /// <param name="logger">Writes the server log.</param>
    public SecurityHost(DeviceKeeper keeper, DeviceAccessHandover handover, WaitingRequests waiting, GroupStore groups, IConfigurationStore store, ILogger<SecurityHost> logger)
    {
        _keeper = keeper ?? throw new ArgumentNullException(nameof(keeper));
        _handover = handover ?? throw new ArgumentNullException(nameof(handover));
        _waiting = waiting ?? throw new ArgumentNullException(nameof(waiting));
        _groups = groups ?? throw new ArgumentNullException(nameof(groups));
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <inheritdoc />
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        // First, so an account Security then covers has every device to go back to.
        try
        {
            await _handover.RunAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _logger.LogError(ex, "Could not give members of groups with a device list every device back");
        }

        _groups.Changed += OnGroupsChanged;
        if (Plugin.Instance is { } loaded)
        {
            loaded.ConfigurationChanged += OnConfigurationChanged;
        }

        await SyncAsync().ConfigureAwait(false);
    }

    /// <inheritdoc />
    public Task StopAsync(CancellationToken cancellationToken)
    {
        _groups.Changed -= OnGroupsChanged;
        if (Plugin.Instance is { } loaded)
        {
            loaded.ConfigurationChanged -= OnConfigurationChanged;
        }

        return _stopping.CancelAsync();
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _stopping.Dispose();
        _running.Dispose();
    }

    private void OnGroupsChanged(object? sender, EventArgs e) => Queue();

    private void OnConfigurationChanged(object? sender, BasePluginConfiguration e) => Queue();

    // A save holds the settings' lock while it says so, so the run starts off its thread.
    private void Queue() => _ = Task.Run(SyncAsync);

    /// <summary>Runs one pass. A change while one runs asks for one more, and any others share it.</summary>
    private async Task SyncAsync()
    {
        if (Interlocked.Exchange(ref _asked, 1) == 1)
        {
            return;
        }

        try
        {
            await _running.WaitAsync(_stopping.Token).ConfigureAwait(false);
            try
            {
                Interlocked.Exchange(ref _asked, 0);
                if (!_store.Read(c => ToolSwitches.IsOn(c, ToolSwitches.Security)))
                {
                    _waiting.Clear();
                }

                var changed = await _keeper.SyncAsync(_stopping.Token).ConfigureAwait(false);
                if (changed > 0)
                {
                    _logger.LogInformation("Brought the device lists of {Count} users in line with Security", changed);
                }
            }
            finally
            {
                _running.Release();
            }
        }
        catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException)
        {
            _logger.LogDebug("Stopped keeping device lists");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Could not keep the device lists");
        }
    }
}
