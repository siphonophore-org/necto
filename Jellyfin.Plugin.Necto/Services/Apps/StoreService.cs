using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using Jellyfin.Plugin.Necto.Services.Configuration;
using MediaBrowser.Common.Configuration;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Keeps the records of every list, and bounds what people may add to them.
/// </summary>
/// <remarks>
/// Records live in the data directory rather than beside the plugin configuration because they are
/// data, not settings, and the configuration must not be rewritten each time somebody adds one. The database is in a
/// folder named pages, where custom pages kept the same records before apps did.
///
/// Every store gets its own gate and its own in memory copy of the records, so two stores never block each other's
/// reads and a submission burst reads the database once. Each change is written to <see cref="StoreDatabase"/> as
/// the one row it touches before it counts.
/// </remarks>
public sealed class StoreService : IStoreService
{
    /// <summary>The largest payload a single record may carry, measured as serialized UTF-8 bytes.</summary>
    public const int MaxRecordBytes = 64 * 1024;

    /// <summary>
    /// The most payload one store may hold in total, measured the same way as <see cref="MaxRecordBytes"/>.
    /// Every record is also held in memory, so this bounds what the store takes there as well as on disk, however high
    /// the record limit is set.
    /// </summary>
    public const long MaxStoreBytes = 64L * 1024 * 1024;

    /// <summary>The longest label kept on a record, since it is shown to administrators in the activity log.</summary>
    public const int MaxLabelLength = 200;

    // The cap is measured against compact JSON so it means the same thing as the request body limit the
    // controller applies. Measuring an indented form would reject payloads the body limit had already
    // accepted, and by a margin that varies with how deeply nested the payload happens to be.
    private static readonly JsonSerializerOptions MeasureJson = new();

    private readonly ConcurrentDictionary<string, StoreState> _states = new(StringComparer.Ordinal);
    private readonly ILogger<StoreService> _logger;
    private readonly TimeProvider _time;
    private readonly StoreDatabase _database;

    /// <summary>
    /// Initializes a new instance of the <see cref="StoreService"/> class.
    /// </summary>
    /// <param name="paths">Places the stores under Jellyfin's data folder.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="time">The clock.</param>
    public StoreService(IApplicationPaths paths, ILogger<StoreService> logger, TimeProvider? time = null)
    {
        ArgumentNullException.ThrowIfNull(paths);
        _logger = logger;
        _time = time ?? TimeProvider.System;
        var folder = Path.Combine(paths.DataPath, "necto", "pages");
        _database = new StoreDatabase(Path.Combine(folder, "stores.db"), Path.Combine(folder, "stores"), logger);
    }

    /// <inheritdoc />
    public IReadOnlyList<StoreRecord> Read(RecordStore store, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return Array.Empty<StoreRecord>();
        }

        lock (state.Gate)
        {
            EnsureLoaded(state);
            return state.Records
                .Where(r => Owns(r, owner))
                .OrderByDescending(r => r.CreatedUtc)
                .Select(r => r.Clone())
                .ToList();
        }
    }

    /// <inheritdoc />
    public (StoreWriteResult Result, StoreRecord? Record) Create(RecordStore store, JsonNode? data, string? label, Guid userId)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return (StoreWriteResult.NotFound, null);
        }

        var size = MeasureBytes(data);
        if (size > MaxRecordBytes)
        {
            return (StoreWriteResult.TooLarge, null);
        }

        lock (state.Gate)
        {
            EnsureLoaded(state);

            // The caps are checked inside the gate so a burst of concurrent submissions cannot each see
            // room and then overshoot them together.
            if (state.Records.Count >= store.MaxRecords)
            {
                return (StoreWriteResult.Full, null);
            }

            if (state.PayloadBytes + size > MaxStoreBytes)
            {
                return (StoreWriteResult.OverBudget, null);
            }

            var now = _time.GetUtcNow().UtcDateTime;
            var record = new StoreRecord
            {
                Id = Guid.NewGuid().ToString("N", CultureInfo.InvariantCulture),
                CreatedUtc = now,
                UpdatedUtc = now,
                UserId = userId == Guid.Empty ? null : userId.ToString("D", CultureInfo.InvariantCulture),
                Label = CleanLabel(label),
                Data = data?.DeepClone()
            };

            if (!Persist(state, d => d.Insert(state.Name, record)))
            {
                return (StoreWriteResult.Failed, null);
            }

            state.Records.Add(record);
            state.PayloadBytes += size;

            return (StoreWriteResult.Ok, record.Clone());
        }
    }

    /// <inheritdoc />
    public (StoreWriteResult Result, StoreRecord? Record) Update(RecordStore store, string id, JsonNode? data, string? label, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null || string.IsNullOrEmpty(id))
        {
            return (StoreWriteResult.NotFound, null);
        }

        var size = MeasureBytes(data);
        if (size > MaxRecordBytes)
        {
            return (StoreWriteResult.TooLarge, null);
        }

        lock (state.Gate)
        {
            EnsureLoaded(state);
            var record = state.Records.FirstOrDefault(r =>
                string.Equals(r.Id, id, StringComparison.Ordinal) && Owns(r, owner));
            if (record is null)
            {
                return (StoreWriteResult.NotFound, null);
            }

            // Only growth is refused, so a store already past the budget can still have its records
            // trimmed back down.
            var previousSize = MeasureBytes(record.Data);
            if (size > previousSize && state.PayloadBytes - previousSize + size > MaxStoreBytes)
            {
                return (StoreWriteResult.OverBudget, null);
            }

            // Only the payload and the update stamp move. The owner in particular is never reassigned,
            // so an administrator writing a status onto somebody's submission does not take it over and
            // strand the submitter's own view of it.
            var changed = record.Clone();
            changed.Data = data?.DeepClone();

            // A caller that sends no label is updating the payload, not renaming the record, so the
            // name an administrator already saw in the activity log survives the write.
            var incoming = CleanLabel(label);
            if (incoming is not null)
            {
                changed.Label = incoming;
            }

            changed.UpdatedUtc = _time.GetUtcNow().UtcDateTime;

            if (!Persist(state, d => d.Update(state.Name, changed)))
            {
                return (StoreWriteResult.Failed, null);
            }

            state.Records[state.Records.IndexOf(record)] = changed;
            state.PayloadBytes += size - previousSize;
            return (StoreWriteResult.Ok, changed.Clone());
        }
    }

    /// <inheritdoc />
    public bool Delete(RecordStore store, string id, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null || string.IsNullOrEmpty(id))
        {
            return false;
        }

        lock (state.Gate)
        {
            EnsureLoaded(state);
            var record = state.Records.FirstOrDefault(r =>
                string.Equals(r.Id, id, StringComparison.Ordinal) && Owns(r, owner));
            if (record is null)
            {
                return false;
            }

            if (!Persist(state, d => d.Delete(state.Name, new[] { record.Id })))
            {
                return false;
            }

            state.Records.Remove(record);
            state.PayloadBytes -= MeasureBytes(record.Data);
            return true;
        }
    }

    /// <inheritdoc />
    public int Clear(RecordStore store)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return 0;
        }

        lock (state.Gate)
        {
            EnsureLoaded(state);
            var removed = state.Records;
            if (removed.Count == 0 || !Persist(state, d => d.Clear(state.Name)))
            {
                return 0;
            }

            state.Records = new List<StoreRecord>();
            state.PayloadBytes = 0;

            return removed.Count;
        }
    }

    /// <summary>
    /// Reports whether a store name is safe to use as a URL segment and a file name.
    /// </summary>
    /// <param name="name">The store name to test.</param>
    /// <returns><c>true</c> when the name matches the slug character set.</returns>
    public static bool IsValidStoreName(string? name) => !string.IsNullOrEmpty(name) && name.All(static c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    /// <summary>
    /// Normalizes a caller supplied label. It is shown to administrators in the activity log, so control
    /// characters are flattened and the length is capped rather than letting a page write a wall of text
    /// or a line break into the feed.
    /// </summary>
    /// <param name="label">The raw label.</param>
    /// <returns>The cleaned label, or <c>null</c> when there was nothing usable in it.</returns>
    public static string? CleanLabel(string? label)
    {
        if (string.IsNullOrWhiteSpace(label))
        {
            return null;
        }

        var builder = new StringBuilder(Math.Min(label.Length, MaxLabelLength));
        foreach (var c in label)
        {
            if (builder.Length >= MaxLabelLength)
            {
                break;
            }

            builder.Append(char.IsControl(c) ? ' ' : c);
        }

        var cleaned = builder.ToString().Trim();
        return cleaned.Length == 0 ? null : cleaned;
    }

    private static bool Owns(StoreRecord record, Guid? owner)
    {
        if (owner is null)
        {
            return true;
        }

        // An unowned record belongs to nobody, so no scoped caller ever matches it.
        return record.UserId is not null
            && Guid.TryParse(record.UserId, out var parsed)
            && parsed == owner.Value;
    }

    // The compact serialized size of a payload, which is what both the record cap and the store budget
    // are measured in.
    private static long MeasureBytes(JsonNode? data)
        => data is null ? 0 : JsonSerializer.SerializeToUtf8Bytes(data, MeasureJson).Length;

    private static long MeasureAll(List<StoreRecord> records)
    {
        long total = 0;
        foreach (var record in records)
        {
            total += MeasureBytes(record.Data);
        }

        return total;
    }

    private StoreState? StateFor(RecordStore store)
    {
        if (!IsValidStoreName(store.Name))
        {
            return null;
        }

        var key = store.Name.ToLowerInvariant();
        return _states.GetOrAdd(key, static k => new StoreState(k));
    }

    private void EnsureLoaded(StoreState state)
    {
        if (state.Loaded)
        {
            return;
        }

        try
        {
            state.Records = _database.Load(state.Name);
            state.PayloadBytes = MeasureAll(state.Records);
        }
        catch (Exception ex) when (ex is SqliteException or IOException or JsonException or UnauthorizedAccessException or NotSupportedException or FormatException)
        {
            // Starting empty would put new records over ones nobody can see, so refuse to load instead: the store
            // answers as empty this run and the unreadable file is left untouched for an administrator to look at.
            _logger.LogError(ex, "Apps: could not read list {Store}. It will answer as empty and refuse writes until its file is repaired or removed and Jellyfin is restarted", state.Name);
            state.Records = new List<StoreRecord>();
            state.Readable = false;
        }

        state.Loaded = true;
    }

    private bool Persist(StoreState state, Action<StoreDatabase> write)
    {
        if (!state.Readable)
        {
            return false;
        }

        try
        {
            write(_database);
            return true;
        }
        catch (Exception ex) when (ex is SqliteException or IOException or UnauthorizedAccessException or NotSupportedException or ArgumentException)
        {
            _logger.LogError(ex, "Apps: could not write list {Store}", state.Name);
            return false;
        }
    }

    // One store's gate and in memory records. Held for the process lifetime, keyed by the normalized store name, so
    // renaming a store in configuration simply routes to different rows.
    private sealed class StoreState
    {
        public StoreState(string name)
        {
            Name = name;
        }

        public object Gate { get; } = new object();

        public string Name { get; }

        public List<StoreRecord> Records { get; set; } = new();

        public bool Loaded { get; set; }

        // The summed payload size of Records, kept in step with every change so the store budget can be
        // checked without re-measuring every record on each write.
        public long PayloadBytes { get; set; }

        // Cleared when what is on disk exists but could not be read. Every write is refused until it is fixed or removed.
        public bool Readable { get; set; } = true;
    }
}
