using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.Session;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Ends what an app played when the app went away without a word. A phone can end an app at any time, and Jellyfin
/// would go on counting the time for minutes, past where the viewer was.
/// </summary>
[PluginService(ServiceLifetime.Singleton, ServiceType = typeof(IHostedService))]
public sealed class PlaybackWatcher : StolonWorker
{
    // An app that plays something checks in every 10 seconds.
    private static readonly TimeSpan _silence = TimeSpan.FromSeconds(90);
    private static readonly TimeSpan _tick = TimeSpan.FromSeconds(30);

    private readonly AppStore _apps;
    private readonly ISessionManager _sessions;
    private readonly ILogger<PlaybackWatcher> _logger;
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="PlaybackWatcher"/> class.
    /// </summary>
    /// <param name="apps">Names the apps.</param>
    /// <param name="sessions">Knows what plays.</param>
    /// <param name="logger">The logger.</param>
    /// <param name="time">Gives the time now. Left out, it is the system clock.</param>
    public PlaybackWatcher(AppStore apps, ISessionManager sessions, ILogger<PlaybackWatcher> logger, TimeProvider? time = null)
        : base(logger)
    {
        _apps = apps;
        _sessions = sessions;
        _logger = logger;
        _time = time ?? TimeProvider.System;
    }

    /// <inheritdoc />
    protected override TimeSpan? Interval => _tick;

    /// <summary>
    /// Ends every playback whose app stopped checking in, at the place the app told last.
    /// </summary>
    /// <returns>How many it ended.</returns>
    public async Task<int> EndSilentAsync()
    {
        var before = _time.GetUtcNow().UtcDateTime - _silence;

        // Jellyfin ends a paused one itself.
        var silent = _sessions.Sessions.Where(s => s.NowPlayingItem is not null && s.PlayState?.IsPaused != true && s.LastPlaybackCheckIn < before).ToList();
        if (silent.Count == 0)
        {
            return 0;
        }

        var names = _apps.List().Select(a => a.Name).ToHashSet(StringComparer.Ordinal);
        var ended = 0;
        foreach (var session in silent.Where(s => IsApp(s, names)))
        {
            try
            {
                await _sessions.OnPlaybackStopped(new PlaybackStopInfo
                {
                    Item = session.NowPlayingItem,
                    ItemId = session.NowPlayingItem.Id,
                    SessionId = session.Id,
                    MediaSourceId = session.PlayState?.MediaSourceId,
                    PositionTicks = session.LastPlaybackCheckInPositionTicks ?? session.PlayState?.PositionTicks
                }).ConfigureAwait(false);
                ended++;
                _logger.LogDebug("Ended the playback of {App}, which stopped checking in", FormatUtilities.SanitizeForLog(session.Client));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                _logger.LogWarning(ex, "Could not end the playback of {App}", FormatUtilities.SanitizeForLog(session.Client));
            }
        }

        return ended;
    }

    /// <inheritdoc />
    protected override Task RunOnceAsync(CancellationToken cancellationToken) => EndSilentAsync();

    // An app signs in under its own name, on a device named after it.
    private static bool IsApp(SessionInfo session, HashSet<string> names)
        => session.Client is { } client && names.Contains(client) && (session.DeviceName == client || session.DeviceName?.StartsWith(client + " on ", StringComparison.Ordinal) == true);
}
