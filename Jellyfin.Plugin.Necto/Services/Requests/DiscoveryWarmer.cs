using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// Keeps the request page's home rows ready. Nothing runs while Requests is off. A few seconds after start, or once
/// Requests is turned on, it reads the stored rows, and Radarr's and Sonarr's libraries as last read, from the cache
/// folder, then reads the library into memory and, while the stored rows are current, the rows once as an
/// administrator would see them, so the first visit doesn't pay for a first read. About 30 seconds after that it
/// stores the rows and libraries afresh when they're missing, over a day old or (the rows) in another language, and
/// works out what each viewer without a list is recommended. The daily task does both afresh after that. Then, while the page is in use (within SearchService.InUseFor of its last
/// use), every eight minutes it reads Radarr's and Sonarr's whole libraries and the rows (from the stored copy while
/// it's current), before what was read last time goes stale. So opening the page never waits on TMDb or on Radarr and
/// Sonarr. Nobody using the page, their libraries are read only by the daily task. The first use after that is marked
/// from the copy kept, and has them read again straight away, without waiting for it.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class DiscoveryWarmer : StolonWorker
{
    // Once the server answers, ahead of most first visits. The rows are read only from what's kept, so this asks
    // nothing of TMDb, Radarr or Sonarr that a visit wouldn't.
    private static readonly TimeSpan _primeAfter = TimeSpan.FromSeconds(5);

    // After the server has started, so warming doesn't compete with startup.
    private static readonly TimeSpan _firstAfter = TimeSpan.FromSeconds(30);

    // Inside how long Radarr and Sonarr's answers are kept (ArrClient.OwnedFor), so they're renewed before they lapse.
    private static readonly TimeSpan _every = TimeSpan.FromMinutes(8);

    private readonly SearchService _search;
    private readonly TmdbDiscovery _tmdb;
    private readonly ArrClient _arr;
    private readonly ILogger<DiscoveryWarmer> _logger;
    private readonly LibraryMatcher? _library;
    private readonly RequestService? _requests;
    private readonly RequestItems? _items;
    private readonly IUserManager? _users;

    // The signal of the page's next use that wakes this, so each one is followed once.
    private Task? _following;
    private bool _started;

    /// <summary>
    /// Initializes a new instance of the <see cref="DiscoveryWarmer"/> class.
    /// </summary>
    /// <param name="search">The search service, which reads the rows.</param>
    /// <param name="tmdb">TMDb, whose stored rows are read on start.</param>
    /// <param name="arr">Radarr and Sonarr, whose libraries are read each time.</param>
    /// <param name="logger">The logger.</param>
    /// <param name="library">The library matcher, whose index is read ahead of the first visit.</param>
    /// <param name="requests">The request service, for the access of the administrator the rows are first read as.</param>
    /// <param name="items">The request page's items, built once for the rows read first.</param>
    /// <param name="users">Jellyfin's users, for an administrator to read the rows as.</param>
    public DiscoveryWarmer(SearchService search, TmdbDiscovery tmdb, ArrClient arr, ILogger<DiscoveryWarmer> logger, LibraryMatcher? library = null, RequestService? requests = null, RequestItems? items = null, IUserManager? users = null)
        : base(logger)
    {
        _library = library;
        _requests = requests;
        _items = items;
        _users = users;
        _search = search;
        _tmdb = tmdb;
        _arr = arr;
        _logger = logger;
    }

    /// <inheritdoc />
    protected override TimeSpan? FirstRunAfter => _primeAfter;

    /// <inheritdoc />
    protected override TimeSpan? Interval => _every;

    /// <inheritdoc />
    protected override async Task RunOnceAsync(CancellationToken cancellationToken)
    {
        if (!_started)
        {
            await StartUpAsync(cancellationToken).ConfigureAwait(false);
            _started = true;
        }

        // Followed before looking whether the page is in use, so a use in between still wakes the next round early.
        var woken = _search.Woken;
        if (woken != _following)
        {
            _following = woken;
            _ = woken.ContinueWith(_ => Wake(), CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default);
        }

        if (!_search.InUse || !RequestService.Enabled)
        {
            return;
        }

        try
        {
            // Radarr's and Sonarr's whole libraries first, so every list, search and More Like This can say
            // which titles they have at once. Then the rows, which then ask nothing more of them.
            await _arr.RefreshLibrariesAsync(cancellationToken).ConfigureAwait(false);
            await _search.WarmAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            // Warming is only ahead of time: the page reads the rows itself if this can't.
            _logger.LogDebug(ex, "Warming the request page's rows failed");
        }
    }

    private async Task StartUpAsync(CancellationToken stopping)
    {
        await WaitForRequestsAsync(stopping).ConfigureAwait(false);

        // The stored rows, so the page has them from the first visit after a restart.
        _tmdb.LoadStore();
        _arr.LoadLibraries();

        // The library, read into memory ahead of the first visit, which would otherwise match every title it lists
        // through the database while this is read.
        _library?.WarmIndex();
        await PrimeAsync(stopping).ConfigureAwait(false);
        await Task.Delay(_firstAfter - _primeAfter, stopping).ConfigureAwait(false);

        // A copy missing (a fresh install, a cleared cache), more than a day old, or in another language is stored
        // afresh now, rather than waiting for the daily task: TMDb's rows, and Radarr's and Sonarr's libraries.
        if (RequestService.Enabled && (!_tmdb.StoreIsCurrent || !_arr.LibrariesAreCurrent))
        {
            try
            {
                // Storing the rows reads Radarr and Sonarr too. With the rows current, only they are read.
                if (_tmdb.StoreIsCurrent)
                {
                    await _arr.RefreshLibrariesAsync(stopping).ConfigureAwait(false);
                }
                else
                {
                    await _search.RefreshStoredAsync(stopping).ConfigureAwait(false);
                }
            }
            catch (Exception ex) when (!stopping.IsCancellationRequested)
            {
                _logger.LogWarning(ex, "Storing the request page's rows failed; the daily task tries again");
            }
        }

        // What each viewer is recommended, for those with no list from the daily task.
        if (RequestService.Enabled && _requests is not null)
        {
            try
            {
                await _search.KeepRecommendationsAsync(_requests.RecentRequesters(), stopping).ConfigureAwait(false);
            }
            catch (Exception ex) when (!stopping.IsCancellationRequested)
            {
                _logger.LogDebug(ex, "Reading recommendations ahead of the first visit failed");
            }
        }
    }

    /// <summary>
    /// Waits until Requests is on, checking again every round and at the request page's first use after a quiet spell.
    /// </summary>
    /// <param name="stopping">Ends the wait when the server stops.</param>
    /// <returns>A task that completes once Requests is on.</returns>
    internal async Task WaitForRequestsAsync(CancellationToken stopping)
    {
        while (true)
        {
            // Taken before looking at the switch, so a use in between still wakes the wait below.
            var woken = _search.Woken;
            if (RequestService.Enabled)
            {
                return;
            }

            await Task.WhenAny(Task.Delay(_every, stopping), woken).ConfigureAwait(false);
            stopping.ThrowIfCancellationRequested();
        }
    }

    // Reads the home rows once, and builds their items, as the first administrator would see them: the first read
    // after a start costs seconds (the code's first run, the library's and the rows' first look-ups), which would
    // otherwise fall on whoever opens the page first.
    private async Task PrimeAsync(CancellationToken stopping)
    {
        try
        {
            var admin = _users?.GetUsers().FirstOrDefault(u => u.HasPermission(PermissionKind.IsAdministrator) && !u.HasPermission(PermissionKind.IsDisabled));
            // Rows that aren't stored yet would be read from TMDb, which the store at _firstAfter does anyway.
            if (!_tmdb.StoreIsCurrent || admin is null || _requests?.GetAccess(admin.Id) is not { CanRequest: true } viewer)
            {
                return;
            }

            var rows = await _search.PrimeAsync(viewer, stopping).ConfigureAwait(false);
            _items?.For(rows.SelectMany(r => r.Items).ToList(), viewer.User);
        }
        catch (Exception ex) when (!stopping.IsCancellationRequested)
        {
            // Only ahead of time: the first visit reads the rows itself.
            _logger.LogDebug(ex, "Reading the request page's rows ahead of the first visit failed");
        }
    }
}
