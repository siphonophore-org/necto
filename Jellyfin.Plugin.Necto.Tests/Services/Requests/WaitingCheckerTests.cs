using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Requests;

/// <summary>
/// The waiting checker starts with the server and stops when the host asks, never holding up shutdown.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class WaitingCheckerTests : IDisposable
{
    private readonly RequestHarness _harness = new();

    public void Dispose() => _harness.Dispose();

    /// <summary>
    /// Stopping ends the checks, and a host that has stopped waiting gets its answer at once.
    /// True: the server shuts down on time whatever the checker is doing.
    /// False: shutdown would wait on a check still talking to a server.
    /// </summary>
    /// <param name="hostGaveUp">Whether the host's stop token is already cancelled.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StopAsync_Started_EndsPromptly(bool hostGaveUp)
    {
        using var checker = new WaitingChecker(_harness.Requests, NullLogger<WaitingChecker>.Instance);
        using var stop = new CancellationTokenSource();
        if (hostGaveUp)
        {
            await stop.CancelAsync();
        }

        await checker.StartAsync(CancellationToken.None);
        var stopping = checker.StopAsync(stop.Token);

        Assert.Same(stopping, await Task.WhenAny(stopping, Task.Delay(TimeSpan.FromSeconds(30))));
        await stopping;
    }

    /// <summary>
    /// Stopping a checker that never started does nothing.
    /// True: a host that fails to start other services can still stop this one.
    /// False: stopping would throw.
    /// </summary>
    [Fact]
    public async Task StopAsync_NeverStarted_DoesNothing()
    {
        using var checker = new WaitingChecker(_harness.Requests, NullLogger<WaitingChecker>.Instance);

        await checker.StopAsync(CancellationToken.None);
    }
}
