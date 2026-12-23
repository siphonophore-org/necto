using System;
using System.IO;
using System.Threading;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services;

/// <summary>
/// Writes a file a moment after it is asked to, off the caller's thread, so a burst of changes is one write.
/// </summary>
public sealed class DelayedSave : IDisposable
{
    /// <summary>How long a change waits to be written.</summary>
    public static readonly TimeSpan Delay = TimeSpan.FromSeconds(2);

    private readonly Action _save;
    private readonly ILogger? _logger;
    private readonly ITimer _timer;
    private readonly object _lock = new();

    // Held for the write itself, so two never overlap and a flush returns with the file written.
    private readonly object _saveLock = new();
    private bool _pending;
    private bool _disposed;

    /// <summary>
    /// Initializes a new instance of the <see cref="DelayedSave"/> class.
    /// </summary>
    /// <param name="save">Writes the file as it is at that moment. Runs on another thread, one at a time.</param>
    /// <param name="logger">The logger, for a write that fails.</param>
    /// <param name="time">The clock, or <c>null</c> for the system's.</param>
    public DelayedSave(Action save, ILogger? logger, TimeProvider? time = null)
    {
        _save = save ?? throw new ArgumentNullException(nameof(save));
        _logger = logger;
        _timer = (time ?? TimeProvider.System).CreateTimer(_ => Flush(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
    }

    /// <summary>
    /// Asks for a write. Changes made before it happens are part of it. After <see cref="Dispose"/> it is written at once.
    /// </summary>
    public void Soon()
    {
        lock (_lock)
        {
            if (_pending)
            {
                return;
            }

            _pending = true;
            if (!_disposed)
            {
                _timer.Change(Delay, Timeout.InfiniteTimeSpan);
                return;
            }
        }

        Flush();
    }

    /// <summary>
    /// Writes a change that is waiting, now. Does nothing when none is.
    /// </summary>
    public void Flush()
    {
        lock (_saveLock)
        {
            lock (_lock)
            {
                if (!_pending)
                {
                    return;
                }

                _pending = false;
            }

            // A timer thread ends the whole server on an exception nothing catches.
            try
            {
                _save();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                _logger?.LogWarning(ex, "A delayed write failed, and is tried again with the next change");
            }
            catch (Exception ex)
            {
                _logger?.LogError(ex, "A delayed write failed");
            }
        }
    }

    /// <summary>
    /// Writes a change that is waiting, and stops the timer.
    /// </summary>
    public void Dispose()
    {
        lock (_lock)
        {
            _disposed = true;
            _timer.Dispose();
        }

        Flush();
    }
}
