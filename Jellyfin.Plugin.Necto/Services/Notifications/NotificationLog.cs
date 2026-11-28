using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// Keeps the sends for the send log in Settings, newest first, in a file beside the plugin's settings, so they last
/// across restarts. Each send is kept for the days the Notifications settings give, and at most
/// <see cref="Capacity"/> sends are kept.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class NotificationLog
{
    /// <summary>The most entries kept, whatever their age.</summary>
    public const int Capacity = 5000;

    /// <summary>The file the sends are kept in, in the plugin configurations folder.</summary>
    public const string FileName = "Jellyfin.Plugin.Necto.SendLog.json";

    private readonly JsonFileStore<List<NotificationLogEntry>>? _file;
    private readonly Func<int> _days;
    private readonly object _lock = new();
    private List<NotificationLogEntry>? _entries;

    /// <summary>
    /// Initializes a new instance of the <see cref="NotificationLog"/> class kept in memory only, for 30 days.
    /// </summary>
    internal NotificationLog()
        : this(null, () => 30, null)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="NotificationLog"/> class kept in the plugin configurations folder.
    /// </summary>
    /// <param name="paths">Gives the folder the file is kept in.</param>
    /// <param name="logger">Writes the server log.</param>
    public NotificationLog(IApplicationPaths paths, ILogger<NotificationLog> logger)
        : this(
            Path.Join((paths ?? throw new ArgumentNullException(nameof(paths))).PluginConfigurationsPath, FileName),
            () => Plugin.Instance?.ReadConfiguration(c => c.Notifications.LogDays) ?? 30,
            logger)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="NotificationLog"/> class at a path.
    /// </summary>
    /// <param name="path">The file, or null to keep the sends in memory only.</param>
    /// <param name="days">Gives how many days each send is kept.</param>
    /// <param name="logger">Writes the server log, or null.</param>
    internal NotificationLog(string? path, Func<int> days, ILogger? logger)
    {
        _file = path is null ? null : new JsonFileStore<List<NotificationLogEntry>>(path, logger);
        _days = days ?? throw new ArgumentNullException(nameof(days));
    }

    /// <summary>
    /// Adds an entry, dropping the sends older than the kept days and the oldest past <see cref="Capacity"/>.
    /// </summary>
    /// <param name="entry">The entry.</param>
    public void Add(NotificationLogEntry entry)
    {
        ArgumentNullException.ThrowIfNull(entry);
        lock (_lock)
        {
            var entries = Entries();
            entries.Insert(0, entry);
            Prune(entries);
            _file?.Save(entries);
        }
    }

    /// <summary>
    /// Lists the entries kept, newest first.
    /// </summary>
    /// <returns>A copy of the entries.</returns>
    public IReadOnlyList<NotificationLogEntry> List()
    {
        lock (_lock)
        {
            var entries = Entries();
            if (Prune(entries))
            {
                _file?.Save(entries);
            }

            return entries.ToList();
        }
    }

    /// <summary>
    /// Drops every entry.
    /// </summary>
    /// <returns>How many were dropped.</returns>
    public int Clear()
    {
        lock (_lock)
        {
            var entries = Entries();
            var count = entries.Count;
            entries.Clear();
            _file?.Save(entries);
            return count;
        }
    }

    // The entries, read from the file the first time.
    private List<NotificationLogEntry> Entries()
    {
        _entries ??= (_file?.Load() ?? new List<NotificationLogEntry>()).Where(e => e is not null).OrderByDescending(e => e.Time).ToList();
        return _entries;
    }

    // Drops what is older than the kept days or past the capacity, and says whether anything went.
    private bool Prune(List<NotificationLogEntry> entries)
    {
        var before = entries.Count;
        var cutoff = DateTime.UtcNow.AddDays(-Math.Max(1, _days()));
        entries.RemoveAll(e => e.Time < cutoff);
        if (entries.Count > Capacity)
        {
            entries.RemoveRange(Capacity, entries.Count - Capacity);
        }

        return entries.Count != before;
    }
}
