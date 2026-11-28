using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Requests;
using Jellyfin.Plugin.Necto.Configuration.Issues;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using Jellyfin.Plugin.Necto.Services.Issues;
using Jellyfin.Plugin.Necto.Services.Issues.Models;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// The provider ids a request is matched by, and how two sets of them are compared.
/// </summary>
public static class ProviderIds
{
    /// <summary>The TMDb id key.</summary>
    public const string Tmdb = "Tmdb";

    /// <summary>The IMDb id key.</summary>
    public const string Imdb = "Imdb";

    /// <summary>The TVDb id key.</summary>
    public const string Tvdb = "Tvdb";

    /// <summary>The MusicBrainz artist id key, as Jellyfin and Lidarr know an artist by.</summary>
    public const string MusicBrainzArtist = "MusicBrainzArtist";

    /// <summary>The MusicBrainz release group id key, as Jellyfin and Lidarr know an album by.</summary>
    public const string MusicBrainzReleaseGroup = "MusicBrainzReleaseGroup";

    private static readonly string[] _keys = { Tmdb, Imdb, Tvdb, MusicBrainzArtist, MusicBrainzReleaseGroup };

    /// <summary>
    /// Keeps only the ids requests are matched by, trimmed, with empty and oversized values dropped.
    /// </summary>
    /// <param name="ids">The ids to clean.</param>
    /// <returns>The cleaned ids, possibly empty.</returns>
    public static Dictionary<string, string> Clean(IReadOnlyDictionary<string, string>? ids)
    {
        var clean = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (ids is null)
        {
            return clean;
        }

        foreach (var key in _keys)
        {
            var value = ids.FirstOrDefault(p => string.Equals(p.Key, key, StringComparison.OrdinalIgnoreCase)).Value?.Trim();
            // Only what such an id looks like: digits for TMDb and TVDB, tt and digits for IMDb, a GUID for
            // MusicBrainz. They go into the addresses asked of TMDb, Radarr, Sonarr and Lidarr.
            if (!string.IsNullOrEmpty(value) && value.Length <= 36 && IsWellFormed(key, value) && Canonical(key, value) is { } canonical)
            {
                clean[key] = canonical;
            }
        }

        return clean;
    }

    // Whether a value looks like an id of its kind (one of _keys).
    private static bool IsWellFormed(string key, string value)
        => IsMusicBrainz(key)
            ? value.Length == 36 && Guid.TryParseExact(value, "D", out _)
            : string.Equals(key, Imdb, StringComparison.OrdinalIgnoreCase)
            ? value.Length > 2 && value.StartsWith("tt", StringComparison.OrdinalIgnoreCase) && value[2..].All(char.IsAsciiDigit)
            : value.Length <= 32 && value.All(char.IsAsciiDigit);

    private static bool IsMusicBrainz(string key)
        => string.Equals(key, MusicBrainzArtist, StringComparison.OrdinalIgnoreCase) || string.Equals(key, MusicBrainzReleaseGroup, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Keeps only the ids a type of title is known by, cleaned: TMDb, IMDb and TVDB for movies and shows, the artist's
    /// MusicBrainz id for an artist, and the release group's for an album. So an album is never matched to another by
    /// the artist they share.
    /// </summary>
    /// <param name="type">The title's type.</param>
    /// <param name="ids">The ids to keep from.</param>
    /// <returns>The cleaned ids of that type, possibly empty.</returns>
    public static Dictionary<string, string> ForType(RequestType type, IReadOnlyDictionary<string, string>? ids)
    {
        var clean = Clean(ids);
        foreach (var key in clean.Keys.ToList())
        {
            var kept = type switch
            {
                RequestType.Music => string.Equals(key, MusicBrainzArtist, StringComparison.OrdinalIgnoreCase),
                RequestType.Album => string.Equals(key, MusicBrainzReleaseGroup, StringComparison.OrdinalIgnoreCase),
                _ => !IsMusicBrainz(key)
            };
            if (!kept)
            {
                clean.Remove(key);
            }
        }

        return clean;
    }

    // An id as its provider writes it, so the same title is never known by two spellings (603 and 0603), which would
    // slip past the blocklist and the check for a request already made: a number without leading zeros, and IMDb's
    // tt in lower case. Null for a number that is all zeros.
    private static string? Canonical(string key, string value)
    {
        if (string.Equals(key, Imdb, StringComparison.OrdinalIgnoreCase))
        {
            return "tt" + value[2..];
        }

        if (IsMusicBrainz(key))
        {
            return value.ToLowerInvariant();
        }

        var number = value.TrimStart('0');
        return number.Length == 0 ? null : number;
    }

    /// <summary>
    /// Returns whether two sets of ids name the same title: any id they both carry is equal.
    /// </summary>
    /// <param name="a">The first set.</param>
    /// <param name="b">The second set.</param>
    /// <returns>True when they share an id.</returns>
    public static bool Overlap(IReadOnlyDictionary<string, string> a, IReadOnlyDictionary<string, string> b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);
        return _keys.Any(key => a.TryGetValue(key, out var x) && b.TryGetValue(key, out var y) && string.Equals(x, y, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// Returns whether two sets of ids name different titles: they carry the same type of id with different values.
    /// A title match is not trusted then, since remakes and same-named shows share titles and years.
    /// </summary>
    /// <param name="a">The first set.</param>
    /// <param name="b">The second set.</param>
    /// <returns>True when they disagree on an id.</returns>
    public static bool Conflict(IReadOnlyDictionary<string, string> a, IReadOnlyDictionary<string, string> b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);
        return _keys.Any(key => a.TryGetValue(key, out var x) && b.TryGetValue(key, out var y) && !string.Equals(x, y, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>
    /// Returns whether a request is for this title.
    /// </summary>
    /// <param name="request">The request.</param>
    /// <param name="type">The title's type.</param>
    /// <param name="ids">The title's ids.</param>
    /// <returns>True when it is.</returns>
    public static bool Matches(MediaRequest request, RequestType type, IReadOnlyDictionary<string, string> ids)
    {
        ArgumentNullException.ThrowIfNull(request);
        return request.Type == type && Overlap(request.ProviderIds, ids);
    }
}
