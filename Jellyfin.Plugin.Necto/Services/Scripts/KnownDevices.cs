using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Remembers every device that has connected, in a file, so a script can run for one never seen before. Full, it
/// forgets the device that has been away longest. The file is written a moment after a change, off the event's thread.
/// </summary>
public sealed class KnownDevices : IDisposable
{
    /// <summary>The most devices remembered.</summary>
    public const int Capacity = 20_000;

    private readonly JsonFileStore<DeviceState> _store;
    private readonly DelayedSave _saving;
    private readonly int _capacity;
    private readonly object _lock = new();

    // The device seen longest ago is first.
    private readonly LinkedList<string> _order = new();
    private readonly Dictionary<string, LinkedListNode<string>> _known = new(StringComparer.Ordinal);
    private bool _loaded;

    /// <summary>
    /// Initializes a new instance of the <see cref="KnownDevices"/> class.
    /// </summary>
    /// <param name="path">The file.</param>
    /// <param name="logger">The logger.</param>
    /// <param name="capacity">The most devices remembered.</param>
    public KnownDevices(string path, ILogger logger, int capacity = Capacity)
    {
        _store = new JsonFileStore<DeviceState>(path, logger);
        _saving = new DelayedSave(Save, logger);
        _capacity = capacity;
    }

    /// <summary>
    /// Remembers a device that connected. The first time ever, the devices connected at that moment are taken as
    /// already known.
    /// </summary>
    /// <param name="deviceId">The device's ID.</param>
    /// <param name="connected">Gives the IDs of the devices connected right now.</param>
    /// <returns>True when the device was never seen before.</returns>
    public bool Add(string? deviceId, Func<IEnumerable<string?>> connected)
    {
        ArgumentNullException.ThrowIfNull(connected);
        if (string.IsNullOrEmpty(deviceId))
        {
            return false;
        }

        lock (_lock)
        {
            var seeded = true;
            if (!_loaded)
            {
                var stored = _store.Load();
                seeded = stored.Seeded;
                foreach (var id in seeded ? stored.DeviceIds : stored.DeviceIds.Concat(connected()))
                {
                    if (!string.IsNullOrEmpty(id))
                    {
                        Remember(id);
                    }
                }

                _loaded = true;
            }

            var added = Remember(deviceId);
            if (added || !seeded)
            {
                _saving.Soon();
            }

            return added && seeded;
        }
    }

    /// <inheritdoc />
    public void Dispose() => _saving.Dispose();

    private bool Remember(string deviceId)
    {
        if (_known.TryGetValue(deviceId, out var node))
        {
            _order.Remove(node);
            _order.AddLast(node);
            return false;
        }

        while (_known.Count >= _capacity)
        {
            _known.Remove(_order.First!.Value);
            _order.RemoveFirst();
        }

        _known[deviceId] = _order.AddLast(deviceId);
        return true;
    }

    private void Save()
    {
        List<string> ids;
        lock (_lock)
        {
            ids = _order.ToList();
        }

        _store.Save(new DeviceState { Seeded = true, DeviceIds = ids });
    }
}
