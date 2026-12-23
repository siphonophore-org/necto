using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// What each viewer is recommended, one file each in the server's cache folder (cache/requests/recommended), worked out
/// once a day by the daily refresh. Only what TMDb says of the titles is kept: whether the library has one, or someone
/// requested it, is looked up as the row is shown.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class RecommendationStore
{
    /// <summary>How long a list is used: a day between the daily refreshes, with room for one that fails.</summary>
    internal static readonly TimeSpan KeptFor = TimeSpan.FromDays(2);

    private readonly string? _folder;
    private readonly ILogger<RecommendationStore> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="RecommendationStore"/> class.
    /// </summary>
    /// <param name="paths">The server's folders, for its cache folder.</param>
    /// <param name="logger">The logger.</param>
    public RecommendationStore(IApplicationPaths paths, ILogger<RecommendationStore> logger)
    {
        ArgumentNullException.ThrowIfNull(paths);
        _folder = paths.CachePath is { Length: > 0 } cache ? Path.Combine(cache, "requests", "recommended") : null;
        _logger = logger;
    }

    /// <summary>Gets a viewer's list, each title a copy of its own to mark.</summary>
    /// <param name="userId">The viewer.</param>
    /// <param name="language">The server's metadata language, which the titles have to be in.</param>
    /// <returns>The titles, in order. Null when there's no list, or it's too old or in another language.</returns>
    public IReadOnlyList<SearchResult>? Get(Guid userId, string? language)
    {
        if (_folder is null)
        {
            return null;
        }

        try
        {
            var file = new FileInfo(FileOf(userId));
            if (!file.Exists || DateTime.UtcNow - file.LastWriteTimeUtc >= KeptFor)
            {
                return null;
            }

            using var stream = file.OpenRead();
            if (JsonSerializer.Deserialize<KeptList>(stream) is not { Titles: { } titles } kept || kept.Language != language)
            {
                return null;
            }

            // Ids are looked up in any case, which reading them back doesn't keep.
            titles.ForEach(t => t.ProviderIds = new Dictionary<string, string>(t.ProviderIds, StringComparer.OrdinalIgnoreCase));
            return titles;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            // Unreadable: worked out again.
            return null;
        }
    }

    /// <summary>Keeps a viewer's list in place of the one before.</summary>
    /// <param name="userId">The viewer.</param>
    /// <param name="language">The server's metadata language.</param>
    /// <param name="titles">The titles, in order, not marked for anyone.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>A task.</returns>
    public async Task SaveAsync(Guid userId, string? language, IReadOnlyList<SearchResult> titles, CancellationToken cancellationToken)
    {
        if (_folder is null)
        {
            return;
        }

        try
        {
            Directory.CreateDirectory(_folder);
            var kept = new KeptList { Language = language, Titles = new List<SearchResult>(titles) };
            await AtomicFile.WriteAsync(
                FileOf(userId),
                (file, ct) => JsonSerializer.SerializeAsync(file, kept, cancellationToken: ct),
                cancellationToken,
                flushToDisk: false,
                logger: _logger).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.LogWarning(ex, "A viewer's recommendations could not be written to the cache folder; they are read from TMDb as the request page opens");
        }
    }

    /// <summary>Lets go of the lists too old to use, such as those of people who left.</summary>
    public void ClearOld()
    {
        if (_folder is null || !Directory.Exists(_folder))
        {
            return;
        }

        try
        {
            foreach (var file in new DirectoryInfo(_folder).EnumerateFiles())
            {
                if (DateTime.UtcNow - file.LastWriteTimeUtc >= KeptFor)
                {
                    file.Delete();
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            _logger.LogDebug(ex, "Clearing old recommendations failed");
        }
    }

    private string FileOf(Guid userId) => Path.Combine(_folder!, userId.ToString("N") + ".json");

    private sealed class KeptList
    {
        public string? Language { get; set; }

        public List<SearchResult>? Titles { get; set; }
    }
}
