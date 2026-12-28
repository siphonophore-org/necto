using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.Dto;
using MediaBrowser.Model.Session;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// An app the phone ended never says that playback stopped, so the server ends it at the place it heard last.
/// </summary>
public sealed class PlaybackWatcherTests : IDisposable
{
    private static readonly DateTimeOffset Now = new(2026, 6, 15, 12, 0, 0, TimeSpan.Zero);

    private readonly string _folder = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName());
    private readonly List<SessionInfo> _sessions = [];
    private readonly List<PlaybackStopInfo> _stopped = [];

    /// <inheritdoc />
    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private Task<int> Run()
    {
        var store = new AppStore(_folder, NullLogger<AppStore>.Instance, TimeProvider.System);
        Assert.NotNull(store.Save(AppRulesTests.App("audiobooks") with { Name = "Audiobooks" }, new AppIcons(AppStoreTests.Png()), out _));
        var (manager, stub) = InterfaceStub.Create<ISessionManager>();
        stub.Answer("get_Sessions", _ => _sessions);
        stub.Answer("OnPlaybackStopped", args =>
        {
            _stopped.Add((PlaybackStopInfo)args[0]!);
            return Task.CompletedTask;
        });
        return new PlaybackWatcher(store, manager, NullLogger<PlaybackWatcher>.Instance, new FixedTime(Now)).EndSilentAsync();
    }

    private SessionInfo Playing(string client, string device, int secondsAgo, bool paused = false)
    {
        var session = new SessionInfo(null!, NullLogger.Instance)
        {
            Id = Guid.NewGuid().ToString("N"),
            Client = client,
            DeviceName = device,
            NowPlayingItem = new BaseItemDto { Id = Guid.NewGuid(), Name = "Glass Harbor" },
            PlayState = new PlayerStateInfo { IsPaused = paused, PositionTicks = 500 },
            LastPlaybackCheckIn = Now.UtcDateTime.AddSeconds(-secondsAgo)
        };
        _sessions.Add(session);
        return session;
    }

    /// <summary>
    /// True: a book on a phone that ended the app stops playing on the server.
    /// False: the dashboard shows it playing, and its place moves on without the listener.
    /// </summary>
    /// <returns>A task.</returns>
    [Fact]
    public async Task SilentApp_IsEnded()
    {
        var silent = Playing("Audiobooks", "Audiobooks on iPhone", 100);
        Assert.Equal(1, await Run());
        var stop = Assert.Single(_stopped);
        Assert.Equal(silent.Id, stop.SessionId);
        Assert.Equal(silent.NowPlayingItem.Id, stop.ItemId);
    }

    /// <summary>
    /// True: an app that still checks in, one that is paused, and another client are left alone.
    /// False: a listener is cut off, or Necto ends the playback of a client it knows nothing about.
    /// </summary>
    /// <returns>A task.</returns>
    [Fact]
    public async Task Others_AreLeftAlone()
    {
        Playing("Audiobooks", "Audiobooks on iPhone", 40);
        Playing("Audiobooks", "Audiobooks on Android", 400, paused: true);
        Playing("Jellyfin Web", "Firefox", 400);
        Playing("Audiobooks", "Living room", 400);
        Assert.Equal(0, await Run());
        Assert.Empty(_stopped);
    }
}
