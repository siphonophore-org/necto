using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Data.Enums;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Session;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

/// <summary>
/// A script set to run for each item gets one event per matching item, read from the library a page at a time.
/// </summary>
public class ForEachExpanderTests
{
    /// <summary>
    /// A script that finds its items early reads one page of the library, never all of it.
    /// True: a for-each script on a large library reads only the items it needs.
    /// False: every run would load every item of its kinds into memory at once.
    /// </summary>
    [Fact]
    public void Expand_LimitReachedEarly_ReadsOnePage()
    {
        var movies = Enumerable.Range(0, 1200).Select(n => new Movie { Id = Guid.NewGuid(), Name = "Movie " + n }).ToList();
        var (library, stub) = InterfaceStub.Create<ILibraryManager>();
        stub.AnswersEmpty = true;
        stub.Answer("GetItemIds", _ => movies.Select(m => m.Id).ToList());
        stub.Answer("GetItemList", a => movies.Where(m => ((InternalItemsQuery)a[0]!).ItemIds.Contains(m.Id)).Cast<BaseItem>().ToList());
        var expander = Expander(library);
        var script = new ScriptDefinition { Name = "Each movie", ForEach = ForEachMode.Items, ForEachLimit = 2, ItemKinds = { BaseItemKind.Movie } };

        var each = expander.Expand(script, new EventContext(ScriptTrigger.Schedule));

        Assert.Equal(new[] { "Movie 0", "Movie 1" }, each!.Select(c => c.Get("ITEM_NAME")));
        var read = Assert.Single(stub.Calls, c => c.Name == "GetItemList");
        Assert.InRange(((InternalItemsQuery)read.Args[0]!).ItemIds.Length, 1, 500);
    }

    /// <summary>
    /// Items come in the library's order across pages, and an item gone between the two reads is passed over.
    /// True: the script runs for each item still there, in the order the library gives them.
    /// False: a page boundary would reorder, repeat or drop items.
    /// </summary>
    [Fact]
    public void Expand_AcrossPages_KeepsTheLibrarysOrder()
    {
        var movies = Enumerable.Range(0, 700).Select(n => new Movie { Id = Guid.NewGuid(), Name = "Movie " + n }).ToList();
        var gone = movies[3].Id;
        var (library, stub) = InterfaceStub.Create<ILibraryManager>();
        stub.AnswersEmpty = true;
        stub.Answer("GetItemIds", _ => movies.Select(m => m.Id).ToList());
        stub.Answer("GetItemList", a => movies.Where(m => m.Id != gone && ((InternalItemsQuery)a[0]!).ItemIds.Contains(m.Id)).Reverse().Cast<BaseItem>().ToList());
        var expander = Expander(library);
        var script = new ScriptDefinition { Name = "Each movie", ForEach = ForEachMode.Items, ForEachLimit = 500, ItemKinds = { BaseItemKind.Movie } };

        var each = expander.Expand(script, new EventContext(ScriptTrigger.Schedule));

        Assert.Equal(movies.Where(m => m.Id != gone).Take(500).Select(m => m.Name), each!.Select(c => c.Get("ITEM_NAME")));
        Assert.Equal(2, stub.Calls.Count(c => c.Name == "GetItemList"));
    }

    private static ForEachExpander Expander(ILibraryManager library)
    {
        var builder = new EventContextBuilder(
            library,
            InterfaceStub.Of<MediaBrowser.Common.Net.INetworkManager>(),
            InterfaceStub.Of<IServerApplicationHost>(),
            InterfaceStub.Of<ISessionManager>(),
            NullLogger<EventContextBuilder>.Instance);
        return new ForEachExpander(library, InterfaceStub.Of<IUserManager>(), InterfaceStub.Of<IUserDataManager>(), builder);
    }
}
