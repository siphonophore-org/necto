using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.MenuLinks;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.MenuLinks;

/// <summary>
/// The Menu links editor saves the links it is sent and remembers the name and icon of the link Requests keeps.
/// It loads the plugin, so it runs on its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public class MenuLinksServiceTests
{
    /// <summary>
    /// A kept link sent with no icon saves, and its icon is remembered as empty.
    /// True: an editor or API client that sends a null icon gets the links saved.
    /// False: the save throws after the file was written, and the caller sees a server error.
    /// </summary>
    [Fact]
    public async Task SaveAsync_KeptLinkWithNullIcon_SavesAndRemembersEmpty()
    {
        using var folder = new TempFolder();
        await File.WriteAllTextAsync(folder.File("config.json"), "{\"menuLinks\": []}");
        var (paths, stub) = InterfaceStub.Create<IServerApplicationPaths>();
        stub.Answer("get_WebPath", _ => folder.Path);
        var plugin = TestPlugin.CreateWithSettings();
        plugin.Configuration.Requests.Enabled = true;
        var service = new MenuLinksService(paths, NullLogger<MenuLinksService>.Instance);
        var links = new List<MenuLink> { new() { Name = " Ask ", Icon = null!, Url = "../requests/" } };

        var (view, error) = await service.SaveAsync(links, null, CancellationToken.None);

        Assert.Null(error);
        Assert.NotNull(view);
        Assert.Equal("Ask", plugin.Configuration.Requests.MenuLinkName);
        Assert.Equal(string.Empty, plugin.Configuration.Requests.MenuLinkIcon);
    }
}
