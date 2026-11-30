using System;
using System.Net;
using System.Threading.Tasks;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Tests.Fakes.CustomPages;

/// <summary>
/// Builds the guard a page route checks its target with, over a resolver that never reaches the network.
/// </summary>
public static class TestGuard
{
    /// <summary>
    /// Gets a guard that resolves every name to a documentation address, which the guard allows.
    /// </summary>
    public static SsrfGuard Offline { get; } = Resolving(IPAddress.Parse("192.0.2.10"));

    /// <summary>
    /// Builds a guard that resolves every name to the given address, with loopback and private addresses allowed.
    /// </summary>
    /// <param name="address">The address every name resolves to.</param>
    /// <returns>The guard.</returns>
    public static SsrfGuard Resolving(IPAddress address)
        => new(true, (_, _) => Task.FromResult(new[] { address ?? throw new ArgumentNullException(nameof(address)) }));
}
