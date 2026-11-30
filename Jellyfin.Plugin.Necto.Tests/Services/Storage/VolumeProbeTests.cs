using System;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Storage;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Storage;

/// <summary>
/// Covers the time limit on disk calls, and that a stuck call is never started twice.
/// </summary>
public class VolumeProbeTests
{
    /// <summary>
    /// A call that returns in time gives its value.
    /// True: a healthy disk is read as it is.
    /// False: every disk would read as unresponsive.
    /// </summary>
    [Fact]
    public async Task AFastCallReturnsItsValue()
    {
        var probe = new VolumeProbe();

        var result = await probe.RunAsync("a", () => 42, TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.True(result.Completed);
        Assert.Equal(42, result.Value);
    }

    /// <summary>
    /// A call that runs out of time is not started again under its key until it returns, and then is.
    /// True: a dead share holds one thread at most, and is read again once it answers.
    /// False: every check would start another call that never returns, or a share that came back would stay unread.
    /// </summary>
    [Fact]
    public async Task AStuckCallTimesOutAndIsNotStartedAgain()
    {
        var probe = new VolumeProbe();
        using var release = new ManualResetEventSlim(false);
        var starts = 0;
        bool Work()
        {
            Interlocked.Increment(ref starts);
            release.Wait();
            return true;
        }

        var first = await probe.RunAsync("share", Work, TimeSpan.FromMilliseconds(50), CancellationToken.None);
        var second = await probe.RunAsync("share", Work, TimeSpan.FromMilliseconds(50), CancellationToken.None);

        Assert.False(first.Completed);
        Assert.False(second.Completed);
        Assert.Equal(1, starts);

        release.Set();
        var third = await probe.RunAsync("share", Work, TimeSpan.FromSeconds(5), CancellationToken.None);
        for (var i = 0; i < 500 && !third.Completed; i++)
        {
            await Task.Delay(10);
            third = await probe.RunAsync("share", Work, TimeSpan.FromSeconds(5), CancellationToken.None);
        }

        Assert.True(third.Completed);
        Assert.Equal(2, starts);
    }

    /// <summary>
    /// A call whose caller stopped waiting is not started again while it still runs.
    /// True: a format the page gave up on is never run twice on one disk.
    /// False: a second format could start on a disk the first is still erasing.
    /// </summary>
    [Fact]
    public async Task ACallItsCallerStoppedWaitingForIsNotStartedAgain()
    {
        var probe = new VolumeProbe();
        using var release = new ManualResetEventSlim();
        using var cancel = new CancellationTokenSource(TimeSpan.FromMilliseconds(50));
        var starts = 0;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => probe.RunAsync("format:disk4", () => release.Wait(Timeout.Infinite), TimeSpan.FromMinutes(1), cancel.Token));
        var again = await probe.RunAsync("format:disk4", () => Interlocked.Increment(ref starts), TimeSpan.FromSeconds(5), CancellationToken.None);

        Assert.False(again.Completed);
        Assert.Equal(0, starts);
        release.Set();
    }
}
