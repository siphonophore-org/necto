using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Jellyfin.Plugin.Necto.Services.WireGuard;

/// <summary>
/// Starts the WireGuard tunnels with the server and stops them with it.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class TunnelHost : IHostedService
{
    private readonly TunnelSupervisor _supervisor;

    /// <summary>
    /// Initializes a new instance of the <see cref="TunnelHost"/> class.
    /// </summary>
    /// <param name="supervisor">Runs the tunnels.</param>
    public TunnelHost(TunnelSupervisor supervisor)
    {
        _supervisor = supervisor ?? throw new ArgumentNullException(nameof(supervisor));
    }

    /// <inheritdoc />
    public Task StartAsync(CancellationToken cancellationToken)
    {
        _supervisor.Start();
        return Task.CompletedTask;
    }

    /// <summary>
    /// Stops the tunnels. The host's token is not passed on, since it is often already canceled when an earlier
    /// service used up the host's time to stop, and the sidecars must stop all the same.
    /// </summary>
    /// <param name="cancellationToken">The host's time to stop, which the tunnels stop regardless of.</param>
    /// <returns>A task that completes once every sidecar stopped.</returns>
    public Task StopAsync(CancellationToken cancellationToken) => _supervisor.StopAsync();
}
