using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

/// <summary>
/// Which devices count as new, across restarts and once the list is full.
/// </summary>
public sealed class KnownDevicesTests : IDisposable
{
    private readonly TempFolder _folder = new();

    public void Dispose() => _folder.Dispose();

    /// <summary>
    /// The first time ever, the devices connected then are known already.
    /// True: only a device that connects later is new.
    /// False: a fresh install would announce every device in the house.
    /// </summary>
    [Fact]
    public void Add_FirstTimeEver_TakesTheConnectedAsKnown()
    {
        using var devices = Create();

        Assert.False(devices.Add("tv", () => new[] { "tv", "phone", null }));
        Assert.False(devices.Add("phone", None));
        Assert.True(devices.Add("tablet", None));
        Assert.False(devices.Add("tablet", None));
        Assert.False(devices.Add(string.Empty, None));
    }

    /// <summary>
    /// A device stays known after a restart.
    /// True: a restart announces nothing.
    /// False: every device would be new again.
    /// </summary>
    [Fact]
    public void Add_AfterARestart_StaysKnown()
    {
        using (var before = Create())
        {
            before.Add("tv", None);
            before.Add("phone", None);
        }

        using var devices = Create();

        Assert.False(devices.Add("tv", None));
        Assert.False(devices.Add("phone", None));
        Assert.True(devices.Add("tablet", None));
    }

    /// <summary>
    /// Full, the list lets go of the device away longest, and keeps the rest, across a restart too.
    /// True: one more device costs the memory of one.
    /// False: every device would be forgotten, and announced as new when it next connects.
    /// </summary>
    [Fact]
    public void Add_Full_ForgetsTheOneAwayLongest()
    {
        using (var before = Create(3))
        {
            before.Add("a", None);
            before.Add("b", None);
            before.Add("c", None);

            // Seen again, so b is away longest.
            Assert.False(before.Add("a", None));
            Assert.True(before.Add("d", None));
        }

        using var devices = Create(3);
        Assert.False(devices.Add("a", None));
        Assert.False(devices.Add("c", None));
        Assert.False(devices.Add("d", None));
        Assert.True(devices.Add("b", None));
    }

    private static string?[] None() => Array.Empty<string?>();

    private KnownDevices Create(int capacity = KnownDevices.Capacity) => new(_folder.File("devices.json"), NullLogger.Instance, capacity);
}
