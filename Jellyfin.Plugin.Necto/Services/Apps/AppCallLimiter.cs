using System;
using Microsoft.Extensions.DependencyInjection;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Holds each viewer to a share of the calls an app makes, so a page that keeps asking cannot flood a service. Counts
/// live in memory and start over with the server.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class AppCallLimiter
{
    /// <summary>The sliding window calls are counted over.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    /// <summary>How often one viewer may run one call within <see cref="Window"/>.</summary>
    public const int MaxCalls = 300;

    /// <summary>The most viewer and call pairs tracked at once.</summary>
    public const int MaxTracked = 10_000;

    private readonly SlidingWindowLimiter<(Guid Viewer, Guid Call)> _calls;

    /// <summary>
    /// Initializes a new instance of the <see cref="AppCallLimiter"/> class.
    /// </summary>
    public AppCallLimiter()
        : this(TimeProvider.System)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="AppCallLimiter"/> class with a given clock and table size.
    /// </summary>
    /// <param name="time">The clock.</param>
    /// <param name="capacity">The most pairs tracked at once.</param>
    internal AppCallLimiter(TimeProvider time, int capacity = MaxTracked)
        => _calls = new SlidingWindowLimiter<(Guid Viewer, Guid Call)>(MaxCalls, Window, capacity, time);

    /// <summary>Gets the number of pairs tracked.</summary>
    public int Tracked => _calls.Tracked;

    /// <summary>
    /// Counts a call, unless the viewer is past the limit.
    /// </summary>
    /// <param name="viewer">The viewer.</param>
    /// <param name="call">The call.</param>
    /// <returns><c>true</c> when the call may go ahead.</returns>
    public bool TryAcquire(Guid viewer, Guid call) => _calls.TryAcquire((viewer, call), MaxCalls);

    /// <summary>
    /// Gives the seconds until a refused viewer may try again, for the Retry-After header.
    /// </summary>
    /// <param name="viewer">The viewer.</param>
    /// <param name="call">The call.</param>
    /// <returns>Whole seconds, at least one.</returns>
    public int RetryAfterSeconds(Guid viewer, Guid call) => _calls.RetryAfterSeconds((viewer, call));
}
