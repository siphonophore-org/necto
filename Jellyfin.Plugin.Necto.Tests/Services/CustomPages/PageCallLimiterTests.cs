using System;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.CustomPages;

/// <summary>
/// <see cref="PageCallLimiter"/> must hold each address to its share for each kind of call, forget it after the window,
/// and cap route calls that run at once.
/// </summary>
public class PageCallLimiterTests
{
    private static readonly DateTimeOffset Start = new(2026, 1, 1, 12, 0, 0, TimeSpan.Zero);

    /// <summary>
    /// An address is refused once it reaches its limit within the window.
    /// True: each kind of call stops at its own limit.
    /// False: an address makes as many calls as it likes.
    /// </summary>
    [Theory]
    [InlineData(PageCallKind.StoreWrite, PageCallLimiter.MaxStoreWrites)]
    [InlineData(PageCallKind.StoreRecord, PageCallLimiter.MaxStoreRecords)]
    [InlineData(PageCallKind.Route, PageCallLimiter.MaxRouteCalls)]
    public void TryAcquire_PastTheLimit_IsRefused(PageCallKind kind, int limit)
    {
        var limiter = new PageCallLimiter(new FixedTime(Start));

        for (var i = 0; i < limit; i++)
        {
            Assert.True(limiter.TryAcquire(kind, "198.51.100.1"));
        }

        Assert.False(limiter.TryAcquire(kind, "198.51.100.1"));
    }

    /// <summary>
    /// Counts are kept apart by address, by kind, and by scope.
    /// True: one store's records, or one visitor, never use up another's share.
    /// False: one busy visitor locks out every other visitor or store.
    /// </summary>
    [Fact]
    public void TryAcquire_KeepsAddressesKindsAndScopesApart()
    {
        var limiter = new PageCallLimiter(new FixedTime(Start));
        for (var i = 0; i < PageCallLimiter.MaxStoreRecords; i++)
        {
            limiter.TryAcquire(PageCallKind.StoreRecord, "198.51.100.1", "queue");
        }

        Assert.False(limiter.TryAcquire(PageCallKind.StoreRecord, "198.51.100.1", "queue"));
        Assert.True(limiter.TryAcquire(PageCallKind.StoreRecord, "198.51.100.1", "votes"));
        Assert.True(limiter.TryAcquire(PageCallKind.StoreRecord, "198.51.100.2", "queue"));
        Assert.True(limiter.TryAcquire(PageCallKind.StoreWrite, "198.51.100.1"));
    }

    /// <summary>
    /// An address is let back in once its oldest counted call leaves the window, and is told how long to wait.
    /// True: a refusal lasts no longer than the window.
    /// False: a visitor who hits the limit is locked out until a restart.
    /// </summary>
    [Fact]
    public void TryAcquire_AfterTheWindow_IsAllowedAgain()
    {
        var clock = new FixedTime(Start);
        var limiter = new PageCallLimiter(clock);
        for (var i = 0; i < PageCallLimiter.MaxStoreWrites; i++)
        {
            limiter.TryAcquire(PageCallKind.StoreWrite, "198.51.100.1");
        }

        Assert.Equal((int)PageCallLimiter.Window.TotalSeconds, limiter.RetryAfterSeconds(PageCallKind.StoreWrite, "198.51.100.1"));

        clock.Now = Start + PageCallLimiter.Window + TimeSpan.FromSeconds(1);

        Assert.True(limiter.TryAcquire(PageCallKind.StoreWrite, "198.51.100.1"));
    }

    /// <summary>
    /// The table forgets the least recently seen address once it is full.
    /// True: a flood of addresses cannot grow the server's memory without end.
    /// False: every address ever seen stays in memory for the window.
    /// </summary>
    [Fact]
    public void TryAcquire_PastTheCapacity_ForgetsTheOldest()
    {
        var limiter = new PageCallLimiter(new FixedTime(Start), capacity: 2);

        limiter.TryAcquire(PageCallKind.Route, "198.51.100.1");
        limiter.TryAcquire(PageCallKind.Route, "198.51.100.2");
        limiter.TryAcquire(PageCallKind.Route, "198.51.100.3");

        Assert.Equal(2, limiter.TrackedClients);
    }

    /// <summary>
    /// Route slots run out at the cap and come back when released.
    /// True: only so many visitor route calls run at once.
    /// False: visitors can hold every outbound connection, or slots leak and routes stop for good.
    /// </summary>
    [Fact]
    public void TryEnterRoute_StopsAtTheCapAndRecovers()
    {
        using var limiter = new PageCallLimiter(new FixedTime(Start), routeSlots: 2);

        Assert.True(limiter.TryEnterRoute());
        Assert.True(limiter.TryEnterRoute());
        Assert.False(limiter.TryEnterRoute());

        limiter.ReleaseRouteSlot();

        Assert.True(limiter.TryEnterRoute());
    }
}
