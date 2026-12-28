using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Keeps where each listener is in each book, in one file for each listener.
/// </summary>
public sealed class PlaceStore
{
    /// <summary>The most books a listener's file holds. The ones not played for longest go first.</summary>
    internal const int MostPlaces = 5000;

    private const double SlowestSpeed = 0.5;
    private const double FastestSpeed = 3;

    private readonly ConcurrentDictionary<Guid, JsonFileStore<PlaceFile>> _files = new();
    private readonly string _folder;
    private readonly ILogger<PlaceStore> _logger;
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="PlaceStore"/> class.
    /// </summary>
    /// <param name="folder">The folder that holds a file for each listener.</param>
    /// <param name="logger">Reports a file that cannot be read.</param>
    /// <param name="time">The clock, which a place can never be ahead of.</param>
    public PlaceStore(string folder, ILogger<PlaceStore> logger, TimeProvider time)
    {
        _folder = folder;
        _logger = logger;
        _time = time;
    }

    /// <summary>
    /// Reads every place of a listener.
    /// </summary>
    /// <param name="userId">The listener.</param>
    /// <returns>Their places, by book.</returns>
    public IReadOnlyDictionary<Guid, Place> Get(Guid userId) => FileOf(userId).Load().Places;

    /// <summary>
    /// Saves a place unless a later one is already kept.
    /// </summary>
    /// <param name="userId">The listener.</param>
    /// <param name="bookId">The book.</param>
    /// <param name="place">Where they are.</param>
    /// <param name="length">The book's length, which the place is kept inside.</param>
    /// <returns>The place that is kept, which is the later of the two.</returns>
    public Place Save(Guid userId, Guid bookId, Place place, long length)
    {
        ArgumentNullException.ThrowIfNull(place);
        var now = _time.GetUtcNow().UtcDateTime;
        var at = UtcTime.AsUtc(place.At);
        var speed = double.IsFinite(place.Speed) ? Math.Clamp(place.Speed, SlowestSpeed, FastestSpeed) : 1;
        var incoming = place with
        {
            At = at > now ? now : at,
            Position = Math.Clamp(place.Position, 0, Math.Max(length, 0)),
            Speed = speed
        };

        var kept = incoming;
        FileOf(userId).UpdateIf(file =>
        {
            if (file.Places.TryGetValue(bookId, out var stored) && stored.At > incoming.At)
            {
                kept = stored;
                return false;
            }

            file.Places[bookId] = incoming;
            foreach (var old in file.Places.OrderByDescending(p => p.Value.At).Skip(MostPlaces).Select(p => p.Key).ToList())
            {
                file.Places.Remove(old);
            }

            return true;
        });

        return kept;
    }

    private JsonFileStore<PlaceFile> FileOf(Guid userId)
        => _files.GetOrAdd(userId, id => new JsonFileStore<PlaceFile>(Path.Combine(_folder, id.ToString("N") + ".json"), _logger));
}
