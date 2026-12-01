using Jellyfin.Plugin.Necto.Api.Proxy;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Proxy;

/// <summary>
/// A save writes only the part it changed onto the stored settings, so a change another request made meanwhile stays.
/// </summary>
public class ProxyControllerTests
{
    private static ProxySettings Stored() => new()
    {
        Enabled = true,
        Routes = new() { new ProxyRoute { Id = "a", Host = "a.example.com" }, new ProxyRoute { Id = "b", Host = "b.example.com" } },
        Advanced = new ProxyAdvancedSettings { BlockedAddresses = new() { "203.0.113.7" } }
    };

    /// <summary>
    /// Saving one route leaves the block list and the other routes as they are stored now.
    /// True: a block or a second route saved while this save ran stays.
    /// False: the save would write back the settings it read, dropping the other change.
    /// </summary>
    [Fact]
    public void ApplyRoute_ChangesOnlyThatRoute()
    {
        var live = Stored();
        var read = Stored();
        live.Advanced.BlockedAddresses.Add("198.51.100.9");
        live.Routes[1].Host = "b2.example.com";
        read.Routes[0].Host = "media.example.com";

        ProxyController.ApplyRoute(live, read, "a");

        Assert.Equal(new[] { "media.example.com", "b2.example.com" }, live.Routes.ConvertAll(r => r.Host));
        Assert.Equal(new[] { "203.0.113.7", "198.51.100.9" }, live.Advanced.BlockedAddresses);
    }

    /// <summary>
    /// A route the source lacks is removed, and one the stored settings lack is added in its place.
    /// True: removing a route and putting one back after a refused save both work by route.
    /// False: a removal or an undo would leave the wrong routes stored.
    /// </summary>
    [Fact]
    public void ApplyRoute_AddsAndRemoves()
    {
        var live = Stored();
        var without = Stored();
        without.Routes.RemoveAt(0);

        ProxyController.ApplyRoute(live, without, "a");
        Assert.Equal(new[] { "b" }, live.Routes.ConvertAll(r => r.Id));

        ProxyController.ApplyRoute(live, Stored(), "a");
        Assert.Equal(new[] { "a", "b" }, live.Routes.ConvertAll(r => r.Id));
    }

    /// <summary>
    /// Saving the settings leaves the routes as they are stored now.
    /// True: a route saved while Settings saved stays.
    /// False: a settings save would write back the routes it read.
    /// </summary>
    [Fact]
    public void ApplySettings_LeavesTheRoutes()
    {
        var live = Stored();
        live.Routes.Add(new ProxyRoute { Id = "c", Host = "c.example.com" });
        var source = Stored();
        source.Enabled = false;
        source.AcceptTerms = true;
        source.Visitors.HistoryDays = 30;

        ProxyController.ApplySettings(live, source);

        Assert.Equal(3, live.Routes.Count);
        Assert.False(live.Enabled);
        Assert.True(live.AcceptTerms);
        Assert.Equal(30, live.Visitors.HistoryDays);
    }

    /// <summary>
    /// Binding Jellyfin to this machine is refused while a startup address overrides the published ones, or while a
    /// relay hides whether a client is at home.
    /// True: the option cannot break the server, since every client would otherwise be sent to one address.
    /// False: home clients are sent to the public name and the web client stops working.
    /// </summary>
    [Fact]
    public void LoopbackRefusalKey_StartupAddressOrRelay_IsRefused()
    {
        Assert.Equal(TranslationKeys.ProxyErrorLoopbackPublishedOverride, ProxyController.LoopbackRefusalKey("https://kelp.family", behindRelay: true));
        Assert.Equal(TranslationKeys.ProxyErrorLoopbackBehindRelay, ProxyController.LoopbackRefusalKey(string.Empty, behindRelay: true));
        Assert.Null(ProxyController.LoopbackRefusalKey(string.Empty, behindRelay: false));
    }
}
