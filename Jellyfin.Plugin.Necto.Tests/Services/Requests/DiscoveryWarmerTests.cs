using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Requests;

/// <summary>
/// The warmer keeps Jellyfin's start cheap and does nothing for Requests while Requests is off. It reads the
/// loaded plugin's settings, so it runs on its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class DiscoveryWarmerTests : IDisposable
{
    private readonly string _folder = Path.Join(Path.GetTempPath(), "necto-warmer-" + Guid.NewGuid().ToString("N"));
    private readonly InterfaceStub _library;
    private readonly RequestDatabase _db;
    private readonly ArrClient _arr;
    private readonly TmdbDiscovery _tmdb;
    private readonly SearchService _search;
    private readonly DiscoveryWarmer _warmer;
    private readonly Plugin _plugin;

    /// <summary>
    /// Initializes a new instance of the <see cref="DiscoveryWarmerTests"/> class.
    /// </summary>
    public DiscoveryWarmerTests()
    {
        Directory.CreateDirectory(_folder);
        SQLitePCL.Batteries_V2.Init();
        _plugin = TestPlugin.CreateWithSettings();
        var (library, stub) = InterfaceStub.Create<ILibraryManager>();
        _library = stub;
        var matcher = new LibraryMatcher(library, InterfaceStub.Of<IUserDataManager>(), InterfaceStub.Of<IUserManager>());
        var http = InterfaceStub.Of<IHttpClientFactory>();
        _db = new RequestDatabase(Path.Join(_folder, "requests.db"), NullLogger<RequestDatabase>.Instance);
        _arr = new ArrClient(http, NullLogger<ArrClient>.Instance);
        _tmdb = new TmdbDiscovery(
            http,
            InterfaceStub.Of<IPluginManager>(),
            InterfaceStub.Of<IServerConfigurationManager>(("get_ApplicationPaths", _ => InterfaceStub.Of<IServerApplicationPaths>(("get_CachePath", _ => _folder)))),
            NullLogger<TmdbDiscovery>.Instance);
        _search = new SearchService(_arr, matcher, _db, _tmdb, NullLogger<SearchService>.Instance);
        _warmer = new DiscoveryWarmer(_search, _tmdb, _arr, NullLogger<DiscoveryWarmer>.Instance, matcher);
    }

    /// <summary>
    /// Starting reads nothing from the cache folder or the library while Jellyfin starts.
    /// True: Jellyfin's start waits on no file of the request page, and a server with Requests off pays nothing.
    /// False: every start reads and cleans the request page's cache on Jellyfin's startup path.
    /// </summary>
    [Fact]
    public async Task StartAsync_RequestsOff_ReadsNothing()
    {
        SetRequests(false);
        var old = Path.Join(_folder, "requests", "discovery.json");
        Directory.CreateDirectory(Path.GetDirectoryName(old)!);
        await File.WriteAllTextAsync(old, "{}");

        await _warmer.StartAsync(CancellationToken.None);

        Assert.True(File.Exists(old));
        Assert.DoesNotContain(_library.Calls, c => c.Name == "GetItemList");
        await _warmer.StopAsync(CancellationToken.None);
    }

    /// <summary>
    /// The warm work waits while Requests is off, and goes on at the request page's first use once it is on.
    /// True: a server that never turns Requests on never reads its library for it.
    /// False: the whole library would be read into memory a few seconds after every start, Requests on or not.
    /// </summary>
    [Fact]
    public async Task WaitForRequestsAsync_UntilRequestsIsOn_Waits()
    {
        SetRequests(false);

        var waiting = _warmer.WaitForRequestsAsync(CancellationToken.None);

        Assert.False(waiting.IsCompleted);

        SetRequests(true);
        _search.Used();
        await waiting.WaitAsync(TimeSpan.FromSeconds(30));
        Assert.True(waiting.IsCompletedSuccessfully);
    }

    /// <summary>
    /// Stopping ends the wait for Requests.
    /// True: Jellyfin's shutdown never waits on a tool that is off.
    /// False: stopping the server would hang on the warmer.
    /// </summary>
    [Fact]
    public async Task WaitForRequestsAsync_Cancelled_Throws()
    {
        SetRequests(false);
        using var stop = new CancellationTokenSource();

        var waiting = _warmer.WaitForRequestsAsync(stop.Token);
        await stop.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => waiting.WaitAsync(TimeSpan.FromSeconds(30)));
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _warmer.Dispose();
        _tmdb.Dispose();
        _arr.Dispose();
        _db.Dispose();
        SetRequests(true);
        try
        {
            Directory.Delete(_folder, true);
        }
        catch (IOException)
        {
            // A temp folder left behind is harmless.
        }
    }

    private void SetRequests(bool on)
        => _plugin.MutateConfiguration(c =>
        {
            c.Requests.Enabled = on;
            return false;
        });
}
