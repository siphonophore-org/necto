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
using Jellyfin.Plugin.Necto.Configuration.CustomPages;
using MediaBrowser.Common.Configuration;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.CustomPages;

/// <summary>
/// Keeps each store's records, bounds what pages may add to them, and applies their retention.
/// </summary>
/// <remarks>
/// Records live in the data directory rather than beside the plugin configuration because they are
/// data, not settings. Page visitors write them, they grow to the store's configured cap, and the
/// configuration must not be rewritten on every submission. The trade is that they are not captured
/// by a configuration backup the way pages and assets are, so treat a store as something to export
/// rather than something a config restore will bring back.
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
    private readonly Func<CustomPagesSettings?> _configuration;
    private readonly ILogger<StoreService> _logger;
    private readonly StoreActivity? _activity;
    private readonly TimeProvider _time;
    private readonly StoreDatabase _database;

    /// <summary>
    /// Initializes a new instance of the <see cref="StoreService"/> class.
    /// </summary>
    /// <param name="paths">Places the stores under Jellyfin's data folder.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="store">Reads the store definitions.</param>
    /// <param name="activity">Writes store entries to the activity log and Notifications.</param>
    /// <param name="time">The clock, which decides retention.</param>
    public StoreService(IApplicationPaths paths, ILogger<StoreService> logger, IConfigurationStore store, StoreActivity activity, TimeProvider time)
        : this(paths, logger, () => store.Read(static c => c.CustomPages), activity, time)
    {
        ArgumentNullException.ThrowIfNull(store);
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="StoreService"/> class over a settings source, for tests.
    /// </summary>
    /// <param name="paths">Places the stores under Jellyfin's data folder.</param>
    /// <param name="logger">Writes the server log.</param>
    /// <param name="configuration">Gives the Pages settings, or <c>null</c> when there are none.</param>
    /// <param name="activity">Writes store entries, or <c>null</c> to write none.</param>
    /// <param name="time">The clock, so retention can be tested without waiting out a day.</param>
    internal StoreService(
        IApplicationPaths paths,
        ILogger<StoreService> logger,
        Func<CustomPagesSettings?> configuration,
        StoreActivity? activity = null,
        TimeProvider? time = null)
    {
        ArgumentNullException.ThrowIfNull(paths);
        _logger = logger;
        _configuration = configuration;
        _activity = activity;
        _time = time ?? TimeProvider.System;
        var folder = Path.Combine(paths.DataPath, "necto", "pages");
        _database = new StoreDatabase(Path.Combine(folder, "stores.db"), Path.Combine(folder, "stores"), logger);
    }

    /// <inheritdoc />
    public PageStore? Find(string name)
    {
        if (!IsValidStoreName(name))
        {
            return null;
        }

        return _configuration()?.Stores?.FirstOrDefault(s =>
            s.Enabled && string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase));
    }

    /// <inheritdoc />
    public IReadOnlyList<StoreRecord> Read(PageStore store, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return Array.Empty<StoreRecord>();
        }

        lock (state.Gate)
        {
            Prepare(store, state);
            return state.Records
                .Where(r => Owns(r, owner))
                .OrderByDescending(r => r.CreatedUtc)
                .Select(r => r.Clone())
                .ToList();
        }
    }

    /// <inheritdoc />
    public StoreRecord? ReadOne(PageStore store, string id, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null || string.IsNullOrEmpty(id))
        {
            return null;
        }

        lock (state.Gate)
        {
            Prepare(store, state);
            var record = state.Records.FirstOrDefault(r =>
                string.Equals(r.Id, id, StringComparison.Ordinal) && Owns(r, owner));
            return record?.Clone();
        }
    }

    /// <inheritdoc />
    public (StoreWriteResult Result, StoreRecord? Record) Create(PageStore store, JsonNode? data, string? label, Guid userId)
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
            Prepare(store, state);

            // The caps are checked inside the gate so a burst of concurrent submissions cannot each see
            // room and then overshoot them together.
            if (state.Records.Count >= EffectiveMaxRecords(store))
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

            Notify(store, NoticeKind.Added, record.Label);
            return (StoreWriteResult.Ok, record.Clone());
        }
    }

    /// <inheritdoc />
    public (StoreWriteResult Result, StoreRecord? Record) Update(PageStore store, string id, JsonNode? data, string? label, Guid? owner)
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
            Prepare(store, state);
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
    public bool Delete(PageStore store, string id, Guid? owner)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null || string.IsNullOrEmpty(id))
        {
            return false;
        }

        lock (state.Gate)
        {
            Prepare(store, state);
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

            // The label was supplied when the record was written, so a removal names the same thing the
            // addition did without the page having to send it again.
            Notify(store, NoticeKind.Removed, record.Label);
            return true;
        }
    }

    /// <inheritdoc />
    public int Clear(PageStore store, string? userName = null)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return 0;
        }

        lock (state.Gate)
        {
            Prepare(store, state);
            var removed = state.Records;
            if (removed.Count == 0 || !Persist(state, d => d.Clear(state.Name)))
            {
                return 0;
            }

            state.Records = new List<StoreRecord>();
            state.PayloadBytes = 0;

            // A clear is a removal like any other, so a store that announces removals announces this
            // one too. It is written on its own rather than summed with the other removals, since it is
            // a single administrator action and the most consequential change a store can see.
            if (store.NotifyOnWrite && _activity is not null)
            {
                _activity.StoreCleared(store.Name, removed.Count, userName);
            }

            return removed.Count;
        }
    }

    /// <inheritdoc />
    public int Count(PageStore store)
    {
        ArgumentNullException.ThrowIfNull(store);

        var state = StateFor(store);
        if (state is null)
        {
            return 0;
        }

        lock (state.Gate)
        {
            Prepare(store, state);
            return state.Records.Count;
        }
    }

    /// <summary>
    /// Reports whether a store name is safe to use as a URL segment and a file name.
    /// </summary>
    /// <param name="name">The store name to test.</param>
    /// <returns><c>true</c> when the name matches the slug character set.</returns>
    public static bool IsValidStoreName(string? name) => PageService.IsValidSlug(name);

    /// <summary>
    /// Clamps a configured record cap into the supported range, so a hand edited configuration cannot
    /// set a store to unlimited or to a negative cap that would refuse every write.
    /// </summary>
    /// <param name="store">The store whose cap is being read.</param>
    /// <returns>The cap actually applied.</returns>
    public static int EffectiveMaxRecords(PageStore store)
    {
        ArgumentNullException.ThrowIfNull(store);
        return Math.Clamp(store.MaxRecords, 1, PageStore.RecordCeiling);
    }

    /// <summary>
    /// Applies every store's retention policy, for the scheduled task. A store nobody reads or writes
    /// would otherwise keep its records past their retention, since the sweep on access never runs.
    /// </summary>
    /// <param name="cancellationToken">Stops the sweep between stores when cancelled. A store already
    /// being swept is finished first, so no store is ever left half trimmed.</param>
    /// <returns>The number of records removed across all stores.</returns>
    /// <exception cref="OperationCanceledException">When the sweep is cancelled.</exception>
    public int SweepAll(CancellationToken cancellationToken = default)
    {
        // While Pages is off, no record is removed.
        if (_configuration() is { Enabled: false })
        {
            return 0;
        }

        var removed = 0;
        foreach (var store in _configuration()?.Stores ?? new List<PageStore>())
        {
            cancellationToken.ThrowIfCancellationRequested();
            var state = StateFor(store);
            if (state is null)
            {
                continue;
            }

            lock (state.Gate)
            {
                EnsureLoaded(state);
                removed += Sweep(store, state);
            }
        }

        return removed;
    }

    /// <summary>
    /// Returns when a record created at <paramref name="createdUtc"/> expires under a retention policy.
    /// </summary>
    /// <param name="createdUtc">When the record was created.</param>
    /// <param name="retentionDays">The retention in days, or zero to keep forever.</param>
    /// <returns>The expiry instant, or <c>null</c> when the record is kept forever.</returns>
    public static DateTime? ExpiresAt(DateTime createdUtc, int retentionDays)
        => retentionDays <= 0 ? null : createdUtc.AddDays(retentionDays);

    // Loads the records, then drops anything past the store's retention. Retention is applied on the way
    // in rather than on a timer alone, so a read never returns a record the policy has already expired
    // even if the scheduled sweep has not run since.
    private void Prepare(PageStore store, StoreState state)
    {
        EnsureLoaded(state);
        Sweep(store, state);
    }

    // Removes expired records, in memory and in the database. Returns how many were removed. When the database
    // cannot be written, they are gone from memory all the same, and are removed again at the next start.
    private int Sweep(PageStore store, StoreState state)
    {
        if (store.RetentionDays <= 0 || state.Records.Count == 0)
        {
            return 0;
        }

        var now = _time.GetUtcNow().UtcDateTime;
        var expired = state.Records.Where(r => ExpiresAt(r.CreatedUtc, store.RetentionDays) <= now).ToList();
        if (expired.Count > 0)
        {
            state.Records.RemoveAll(expired.ToHashSet().Contains);
            state.PayloadBytes = MeasureAll(state.Records);
            Persist(state, d => d.Delete(state.Name, expired.Select(r => r.Id)));
            _logger.LogDebug(
                "Pages: removed {Count} expired records from store {Store}", expired.Count, store.Name);
        }

        return expired.Count;
    }

    // Which way a record moved, for the activity log notice.
    private enum NoticeKind
    {
        Added,
        Removed
    }

    // Counts a record arriving or leaving toward the store's activity log summary. A submission form
    // under load would otherwise put one entry in the feed per submission and bury everything else in
    // it, so events are summed into one entry per outcome once the burst goes quiet.
    private void Notify(PageStore store, NoticeKind kind, string? label)
    {
        if (!store.NotifyOnWrite || _activity is null)
        {
            return;
        }

        if (kind == NoticeKind.Added)
        {
            _activity.RecordAdded(store.Name, label);
        }
        else
        {
            _activity.RecordRemoved(store.Name, label);
        }
    }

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

    private StoreState? StateFor(PageStore store)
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
            _logger.LogError(ex, "Pages: could not read store {Store}. It will answer as empty and refuse writes until its file is repaired or removed and Jellyfin is restarted", state.Name);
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
            _logger.LogError(ex, "Pages: could not write store {Store}", state.Name);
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
