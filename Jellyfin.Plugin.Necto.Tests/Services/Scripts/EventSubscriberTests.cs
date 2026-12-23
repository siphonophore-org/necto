using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Collections;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Devices;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.LiveTv;
using MediaBrowser.Controller.Lyrics;
using MediaBrowser.Controller.Providers;
using MediaBrowser.Controller.Session;
using MediaBrowser.Controller.Subtitles;
using MediaBrowser.Model.Activity;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

/// <summary>
/// Jellyfin's events are followed only while Scripts is on. The switch lives in the loaded plugin's settings, so it
/// runs on its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class EventSubscriberTests : IDisposable
{
    private readonly TempFolder _folder = new();
    private readonly TestServices _services = new();
    private readonly Plugin _plugin = TestPlugin.CreateWithSettings();
    private readonly List<InterfaceStub> _stubs = new();
    private readonly EventSubscriber _subscriber;

    public EventSubscriberTests()
    {
        _subscriber = new EventSubscriber(
            Stub<ISessionManager>(),
            Stub<ILibraryManager>(),
            Stub<ITaskManager>(),
            Stub<IUserDataManager>(),
            Stub<IUserManager>(),
            Stub<ICollectionManager>(),
            Stub<ISubtitleManager>(),
            Stub<IHostApplicationLifetime>(),
            Stub<IProviderManager>(),
            Stub<ILyricManager>(),
            Stub<ILiveTvManager>(),
            Stub<IDeviceManager>(),
            Stub<IActivityManager>(),
            Stub<IServerConfigurationManager>(),
            Stub<INetworkManager>(),
            new ScriptPaths(InterfaceStub.Of<IApplicationPaths>(("get_PluginConfigurationsPath", _ => _folder.Path), ("get_DataPath", _ => _folder.Path), ("get_ConfigurationDirectoryPath", _ => _folder.Path))),
            _services.Builder,
            new ScriptDispatcher(_services.Runner, TimeProvider.System),
            NullLogger<EventSubscriber>.Instance);
    }

    public void Dispose()
    {
        _subscriber.Dispose();
        _services.Dispose();
        Save(true);
        _folder.Dispose();
    }

    /// <summary>
    /// With Scripts off, only connecting devices and finished tasks are followed, and stopping lets go of them.
    /// True: a server without scripts does no work on Jellyfin's scans and playback.
    /// False: every event would still run the plugin's code.
    /// </summary>
    [Fact]
    public async Task StartAsync_ScriptsOff_FollowsDevicesAndTasksOnly()
    {
        Save(false);

        await _subscriber.StartAsync(CancellationToken.None);
        Assert.Equal(new[] { "SessionStarted", "TaskCompleted" }, Followed());

        await _subscriber.StopAsync(CancellationToken.None);
        Assert.Empty(Followed());
    }

    /// <summary>
    /// Saving the switch follows the events or lets them go, each once.
    /// True: Scripts works as soon as it is turned on, and costs nothing once off.
    /// False: a restart would be needed, or a script would run twice for one event.
    /// </summary>
    [Fact]
    public async Task Switch_Saved_FollowsOrLetsGo()
    {
        Save(false);
        await _subscriber.StartAsync(CancellationToken.None);

        Save(true);
        Save(true);
        var on = Followed();
        Assert.Contains("PlaybackStart", on);
        Assert.Contains("ItemAdded", on);
        Assert.Contains("SessionStarted", on);
        Assert.True(on.Count > 20);

        Save(false);
        Assert.Equal(new[] { "SessionStarted", "TaskCompleted" }, Followed());

        Save(true);
        Assert.Equal(on, Followed());

        await _subscriber.StopAsync(CancellationToken.None);
        Assert.Empty(Followed());

        // Stopped, a save follows nothing.
        Save(true);
        Assert.Empty(Followed());
    }

    private void Save(bool enabled)
    {
        var config = TestPlugin.WithToolsOn(new PluginConfiguration());
        config.Scripts.Enabled = enabled;
        _plugin.UpdateConfiguration(config);
    }

    // The events followed now, one entry for each handler, by name.
    private List<string> Followed()
        => _stubs.SelectMany(s => s.Calls.Where(c => c.Name.StartsWith("add_", StringComparison.Ordinal) || c.Name.StartsWith("remove_", StringComparison.Ordinal))
                .GroupBy(c => c.Name[(c.Name.IndexOf('_', StringComparison.Ordinal) + 1)..])
                .SelectMany(g => Enumerable.Repeat(g.Key, g.Sum(c => c.Name[0] == 'a' ? 1 : -1))))
            .Order(StringComparer.Ordinal)
            .ToList();

    private T Stub<T>()
        where T : class
    {
        var (proxy, stub) = InterfaceStub.Create<T>();
        stub.AnswersEmpty = true;
        _stubs.Add(stub);
        return proxy;
    }
}
