using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// One change to the proxy's settings runs at a time.
/// </summary>
public class ProxySettingsLockTests
{
    /// <summary>
    /// A second change waits until the first lets go.
    /// True: a block on the Visitors tab waits for a route save, so neither drops the other.
    /// False: two saves would read the same settings and the later write would drop the earlier change.
    /// </summary>
    [Fact]
    public async Task EnterAsync_WaitsForTheHolder()
    {
        using var gate = new ProxySettingsLock();
        var first = await gate.EnterAsync();

        var second = gate.EnterAsync();
        Assert.False(second.IsCompleted);

        first.Dispose();
        first.Dispose();
        using var held = await second;
        Assert.False(gate.EnterAsync().IsCompleted);
    }
}
