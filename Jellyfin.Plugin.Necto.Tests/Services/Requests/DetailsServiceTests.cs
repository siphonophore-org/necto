using System;
using System.Linq;
using System.Net.Http;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Requests;

/// <summary>
/// The details service shows people's photos only from the artwork hosts, at the size the page shows, and follows the
/// library only while it runs.
/// </summary>
public class DetailsServiceTests
{
    /// <summary>
    /// A person's photo comes only from TMDb's image host over https, resized.
    /// True: the page loads photos from the host its policy allows.
    /// False: a tracker's or a plain http image would be shown.
    /// </summary>
    [Fact]
    public void PersonImage_Hosts_OnlyTheArtworkHosts()
    {
        Assert.Equal("https://image.tmdb.org/t/p/w185/a.jpg", DetailsService.PersonImage("https://image.tmdb.org/t/p/original/a.jpg"));
        Assert.Null(DetailsService.PersonImage("https://tracker.example.com/a.jpg"));
        Assert.Null(DetailsService.PersonImage("http://image.tmdb.org/t/p/w185/a.jpg"));
    }

    /// <summary>
    /// Disposing stops following the library, and a change without an item is passed over.
    /// True: nothing of the service runs on Jellyfin's library events after the server stops it.
    /// False: its handlers would keep it alive, run after it stopped, or throw inside Jellyfin's own event.
    /// </summary>
    [Fact]
    public void Dispose_Always_Unsubscribes()
    {
        var (library, stub) = InterfaceStub.Create<ILibraryManager>();
        using var matcher = new LibraryMatcher(InterfaceStub.Of<ILibraryManager>(), InterfaceStub.Of<IUserDataManager>(), InterfaceStub.Of<IUserManager>());
        using var tmdb = new TmdbDiscovery(InterfaceStub.Of<IHttpClientFactory>(), InterfaceStub.Of<IPluginManager>(), InterfaceStub.Of<IServerConfigurationManager>(), NullLogger<TmdbDiscovery>.Instance);
        var details = new DetailsService(library, matcher, tmdb);
        var handler = (EventHandler<ItemChangeEventArgs>)stub.Calls.First(c => c.Name == "add_ItemUpdated").Args[0]!;

        var raised = Record.Exception(() => handler(null, new ItemChangeEventArgs()));
        details.Dispose();

        Assert.Null(raised);
        foreach (var name in new[] { "ItemUpdated", "ItemRemoved" })
        {
            Assert.Equal(stub.Calls.Single(c => c.Name == "add_" + name).Args[0], stub.Calls.Single(c => c.Name == "remove_" + name).Args[0]);
        }
    }
}
