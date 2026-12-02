using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// Stolon's held message store with the send log beside it, so a send that waits for an app is marked sent once an app
/// shows it.
/// </summary>
public sealed class HeldMessages : INotifyHeldStore
{
    private static readonly AsyncLocal<List<Guid>?> _collected = new();

    private readonly JsonNotifyHeldStore _store;
    private readonly JsonFileStore<List<NotifyHeldMessage>> _file;
    private readonly NotificationLog _log;

    /// <summary>
    /// Initializes a new instance of the <see cref="HeldMessages"/> class.
    /// </summary>
    /// <param name="store">Keeps the messages.</param>
    /// <param name="path">The file the store keeps them in, read to list them.</param>
    /// <param name="log">The send log.</param>
    /// <param name="logger">Writes the server log, or <c>null</c>.</param>
    public HeldMessages(JsonNotifyHeldStore store, string path, NotificationLog log, ILogger? logger = null)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _log = log ?? throw new ArgumentNullException(nameof(log));
        _file = new JsonFileStore<List<NotifyHeldMessage>>(path, logger);
    }

    /// <summary>
    /// Starts collecting the ids of the messages the calling async method holds.
    /// </summary>
    /// <returns>The ids, filled as messages are held.</returns>
    public static IReadOnlyList<Guid> Collect()
    {
        var ids = new List<Guid>();
        _collected.Value = ids;
        return ids;
    }

    /// <inheritdoc />
    public void Hold(NotifyHeldMessage message)
    {
        ArgumentNullException.ThrowIfNull(message);
        _store.Hold(message);
        _log.MarkWaiting(message.Id);
        _collected.Value?.Add(message.Id);
    }

    /// <inheritdoc />
    public IReadOnlyList<NotifyHeldMessage> Take(Guid userId)
    {
        var taken = _store.Take(userId);
        _log.MarkShown(taken.Select(m => m.Id).ToHashSet());
        return taken;
    }

    /// <inheritdoc />
    public bool IsStillDue(NotifyHeldMessage message) => _store.IsStillDue(message);

    /// <summary>
    /// Lists every message that waits for an app.
    /// </summary>
    /// <returns>The messages.</returns>
    public IReadOnlyList<NotifyHeldMessage> List() => _file.Load();

    /// <summary>
    /// Drops every waiting message.
    /// </summary>
    /// <returns>How many were dropped.</returns>
    public int Clear() => _store.Clear();
}
