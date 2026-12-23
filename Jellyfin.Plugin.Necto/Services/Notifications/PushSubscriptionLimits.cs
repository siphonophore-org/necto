using System;
using System.Linq;
using Microsoft.Extensions.DependencyInjection;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// Bounds the browsers each user subscribes for notifications. A user keeps at most <see cref="MaxPerUser"/> browsers,
/// the oldest making room for a new one, and may subscribe <see cref="MaxSubscribesPerWindow"/> times an hour. Counts
/// live in memory and reset on restart.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class PushSubscriptionLimits
{
    /// <summary>The most browsers one user keeps subscribed.</summary>
    public const int MaxPerUser = 10;

    /// <summary>The most subscribe calls one user may make within <see cref="Window"/>.</summary>
    public const int MaxSubscribesPerWindow = 20;

    /// <summary>The sliding window the subscribe calls are counted over.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromHours(1);

    private readonly object _keepLock = new();
    private readonly SlidingWindowLimiter<Guid> _calls;

    /// <summary>
    /// Initializes a new instance of the <see cref="PushSubscriptionLimits"/> class.
    /// </summary>
    public PushSubscriptionLimits()
        : this(TimeProvider.System)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="PushSubscriptionLimits"/> class with a given clock.
    /// </summary>
    /// <param name="time">The clock.</param>
    internal PushSubscriptionLimits(TimeProvider time)
    {
        ArgumentNullException.ThrowIfNull(time);
        _calls = new SlidingWindowLimiter<Guid>(MaxSubscribesPerWindow, Window, time: time);
    }

    /// <summary>
    /// Records a subscribe call from a user and reports whether it is within the limit. A refused call is not recorded.
    /// </summary>
    /// <param name="userId">The signed in user.</param>
    /// <returns><c>true</c> when the call may go on.</returns>
    public bool TryAcquire(Guid userId) => _calls.TryAcquire(userId);

    /// <summary>
    /// Seconds until a refused user may subscribe again, for the Retry-After header.
    /// </summary>
    /// <param name="userId">The refused user.</param>
    /// <returns>Whole seconds, at least one.</returns>
    public int RetryAfterSeconds(Guid userId) => _calls.RetryAfterSeconds(userId);

    /// <summary>
    /// Keeps a browser's subscription for a user, first removing the user's oldest browsers when they are at
    /// <see cref="MaxPerUser"/> and this browser is new.
    /// </summary>
    /// <param name="store">The store the subscriptions are kept in.</param>
    /// <param name="userId">The signed in user.</param>
    /// <param name="endpoint">The browser's endpoint.</param>
    /// <param name="subscribe">Keeps the subscription, and answers whether it was kept.</param>
    /// <returns><c>true</c> when the subscription was kept.</returns>
    public bool Keep(IWebPushStore store, Guid userId, string endpoint, Func<bool> subscribe)
    {
        ArgumentNullException.ThrowIfNull(store);
        ArgumentNullException.ThrowIfNull(subscribe);
        lock (_keepLock)
        {
            var mine = store.GetSubscriptions(userId);
            if (!mine.Any(s => string.Equals(s.Endpoint, endpoint, StringComparison.Ordinal)))
            {
                foreach (var oldest in mine.OrderBy(s => s.CreatedUtc).Take(Math.Max(0, mine.Count - MaxPerUser + 1)))
                {
                    store.Remove(oldest.Endpoint);
                }
            }

            return subscribe();
        }
    }
}
