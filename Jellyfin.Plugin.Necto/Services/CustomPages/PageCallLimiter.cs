using System;
using System.Collections.Generic;
using System.Threading;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Necto.Services.CustomPages;

/// <summary>
/// In memory, per address throttle for callers of the Pages routes who are not signed in. It counts store writes and
/// deletes, records added to each store, and route calls, and caps how many route calls run at once. Counts live in
/// memory only and reset on restart.
/// </summary>
/// <remarks>
/// Addresses are kept in least recently used order, so expired ones sit at the front and are dropped a few at a time as
/// calls arrive, and the table never holds more than <see cref="MaxTrackedClients"/> entries. Past that the least
/// recently seen address is forgotten.
/// </remarks>
[PluginService(ServiceLifetime.Singleton)]
public sealed class PageCallLimiter : IDisposable
{
    /// <summary>The sliding window every count is kept over.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    /// <summary>Store writes and deletes one address may make within <see cref="Window"/>, across every store.</summary>
    public const int MaxStoreWrites = 60;

    /// <summary>Records one address may add to one store within <see cref="Window"/>.</summary>
    public const int MaxStoreRecords = 20;

    /// <summary>Route calls one address may make within <see cref="Window"/>, across every page.</summary>
    public const int MaxRouteCalls = 300;

    /// <summary>Route calls from callers who are not signed in that may run at once, across every address.</summary>
    public const int MaxConcurrentRouteCalls = 16;

    /// <summary>The most address and count pairs tracked at once.</summary>
    public const int MaxTrackedClients = 10_000;

    private readonly TimeProvider _time;
    private readonly int _capacity;
    private readonly object _lock = new();
    private readonly Dictionary<string, Entry> _entries = new(StringComparer.Ordinal);
    private readonly LinkedList<string> _order = new();
    private readonly SemaphoreSlim _routeSlots;

    /// <summary>
    /// Initializes a new instance of the <see cref="PageCallLimiter"/> class.
    /// </summary>
    public PageCallLimiter()
        : this(TimeProvider.System)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="PageCallLimiter"/> class with a given clock, table size, and route
    /// slots.
    /// </summary>
    /// <param name="time">The clock.</param>
    /// <param name="capacity">The most pairs tracked at once.</param>
    /// <param name="routeSlots">The most route calls that run at once.</param>
    internal PageCallLimiter(TimeProvider time, int capacity = MaxTrackedClients, int routeSlots = MaxConcurrentRouteCalls)
    {
        _time = time ?? throw new ArgumentNullException(nameof(time));
        _capacity = Math.Max(1, capacity);
        _routeSlots = new SemaphoreSlim(Math.Max(1, routeSlots), Math.Max(1, routeSlots));
    }

    /// <summary>Gets the number of address and count pairs tracked.</summary>
    public int TrackedClients
    {
        get
        {
            lock (_lock)
            {
                return _entries.Count;
            }
        }
    }

    /// <summary>
    /// Records a call from an address and reports whether it is within the limit. A refused call is not recorded, so
    /// an address that keeps retrying is let back in once its oldest counted call ages out of the window.
    /// </summary>
    /// <param name="kind">What is counted.</param>
    /// <param name="client">The address key, from <c>ClientAddress.Key</c>.</param>
    /// <param name="scope">What the count is kept for, such as a store's name, or <c>null</c> for every one.</param>
    /// <returns><c>true</c> when the call may go ahead.</returns>
    public bool TryAcquire(PageCallKind kind, string? client, string? scope = null)
    {
        var max = Limit(kind);
        var key = Key(kind, client, scope);
        var now = _time.GetUtcNow();
        var cutoff = now - Window;

        lock (_lock)
        {
            DropExpired(cutoff);

            if (_entries.TryGetValue(key, out var entry))
            {
                _order.Remove(entry.Node);
            }
            else
            {
                while (_entries.Count >= _capacity && _order.First is { } oldest)
                {
                    _entries.Remove(oldest.Value);
                    _order.RemoveFirst();
                }

                entry = new Entry(new LinkedListNode<string>(key));
                _entries[key] = entry;
            }

            entry.LastSeen = now;
            _order.AddLast(entry.Node);

            while (entry.Times.Count > 0 && entry.Times.Peek() <= cutoff)
            {
                entry.Times.Dequeue();
            }

            if (entry.Times.Count >= max)
            {
                return false;
            }

            entry.Times.Enqueue(now);
            return true;
        }
    }

    /// <summary>
    /// Gives the seconds until a refused address may try again, for the Retry-After header.
    /// </summary>
    /// <param name="kind">What was refused.</param>
    /// <param name="client">The address key.</param>
    /// <param name="scope">What the count is kept for, as given to <see cref="TryAcquire"/>.</param>
    /// <returns>Whole seconds, at least one.</returns>
    public int RetryAfterSeconds(PageCallKind kind, string? client, string? scope = null)
    {
        lock (_lock)
        {
            if (!_entries.TryGetValue(Key(kind, client, scope), out var entry) || entry.Times.Count == 0)
            {
                return 1;
            }

            var wait = entry.Times.Peek() + Window - _time.GetUtcNow();
            return Math.Max(1, (int)Math.Ceiling(wait.TotalSeconds));
        }
    }

    /// <summary>
    /// Takes a slot for a route call from a caller who is not signed in, without waiting.
    /// </summary>
    /// <returns><c>true</c> when a slot was free. Give it back with <see cref="ReleaseRouteSlot"/>.</returns>
    public bool TryEnterRoute() => _routeSlots.Wait(0);

    /// <summary>
    /// Gives back a slot taken by <see cref="TryEnterRoute"/>.
    /// </summary>
    public void ReleaseRouteSlot() => _routeSlots.Release();

    /// <inheritdoc />
    public void Dispose() => _routeSlots.Dispose();

    private static int Limit(PageCallKind kind) => kind switch
    {
        PageCallKind.StoreWrite => MaxStoreWrites,
        PageCallKind.StoreRecord => MaxStoreRecords,
        _ => MaxRouteCalls
    };

    private static string Key(PageCallKind kind, string? client, string? scope)
        => kind + "|" + (scope ?? string.Empty) + "|" + (string.IsNullOrEmpty(client) ? "unknown" : client);

    // Entries are ordered by last call, so every pair whose last call left the window sits at the front.
    private void DropExpired(DateTimeOffset cutoff)
    {
        while (_order.First is { } oldest && _entries[oldest.Value].LastSeen <= cutoff)
        {
            _entries.Remove(oldest.Value);
            _order.RemoveFirst();
        }
    }

    private sealed class Entry
    {
        public Entry(LinkedListNode<string> node) => Node = node;

        public LinkedListNode<string> Node { get; }

        public Queue<DateTimeOffset> Times { get; } = new();

        public DateTimeOffset LastSeen { get; set; }
    }
}
