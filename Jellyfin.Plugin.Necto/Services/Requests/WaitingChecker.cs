using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// Checks the requests waiting for their server every few minutes while there are any, so one made while Radarr,
/// Sonarr or Lidarr didn't answer goes on soon after the server answers again, without waiting for the hourly sync.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class WaitingChecker : IHostedService, IDisposable
{
    // How often the waiting requests are checked.
    private static readonly TimeSpan _tick = TimeSpan.FromMinutes(2);

    private readonly CancellationTokenSource _stopping = new();
    private readonly RequestService _requests;
    private readonly ILogger<WaitingChecker> _logger;
    private Task? _checking;

    /// <summary>
    /// Initializes a new instance of the <see cref="WaitingChecker"/> class.
    /// </summary>
    /// <param name="requests">The request service.</param>
    /// <param name="logger">The logger.</param>
    public WaitingChecker(RequestService requests, ILogger<WaitingChecker> logger)
    {
        _requests = requests;
        _logger = logger;
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _checking = CheckLoopAsync(_stopping.Token);
        return Task.CompletedTask;
    }

    /// <summary>
    /// Stops the checks. The check under way ends after the request it is on, and stopping waits for it only as long as
    /// the host allows.
    /// </summary>
    /// <param name="cancellationToken">Ends the wait when the host stops waiting.</param>
    /// <returns>A task that completes once the checks stopped, or the host stopped waiting.</returns>
    public async Task StopAsync(CancellationToken cancellationToken)
    {
        await _stopping.CancelAsync().ConfigureAwait(false);
        if (_checking is not { } checking)
        {
            return;
        }

        try
        {
            await checking.WaitAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The host stopped waiting: the check under way is left to end on its own.
        }
    }

    /// <inheritdoc />
    public void Dispose() => _stopping.Dispose();

    private async Task CheckLoopAsync(CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(_tick);
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken).ConfigureAwait(false))
            {
                if (!RequestService.Enabled || !_requests.AnyWaiting)
                {
                    continue;
                }

                try
                {
                    await _requests.CheckWaitingAsync(cancellationToken).ConfigureAwait(false);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    _logger.LogWarning(ex, "Checking the requests waiting for their server failed");
                }
            }
        }
        catch (OperationCanceledException)
        {
        }
    }
}
