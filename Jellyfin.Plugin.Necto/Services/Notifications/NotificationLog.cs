using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// Keeps the sends for the send log in Troubleshooting, newest first, in a file beside the plugin's settings, so they last
/// across restarts. Each send is kept for the days the Notifications settings give, and at most
/// <see cref="Capacity"/> sends are kept.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class NotificationLog : IDisposable
{
    /// <summary>The most entries kept, whatever their age.</summary>
    public const int Capacity = 5000;

    /// <summary>The file the sends are kept in, in the plugin configurations folder.</summary>
    public const string FileName = "Jellyfin.Plugin.Necto.SendLog.json";

    private readonly JsonFileStore<List<NotificationLogEntry>>? _file;
    private readonly DelayedSave? _saving;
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
        _saving = _file is null ? null : new DelayedSave(Save, logger);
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
            _saving?.Soon();
        }
    }

    /// <summary>
    /// Marks the sends whose held messages an app shows as sent.
    /// </summary>
    /// <param name="ids">The messages' ids.</param>
    public void MarkShown(IReadOnlySet<Guid> ids)
        => Mark(ids, NotificationSendStatus.Sent, StolonTranslations.Get(TranslationKeys.NotificationsResultShown, null));

    /// <summary>
    /// Marks the send of a message that is held again, such as one an app could not show, as waiting.
    /// </summary>
    /// <param name="id">The message's id.</param>
    public void MarkWaiting(Guid id)
        => Mark(new HashSet<Guid> { id }, NotificationSendStatus.Waiting, Left(1));

    private void Mark(IReadOnlySet<Guid> ids, NotificationSendStatus status, string message)
    {
        ArgumentNullException.ThrowIfNull(ids);
        lock (_lock)
        {
            var entries = Entries();
            var changed = false;
            for (var i = 0; i < entries.Count; i++)
            {
                if (entries[i].Held is { } held && held.Any(ids.Contains))
                {
                    entries[i] = entries[i] with { Status = status, Message = message };
                    changed = true;
                }
            }

            if (changed)
            {
                _saving?.Soon();
            }
        }
    }

    /// <summary>
    /// Lists the entries kept, newest first, each with what became of it.
    /// </summary>
    /// <param name="waiting">The messages that wait for an app.</param>
    /// <returns>The entries, each with a status.</returns>
    public IReadOnlyList<NotificationLogEntry> List(IReadOnlyList<NotifyHeldMessage> waiting)
    {
        ArgumentNullException.ThrowIfNull(waiting);
        var ids = waiting.Select(m => m.Id).ToHashSet();
        return List().Select(e => Resolve(e, waiting, ids)).ToList();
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
                _saving?.Soon();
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
        int count;
        lock (_lock)
        {
            var entries = Entries();
            count = entries.Count;
            entries.Clear();
            _saving?.Soon();
        }

        // Asked for by an administrator, so the file is empty by the time they are answered.
        _saving?.Flush();
        return count;
    }

    /// <summary>
    /// Writes the entries that wait to be written now.
    /// </summary>
    public void Flush() => _saving?.Flush();

    /// <inheritdoc />
    public void Dispose() => _saving?.Dispose();

    // Writes a copy, so a send never waits for the disk.
    private void Save()
    {
        List<NotificationLogEntry> entries;
        lock (_lock)
        {
            entries = Entries().ToList();
        }

        _file!.Save(entries);
    }

    // Says what became of a send now. A held message is waiting while it is in the store, and one that left it without
    // being shown was dropped.
    private static NotificationLogEntry Resolve(NotificationLogEntry entry, IReadOnlyList<NotifyHeldMessage> waiting, HashSet<Guid> ids)
    {
        var left = entry.Status is null && entry.Ok ? waiting.Count(m => Matches(entry, m)) : (entry.Held ?? Array.Empty<Guid>()).Count(ids.Contains);
        if (left > 0)
        {
            // A send that reached someone says how many of its messages still wait.
            return entry with
            {
                Status = NotificationSendStatus.Waiting,
                Message = entry.Status == NotificationSendStatus.Waiting ? entry.Message : (entry.Message + " " + Left(left)).Trim()
            };
        }

        return entry.Status switch
        {
            null => entry with { Status = entry.Ok ? NotificationSendStatus.Sent : NotificationSendStatus.Failed },
            NotificationSendStatus.Waiting => entry with { Status = NotificationSendStatus.Skipped, Message = StolonTranslations.Get(TranslationKeys.NotificationsResultDropped, null) },
            _ => entry
        };
    }

    // Says how many messages wait for an app.
    private static string Left(int count)
        => count == 1
            ? StolonTranslations.Get(TranslationKeys.NotificationsResultWaitingOne, null)
            : string.Format(CultureInfo.InvariantCulture, StolonTranslations.Get(TranslationKeys.NotificationsResultWaitingMany, null), count);

    // Finds a held message's send by its channel, its title, and its time, for an entry that holds no ids.
    private static bool Matches(NotificationLogEntry entry, NotifyHeldMessage message)
        => (entry.Channel == StolonTranslations.Get(TranslationKeys.NotificationsChannelApps, null) || entry.Channel == StolonTranslations.Get(TranslationKeys.LabelAdministrators, null))
            && string.Equals(entry.Title, message.Header, StringComparison.Ordinal)
            && entry.Time >= message.CreatedUtc
            && entry.Time - message.CreatedUtc < TimeSpan.FromMinutes(1);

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
