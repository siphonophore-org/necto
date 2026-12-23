using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Siphonophore.Stolon;
using MediaBrowser.Model.Tasks;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Services.Requests;

namespace Jellyfin.Plugin.Necto.Tasks.Requests;

/// <summary>
/// Stores the request page's rows from TMDb, and what Radarr and Sonarr have, in the server's cache folder, daily, so
/// the page reads them from there rather than from TMDb, Radarr and Sonarr, and still has them after a restart or
/// while any of them is down.
/// </summary>
public class RefreshDiscoveryTask : PluginScheduledTask
{
    private readonly SearchService _search;
    private readonly RequestService _requests;

    /// <summary>
    /// Initializes a new instance of the <see cref="RefreshDiscoveryTask"/> class.
    /// </summary>
    /// <param name="search">The search service, which reads the rows.</param>
    /// <param name="requests">The request service, for who recommendations are read for.</param>
    public RefreshDiscoveryTask(SearchService search, RequestService requests)
    {
        _search = search;
        _requests = requests;
    }

    /// <inheritdoc />
    public override string Name => ServerWording.Get(TranslationKeys.RequestsTaskDiscoveryName);

    /// <inheritdoc />
    public override string Key => "RequestsRefreshDiscovery";

    /// <inheritdoc />
    public override string Description => ServerWording.Get(TranslationKeys.RequestsTaskDiscoveryDescription);

    /// <inheritdoc />
    public override string Category => TaskGroups.Library;

    /// <inheritdoc />
    public override bool IsHidden => !ToolSwitches.IsOn(ToolSwitches.Requests);

    /// <inheritdoc />
    public override async Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(progress);
        if (!RequestService.Enabled)
        {
            progress.Report(100);
            return;
        }

        // TMDb not answering in full leaves the copy before in place. The task says it failed, so it shows.
        if (await _search.RefreshStoredAsync(cancellationToken).ConfigureAwait(false) == 0)
        {
            throw new InvalidOperationException("TMDb could not be read in full, or there is no TMDb key to read it with, so the stored rows were kept as they were.");
        }

        // Once a day for each viewer, from what they watched last.
        progress.Report(80);
        await _search.KeepRecommendationsAsync(_requests.RecentRequesters(), cancellationToken, fresh: true).ConfigureAwait(false);
        progress.Report(100);
    }

    /// <inheritdoc />
    public override IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
    {
        yield return Daily(TimeSpan.Zero);
    }
}
