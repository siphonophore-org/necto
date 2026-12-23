using System;
using System.Threading;
using Microsoft.Extensions.DependencyInjection;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Invites;

/// <summary>
/// In memory, per client throttle for the anonymous invite endpoints. Every request counts, whatever
/// its outcome, so a client probing tokens, PINs or usernames is slowed down as much as one signing up.
/// It sits in front of the per invite limits (PIN lockout, maximum uses, the signup rate
/// limit), which only see one invite at a time. Counts live in memory only and reset on restart.
/// </summary>
/// <remarks>
/// Clients are kept in least recently used order, so expired clients are always at the front and are
/// dropped a few at a time as requests arrive, and the table never holds more than
/// <see cref="MaxTrackedClients"/> entries: past that the least recently seen client is forgotten.
/// </remarks>
[PluginService(ServiceLifetime.Singleton)]
public sealed class InviteAttemptLimiter
{
    /// <summary>The sliding window every limit is counted over.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(15);

    /// <summary>Signup attempts one client may make within <see cref="Window"/>.</summary>
    public const int MaxRedeemAttempts = 10;

    /// <summary>Invite lookups (the signup page's validity check) one client may make within <see cref="Window"/>.</summary>
    public const int MaxInfoRequests = 60;

    /// <summary>The most clients tracked at once, across both endpoints.</summary>
    public const int MaxTrackedClients = 10_000;

    private readonly SlidingWindowLimiter<string> _calls;
    private int _proxyWarningClaimed;

    /// <summary>
    /// Initializes a new instance of the <see cref="InviteAttemptLimiter"/> class.
    /// </summary>
    public InviteAttemptLimiter()
        : this(TimeProvider.System)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="InviteAttemptLimiter"/> class with a given clock and
    /// table size.
    /// </summary>
    /// <param name="time">The clock.</param>
    /// <param name="capacity">The most clients tracked at once.</param>
    internal InviteAttemptLimiter(TimeProvider time, int capacity = MaxTrackedClients)
        => _calls = new SlidingWindowLimiter<string>(MaxRedeemAttempts, Window, Math.Max(1, capacity), time, StringComparer.Ordinal);

    /// <summary>Gets the number of clients tracked.</summary>
    public int TrackedClients => _calls.Tracked;

    /// <summary>
    /// Records an attempt from a client and reports whether it is within the limit. A refused attempt is
    /// not recorded, so a client that keeps retrying is let back in once its oldest counted attempt ages
    /// out of the window rather than being locked out for as long as it keeps trying.
    /// </summary>
    /// <param name="endpoint">The endpoint being called.</param>
    /// <param name="client">The client key, normally from <see cref="ClientAddress.Key"/>.</param>
    /// <returns><c>true</c> when the attempt may proceed.</returns>
    public bool TryAcquire(InviteEndpoint endpoint, string? client)
        => _calls.TryAcquire(Key(endpoint, client), endpoint == InviteEndpoint.Redeem ? MaxRedeemAttempts : MaxInfoRequests);

    /// <summary>
    /// Seconds until a refused client may try again, for the Retry-After header.
    /// </summary>
    /// <param name="endpoint">The endpoint that refused.</param>
    /// <param name="client">The client key.</param>
    /// <returns>Whole seconds, at least one.</returns>
    public int RetryAfterSeconds(InviteEndpoint endpoint, string? client)
        => _calls.RetryAfterSeconds(Key(endpoint, client));

    /// <summary>
    /// Claims the one time warning about a reverse proxy the server does not trust. Returns <c>true</c>
    /// to exactly one caller for the life of the process.
    /// </summary>
    /// <returns>Whether this caller should log the warning.</returns>
    public bool ClaimProxyWarning() => Interlocked.Exchange(ref _proxyWarningClaimed, 1) == 0;

    private static string Key(InviteEndpoint endpoint, string? client)
        => endpoint + "|" + (string.IsNullOrEmpty(client) ? "unknown" : client);
}
