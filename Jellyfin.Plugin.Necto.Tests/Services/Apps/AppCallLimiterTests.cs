using System;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// <see cref="AppCallLimiter"/> must hold each viewer to their share of each call, and forget it after the window.
/// </summary>
public class AppCallLimiterTests
{
    private static readonly DateTimeOffset Start = new(2026, 1, 1, 12, 0, 0, TimeSpan.Zero);
    private static readonly Guid Ann = Guid.NewGuid();
    private static readonly Guid Bob = Guid.NewGuid();
    private static readonly Guid List = Guid.NewGuid();

    /// <summary>
    /// True: a viewer past the limit waits for the window, while other viewers and calls go on.
    /// False: a page that keeps asking floods a service, or one viewer locks out another.
    /// </summary>
    [Fact]
    public void TryAcquire_PastTheLimit_WaitsForTheWindow()
    {
        var clock = new FixedTime(Start);
        var limiter = new AppCallLimiter(clock);
        for (var i = 0; i < AppCallLimiter.MaxCalls; i++)
        {
            Assert.True(limiter.TryAcquire(Ann, List));
        }

        Assert.False(limiter.TryAcquire(Ann, List));
        Assert.Equal((int)AppCallLimiter.Window.TotalSeconds, limiter.RetryAfterSeconds(Ann, List));
        Assert.True(limiter.TryAcquire(Bob, List));
        Assert.True(limiter.TryAcquire(Ann, Guid.NewGuid()));

        clock.Now = Start + AppCallLimiter.Window + TimeSpan.FromSeconds(1);
        Assert.True(limiter.TryAcquire(Ann, List));
    }

    /// <summary>
    /// True: the table forgets the oldest pair once it is full.
    /// False: it grows without end.
    /// </summary>
    [Fact]
    public void TryAcquire_PastTheCapacity_ForgetsTheOldest()
    {
        var limiter = new AppCallLimiter(new FixedTime(Start), capacity: 2);
        limiter.TryAcquire(Ann, Guid.NewGuid());
        limiter.TryAcquire(Ann, Guid.NewGuid());
        limiter.TryAcquire(Ann, Guid.NewGuid());
        Assert.Equal(2, limiter.Tracked);
    }
}
