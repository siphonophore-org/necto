using System;
using System.Collections.Generic;
using System.Linq;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Hosting;

/// <summary>
/// Counts requests in token buckets by key, such as Quick Connect's per address group, /56 and /48. Each bucket holds
/// a number of requests and refills evenly over its period. A request is let through only when every bucket it is
/// counted in has one to give.
/// </summary>
public sealed class RequestRateLimiter
{
    // Buckets kept at once. Past it the full ones, which remember nothing, are dropped, and then every one.
    private const int MaxBuckets = 20_000;

    private readonly object _lock = new();
    private readonly TimeProvider _time;
    private readonly Dictionary<string, Bucket> _buckets = new(StringComparer.Ordinal);

    /// <summary>
    /// Initializes a new instance of the <see cref="RequestRateLimiter"/> class.
    /// </summary>
    /// <param name="time">The clock the buckets refill by, the system's when null.</param>
    public RequestRateLimiter(TimeProvider? time = null)
    {
        _time = time ?? TimeProvider.System;
    }

    /// <summary>Gets the number of buckets kept.</summary>
    public int Count
    {
        get
        {
            lock (_lock)
            {
                return _buckets.Count;
            }
        }
    }

    /// <summary>
    /// Takes one request from each bucket, or from none when any is empty.
    /// </summary>
    /// <param name="limits">Each bucket's key, how many requests it holds, and the period it refills over.</param>
    /// <returns>Zero when the request may go, else how long until the emptiest bucket has one again.</returns>
    public TimeSpan TryTake(IReadOnlyList<RateLimit> limits)
    {
        ArgumentNullException.ThrowIfNull(limits);
        var now = _time.GetUtcNow();
        lock (_lock)
        {
            var wait = TimeSpan.Zero;
            var buckets = new Bucket[limits.Count];
            for (var i = 0; i < limits.Count; i++)
            {
                var limit = limits[i];
                buckets[i] = Refilled(limit, now);
                if (buckets[i].Tokens < 1)
                {
                    var perToken = limit.Period / Math.Max(1, limit.Capacity);
                    var missing = perToken * (1 - buckets[i].Tokens);
                    wait = missing > wait ? missing : wait;
                }
            }

            for (var i = 0; i < limits.Count; i++)
            {
                _buckets[limits[i].Key] = wait > TimeSpan.Zero ? buckets[i] : buckets[i] with { Tokens = buckets[i].Tokens - 1 };
            }

            Prune(now, limits);
            return wait;
        }
    }

    // A bucket as it stands now: its kept tokens plus what its period refilled since, up to its capacity.
    private Bucket Refilled(RateLimit limit, DateTimeOffset now)
    {
        if (!_buckets.TryGetValue(limit.Key, out var bucket))
        {
            return new Bucket(limit.Capacity, now, limit.Capacity, limit.Period);
        }

        var elapsed = now - bucket.Stamp;
        var gained = elapsed > TimeSpan.Zero ? elapsed / limit.Period * limit.Capacity : 0;
        return new Bucket(Math.Min(limit.Capacity, bucket.Tokens + gained), now, limit.Capacity, limit.Period);
    }

    private void Prune(DateTimeOffset now, IReadOnlyList<RateLimit> keep)
    {
        if (_buckets.Count <= MaxBuckets)
        {
            return;
        }

        var held = keep.Select(l => l.Key).ToHashSet(StringComparer.Ordinal);
        foreach (var key in _buckets.Where(p => !held.Contains(p.Key) && Full(p.Value, now)).Select(p => p.Key).ToList())
        {
            _buckets.Remove(key);
        }

        // Still too many, all draining at once, as in a scan from many addresses. Forgetting them is the bound.
        if (_buckets.Count > MaxBuckets)
        {
            _buckets.Clear();
        }
    }

    private static bool Full(Bucket bucket, DateTimeOffset now)
        => bucket.Tokens + ((now - bucket.Stamp) / bucket.Period * bucket.Capacity) >= bucket.Capacity;

    private readonly record struct Bucket(double Tokens, DateTimeOffset Stamp, int Capacity, TimeSpan Period);
}
