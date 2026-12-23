using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// Checks the requests waiting for their server every few minutes while there are any, so one made while Radarr,
/// Sonarr or Lidarr didn't answer goes on soon after the server answers again, without waiting for the hourly sync.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class WaitingChecker : StolonWorker
{
    // How often the waiting requests are checked.
    private static readonly TimeSpan _tick = TimeSpan.FromMinutes(2);

    private readonly RequestService _requests;

    /// <summary>
    /// Initializes a new instance of the <see cref="WaitingChecker"/> class.
    /// </summary>
    /// <param name="requests">The request service.</param>
    /// <param name="logger">The logger.</param>
    public WaitingChecker(RequestService requests, ILogger<WaitingChecker> logger)
        : base(logger)
    {
        _requests = requests;
    }

    /// <inheritdoc />
    protected override TimeSpan? Interval => _tick;

    /// <inheritdoc />
    protected override Task RunOnceAsync(CancellationToken cancellationToken)
        => RequestService.Enabled && _requests.AnyWaiting ? _requests.CheckWaitingAsync(cancellationToken) : Task.CompletedTask;
}
