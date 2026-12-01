using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Notifications;

/// <summary>
/// Each user keeps at most ten browsers, the oldest making room for a new one, and may subscribe twenty times an hour.
/// </summary>
public class PushSubscriptionLimitsTests
{
    private static readonly DateTimeOffset Start = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);

    /// <summary>
    /// A user may subscribe twenty times in an hour, is refused after that, and is let back in once the oldest call
    /// leaves the hour.
    /// True: a page cannot flood the server, and a user is never locked out for good.
    /// False: a user could subscribe without end, or stay refused after the hour.
    /// </summary>
    [Fact]
    public void TryAcquire_PastTheLimit_RefusesUntilTheOldestCallAges()
    {
        var clock = new FixedTime(Start);
        var limits = new PushSubscriptionLimits(clock);
        var user = Guid.NewGuid();
        for (var i = 0; i < PushSubscriptionLimits.MaxSubscribesPerWindow; i++)
        {
            Assert.True(limits.TryAcquire(user));
        }

        Assert.False(limits.TryAcquire(user));
        Assert.True(limits.TryAcquire(Guid.NewGuid()));
        clock.Now = Start.AddMinutes(30);
        Assert.Equal(1800, limits.RetryAfterSeconds(user));

        clock.Now = Start + PushSubscriptionLimits.Window;
        Assert.True(limits.TryAcquire(user));
    }

    /// <summary>
    /// A new browser for a user at the most removes their oldest, a browser they already have removes none, and another
    /// user's browsers stay.
    /// True: a user never holds more than ten browsers, and a browser that subscribes again keeps its place.
    /// False: the file could grow without end, or a known browser would push out another.
    /// </summary>
    [Fact]
    public void Keep_AtTheMost_RemovesOnlyTheUsersOldest()
    {
        var store = new ListStore();
        var user = Guid.NewGuid();
        var other = Guid.NewGuid();
        store.Save(Sub(other, "other", 0));
        for (var i = 0; i < PushSubscriptionLimits.MaxPerUser; i++)
        {
            store.Save(Sub(user, "b" + i, i + 1));
        }

        var limits = new PushSubscriptionLimits(new FixedTime(Start));

        Assert.True(limits.Keep(store, user, "b5", () => true));
        Assert.Equal(PushSubscriptionLimits.MaxPerUser, store.GetSubscriptions(user).Count);
        Assert.True(limits.Keep(store, user, "new", () => { store.Save(Sub(user, "new", 99)); return true; }));

        Assert.Equal(new[] { "b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8", "b9", "new" }, store.GetSubscriptions(user).Select(s => s.Endpoint).OrderBy(e => e, StringComparer.Ordinal));
        Assert.Single(store.GetSubscriptions(other));
    }

    private static WebPushSubscription Sub(Guid user, string endpoint, int minutes)
        => new(user, endpoint, "p", "a", "Safari", Start.UtcDateTime.AddMinutes(minutes));

    // An in memory store, enough for the limits to read and remove.
    private sealed class ListStore : IWebPushStore
    {
        private readonly List<WebPushSubscription> _list = new();

        public WebPushKeys? GetKeys() => null;

        public IReadOnlyList<WebPushSubscription> GetSubscriptions(Guid userId) => _list.Where(s => s.UserId == userId).ToList();

        public void Save(WebPushSubscription subscription)
        {
            _list.RemoveAll(s => s.Endpoint == subscription.Endpoint);
            _list.Add(subscription);
        }

        public void Remove(string endpoint) => _list.RemoveAll(s => s.Endpoint == endpoint);
    }
}
