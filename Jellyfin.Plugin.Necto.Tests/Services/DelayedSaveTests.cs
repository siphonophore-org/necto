using System;
using System.IO;
using Jellyfin.Plugin.Necto.Services;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services;

/// <summary>
/// A burst of changes is one write, a moment later, and nothing asked for is lost when the server stops.
/// </summary>
public sealed class DelayedSaveTests
{
    private readonly ManualClock _clock = new(new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero));
    private int _saves;

    /// <summary>
    /// Changes close together are written once, and a later one is written again.
    /// True: a hundred sends cost one write.
    /// False: each send would write the whole file.
    /// </summary>
    [Fact]
    public void Soon_ManyTimes_SavesOncePerDelay()
    {
        using var saving = new DelayedSave(() => _saves++, null, _clock);
        for (var i = 0; i < 100; i++)
        {
            saving.Soon();
        }

        Assert.Equal(0, _saves);
        _clock.Advance(DelayedSave.Delay);
        Assert.Equal(1, _saves);

        _clock.Advance(DelayedSave.Delay);
        Assert.Equal(1, _saves);

        saving.Soon();
        _clock.Advance(DelayedSave.Delay);
        Assert.Equal(2, _saves);
    }

    /// <summary>
    /// Disposing writes what waits, and a change after that is written at once.
    /// True: a restart loses nothing.
    /// False: the last changes before a restart would be gone.
    /// </summary>
    [Fact]
    public void Dispose_WithAChangeWaiting_SavesIt()
    {
        var saving = new DelayedSave(() => _saves++, null, _clock);
        saving.Soon();
        saving.Dispose();
        Assert.Equal(1, _saves);

        saving.Soon();
        Assert.Equal(2, _saves);
    }

    /// <summary>
    /// A write that fails is logged, and the next change is written.
    /// True: a full disk costs a warning.
    /// False: the exception would end the server from a timer thread, or stop every later write.
    /// </summary>
    [Fact]
    public void Soon_SaveFails_IsLoggedAndTriedAgain()
    {
        var logger = new RecordingLogger<DelayedSaveTests>();
        using var saving = new DelayedSave(() => { if (_saves++ == 0) { throw new IOException("full"); } }, logger, _clock);
        saving.Soon();
        _clock.Advance(DelayedSave.Delay);
        Assert.Equal(LogLevel.Warning, Assert.Single(logger.Entries).Level);

        saving.Soon();
        _clock.Advance(DelayedSave.Delay);
        Assert.Equal(2, _saves);
    }
}
