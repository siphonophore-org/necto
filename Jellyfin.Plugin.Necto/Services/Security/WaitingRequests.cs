using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Holds the requests that wait for a decision, at most one for each account, so a stolen password cannot flood its
/// owner. They are kept in memory, since a request lasts minutes and its app asks again after a restart.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class WaitingRequests
{
    private readonly Lock _gate = new();
    private readonly Dictionary<Guid, Entry> _byUser = new();
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="WaitingRequests"/> class.
    /// </summary>
    /// <param name="time">The clock, or <c>null</c> for the system's.</param>
    public WaitingRequests(TimeProvider? time = null) => _time = time ?? TimeProvider.System;

    /// <summary>
    /// Adds a request, or finds the one the same device already has waiting.
    /// </summary>
    /// <param name="request">The request to add.</param>
    /// <returns>The waiting request and whether it is new, or <c>null</c> while the account has another device waiting.</returns>
    public (ApprovalRequest Request, bool IsNew)? Open(ApprovalRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        lock (_gate)
        {
            DropExpired();
            if (_byUser.TryGetValue(request.UserId, out var waiting))
            {
                var same = string.Equals(waiting.Request.Device.Id, request.Device.Id, StringComparison.OrdinalIgnoreCase)
                    && waiting.Request.Kind == request.Kind && waiting.Request.Code == request.Code;
                if (!same)
                {
                    return null;
                }

                if (waiting.Request.NeedsAdministrator == request.NeedsAdministrator)
                {
                    return (waiting.Request, false);
                }

                // Someone else decides it now, so it is asked again, and the first try ends unanswered.
                waiting.Decided.TrySetResult(ApprovalOutcome.TimedOut);
            }

            _byUser[request.UserId] = new Entry(request);
            return (request, true);
        }
    }

    /// <summary>
    /// Lists the requests that wait, oldest first.
    /// </summary>
    /// <returns>The requests.</returns>
    public IReadOnlyList<ApprovalRequest> List()
    {
        lock (_gate)
        {
            DropExpired();
            return _byUser.Values.Select(e => e.Request).OrderBy(r => r.CreatedUtc).ToList();
        }
    }

    /// <summary>
    /// Waits for a decision on a request.
    /// </summary>
    /// <param name="request">The request.</param>
    /// <param name="wait">How long to wait.</param>
    /// <param name="cancellationToken">Stops the wait, such as when the app hangs up. The request stays.</param>
    /// <returns>The decision, or timed out.</returns>
    public async Task<ApprovalOutcome> WaitAsync(ApprovalRequest request, TimeSpan wait, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        Task<ApprovalOutcome> decided;
        lock (_gate)
        {
            if (!_byUser.TryGetValue(request.UserId, out var entry) || entry.Request.Id != request.Id)
            {
                return ApprovalOutcome.TimedOut;
            }

            decided = entry.Decided.Task;
        }

        try
        {
            return await decided.WaitAsync(wait, _time, cancellationToken).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            return ApprovalOutcome.TimedOut;
        }
    }

    /// <summary>
    /// Takes a request off the list so one person decides it.
    /// </summary>
    /// <param name="id">The request.</param>
    /// <param name="may">Whether the person asking may decide it.</param>
    /// <returns>The request and what tells its device, or <c>null</c> when it is gone or not theirs to decide.</returns>
    public (ApprovalRequest Request, Action<ApprovalOutcome> Answer)? Take(Guid id, Func<ApprovalRequest, bool> may)
    {
        ArgumentNullException.ThrowIfNull(may);
        lock (_gate)
        {
            DropExpired();
            var entry = _byUser.Values.FirstOrDefault(e => e.Request.Id == id);
            if (entry is null || !may(entry.Request))
            {
                return null;
            }

            _byUser.Remove(entry.Request.UserId);
            return (entry.Request, outcome => entry.Decided.TrySetResult(outcome));
        }
    }

    /// <summary>Lets every request that waits in, as when Security is turned off. Each one's password or code was already right.</summary>
    public void Clear()
    {
        lock (_gate)
        {
            foreach (var entry in _byUser.Values)
            {
                entry.Decided.TrySetResult(ApprovalOutcome.Allowed);
            }

            _byUser.Clear();
        }
    }

    private void DropExpired()
    {
        var now = _time.GetUtcNow().UtcDateTime;
        foreach (var id in _byUser.Where(e => e.Value.Request.ExpiresUtc <= now).Select(e => e.Key).ToList())
        {
            _byUser.Remove(id);
        }
    }

    private sealed class Entry(ApprovalRequest request)
    {
        public ApprovalRequest Request { get; } = request;

        public TaskCompletionSource<ApprovalOutcome> Decided { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
}
