using System;
using System.Collections.Concurrent;
using System.Linq;
using Microsoft.Extensions.DependencyInjection;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Remembers which device each Quick Connect code was made for, since Jellyfin gives no way to look a code up.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class QuickConnectCodes
{
    /// <summary>How long Jellyfin keeps a code.</summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    private readonly ConcurrentDictionary<string, (AskingDevice Device, DateTime ExpiresUtc)> _codes = new(StringComparer.Ordinal);
    private readonly TimeProvider _time;

    /// <summary>
    /// Initializes a new instance of the <see cref="QuickConnectCodes"/> class.
    /// </summary>
    /// <param name="time">The clock, or <c>null</c> for the system's.</param>
    public QuickConnectCodes(TimeProvider? time = null) => _time = time ?? TimeProvider.System;

    /// <summary>
    /// Remembers the device a code was made for.
    /// </summary>
    /// <param name="code">The code.</param>
    /// <param name="device">The device.</param>
    public void Remember(string code, AskingDevice device)
    {
        ArgumentException.ThrowIfNullOrEmpty(code);
        ArgumentNullException.ThrowIfNull(device);
        var now = _time.GetUtcNow().UtcDateTime;
        foreach (var old in _codes.Where(c => c.Value.ExpiresUtc <= now).Select(c => c.Key))
        {
            _codes.TryRemove(old, out _);
        }

        _codes[code] = (device, now + Lifetime);
    }

    /// <summary>
    /// Finds the device a code was made for.
    /// </summary>
    /// <param name="code">The code.</param>
    /// <returns>The device and when the code ends, or <c>null</c> for a code that ended or was never made.</returns>
    public (AskingDevice Device, DateTime ExpiresUtc)? Find(string? code)
        => code is not null && _codes.TryGetValue(code, out var found) && found.ExpiresUtc > _time.GetUtcNow().UtcDateTime ? found : null;
}
