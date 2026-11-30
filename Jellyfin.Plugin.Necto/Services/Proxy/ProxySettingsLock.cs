using System;
using System.Threading;
using System.Threading.Tasks;

namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// Lets one change to the proxy's stored settings run at a time, so a save that reads, checks, and writes them never
/// drops a change another request made in between.
/// </summary>
public sealed class ProxySettingsLock : IDisposable
{
    private readonly SemaphoreSlim _gate = new(1, 1);

    /// <summary>
    /// Waits for the settings to be free and holds them until the returned handle is disposed.
    /// </summary>
    /// <param name="cancellationToken">Stops the wait.</param>
    /// <returns>The handle that frees the settings.</returns>
    public async Task<IDisposable> EnterAsync(CancellationToken cancellationToken = default)
    {
        await _gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        return new Holder(_gate);
    }

    /// <inheritdoc />
    public void Dispose() => _gate.Dispose();

    // Frees the settings once, however many times it is disposed.
    private sealed class Holder : IDisposable
    {
        private SemaphoreSlim? _gate;

        public Holder(SemaphoreSlim gate) => _gate = gate;

        public void Dispose() => Interlocked.Exchange(ref _gate, null)?.Release();
    }
}
