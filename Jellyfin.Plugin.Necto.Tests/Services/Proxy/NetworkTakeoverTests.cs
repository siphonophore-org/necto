using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using MediaBrowser.Common.Net;
using Xunit;
using Jellyfin.Plugin.Necto.Configuration.Ddns;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers.Implementations;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Acme;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Services.Proxy.Reachability;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Api.Ddns;
using Jellyfin.Plugin.Necto.Tests.Fakes;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// The pure parts of trusting the proxy: what is written to Jellyfin, and that restoring puts back exactly
/// what was captured.
/// </summary>
public class NetworkTakeoverTests
{
    private static NetworkConfiguration Original() => new()
    {
        InternalHttpPort = 8096,
        InternalHttpsPort = 8920,
        EnableHttps = true,
        RequireHttps = true,
        EnableRemoteAccess = false,
        PublicHttpPort = 8096,
        PublicHttpsPort = 8920,
        LocalNetworkAddresses = new[] { "192.168.1.10" },
        KnownProxies = new[] { "10.0.0.5" },
        PublishedServerUriBySubnet = new[] { "all=https://old.example.com" }
    };

    private static ProxySettings Settings() => new()
    {
        Enabled = true,
        Routes = TestRoutes.Of("*.example.com", "media.example.com")
    };

    private static ProxySettings LoopbackOnly()
    {
        var settings = Settings();
        settings.Advanced.JellyfinLoopbackOnly = true;
        return settings;
    }

    /// <summary>
    /// While Jellyfin listens on this machine only, LAN clients are given the route's local name and internet
    /// clients the public one, with the public entry first so Jellyfin picks it for an internet client.
    /// True: a phone at home is sent to home.example.com and one away to media.example.com.
    /// False: every client is sent to the public name, which a home network often cannot reach, so the web client
    /// breaks and no one can sign in.
    /// </summary>
    [Fact]
    public void OnlyThroughTheProxy_GivesLanClientsTheLocalName()
    {
        var settings = LoopbackOnly();
        settings.Routes.Single(r => r.Host == "media.example.com").LocalHost = "home.example.com";
        settings.Routes.Single(r => r.Host == "media.example.com").Certificate.Mode = CertificateMode.Automatic;
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);
        snapshot.WrittenSubnets = new List<string> { "192.168.1.0/24" };

        NetworkTakeover.ApplyManaged(network, settings, snapshot);

        Assert.Equal(new[] { "external=https://media.example.com", "0.0.0.0/0=https://home.example.com", "::/0=https://home.example.com" }, network.PublishedServerUriBySubnet);
        Assert.Equal(new[] { "192.168.1.0/24" }, network.LocalNetworkSubnets);
    }

    /// <summary>
    /// A local-only route with no certificate is given over plain HTTP, on the proxy's HTTP port.
    /// True: LAN clients reach http://jf.lan.
    /// False: they are sent to HTTPS, which the route does not serve.
    /// </summary>
    [Fact]
    public void LocalUrl_LocalOnlyRouteWithoutCertificate_IsHttp()
    {
        var settings = LoopbackOnly();
        settings.Routes.Add(new ProxyRoute { Host = "jf.lan", LocalOnly = true, Certificate = new ProxyCertificateSettings { Mode = CertificateMode.None } });

        Assert.Equal("http://jf.lan", NetworkTakeover.LocalUrl(settings));
        settings.Advanced.HttpPort = 8080;
        Assert.Equal("http://jf.lan:8080", NetworkTakeover.LocalUrl(settings));
    }

    /// <summary>
    /// Turning the option off and undoing trust both take out the LAN networks it wrote, and keep ones the
    /// administrator set since.
    /// True: Jellyfin works its LAN out from its interfaces again.
    /// False: a written list stays behind and goes stale.
    /// </summary>
    [Fact]
    public void Undo_RemovesTheWrittenLanNetworks_AndKeepsTheAdministrators()
    {
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);
        snapshot.BoundToLoopback = true;
        snapshot.WrittenSubnets = new List<string> { "192.168.1.0/24" };
        network.LocalNetworkSubnets = new[] { "192.168.1.0/24" };
        NetworkTakeover.Restore(network, snapshot);
        Assert.Empty(network.LocalNetworkSubnets);

        network.LocalNetworkSubnets = new[] { "10.0.0.0/8" };
        NetworkTakeover.Restore(network, snapshot);
        Assert.Equal(new[] { "10.0.0.0/8" }, network.LocalNetworkSubnets);
    }

    /// <summary>
    /// Only LAN addresses count as LAN subnets, cut to their prefix.
    /// True: 192.168.1.20/24 gives 192.168.1.0/24 and a unique local IPv6 address gives its /64.
    /// False: a public or link-local address would be called local.
    /// </summary>
    [Theory]
    [InlineData("192.168.1.20", 24, "192.168.1.0/24")]
    [InlineData("10.4.5.6", 8, "10.0.0.0/8")]
    [InlineData("172.20.1.9", 16, "172.20.0.0/16")]
    [InlineData("fd12:3456:789a:1::5", 64, "fd12:3456:789a:1::/64")]
    [InlineData("203.0.113.5", 24, null)]
    [InlineData("fe80::1", 64, null)]
    [InlineData("100.64.0.1", 10, null)]
    [InlineData("64:ff9b::10.0.0.1", 96, null)]
    [InlineData("192.168.1.20", 33, null)]
    [InlineData("192.168.1.20", 0, null)]
    public void LanSubnet_KeepsOnlyLanAddresses(string address, int prefix, string? expected)
    {
        Assert.Equal(expected, NetworkTakeover.LanSubnet(IPAddress.Parse(address), prefix));
    }

    /// <summary>
    /// A wildcard among Jellyfin's known proxies is dropped, since it would trust every client's forwarding headers.
    /// True: only this machine is trusted to say where a client comes from.
    /// False: any client could claim a LAN address and get past remote access rules.
    /// </summary>
    [Fact]
    public void ApplyManaged_DropsWildcardKnownProxies()
    {
        var network = Original();
        network.KnownProxies = new[] { "0.0.0.0", "::", "0.0.0.0/0", "10.0.0.5" };

        NetworkTakeover.ApplyManaged(network, Settings());

        Assert.Equal(new[] { "10.0.0.5", "127.0.0.1", "::1" }, network.KnownProxies);
    }

    /// <summary>
    /// Applying again writes the same entries once, with a local name for LAN clients in both modes.
    /// True: network.xml holds exactly one entry for the internet and the LAN entries, whatever ran before.
    /// False: entries pile up or contradict each other, and clients are sent to the wrong name.
    /// </summary>
    [Fact]
    public void ApplyManaged_Again_WritesTheSameEntriesOnce()
    {
        var settings = Settings();
        settings.Routes.Single(r => r.Host == "media.example.com").LocalHost = "home.example.com";
        settings.Routes.Single(r => r.Host == "media.example.com").Certificate.Mode = CertificateMode.Automatic;
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);

        NetworkTakeover.ApplyManaged(network, settings, snapshot);
        var written = NetworkTakeover.LanEntries(settings, loopbackOnly: false);
        NetworkTakeover.ApplyManaged(network, settings, snapshot, writtenLocal: written);

        Assert.Equal(new[] { "external=https://media.example.com", "internal=https://home.example.com" }, network.PublishedServerUriBySubnet);

        var bound = Settings();
        bound.Routes = settings.Routes;
        bound.Advanced.JellyfinLoopbackOnly = true;
        snapshot.WrittenSubnets = new List<string> { "192.168.1.0/24" };
        NetworkTakeover.ApplyManaged(network, bound, snapshot, writtenLocal: written);
        var boundWritten = NetworkTakeover.LanEntries(bound, loopbackOnly: true);
        NetworkTakeover.ApplyManaged(network, bound, snapshot, wasBound: true, writtenLocal: boundWritten);

        Assert.Equal(new[] { "external=https://media.example.com", "0.0.0.0/0=https://home.example.com", "::/0=https://home.example.com" }, network.PublishedServerUriBySubnet);
    }

    /// <summary>
    /// Jellyfin's PublishedServerUrl startup setting is found from its variable or its argument, the argument first.
    /// True: Necto can refuse binding Jellyfin to this machine while that setting would send every client to one address.
    /// False: the addresses Necto writes are ignored and home clients are sent to the public name.
    /// </summary>
    [Fact]
    public void StartupOverride_IsFoundFromTheVariableOrTheArgument()
    {
        Assert.Equal("https://kelp.family", StartupOverride.Find("https://kelp.family", Array.Empty<string>()));
        Assert.Equal("https://a.example", StartupOverride.Find("https://kelp.family", new[] { "jellyfin.dll", "--published-server-url", "https://a.example" }));
        Assert.Equal("https://b.example", StartupOverride.Find(null, new[] { "--published-server-url=https://b.example" }));
        Assert.Equal(string.Empty, StartupOverride.Find(null, new[] { "jellyfin.dll" }));
    }

    [Fact]
    public void OnlyThroughTheProxy_BindsToThisMachine_AndUndoPutsItBack()
    {
        var network = Original();
        network.EnableIPv4 = true;
        network.EnableIPv6 = true;
        network.PublishedServerUriBySubnet = new[] { "internal=http://192.168.1.10:8096" };
        var snapshot = NetworkTakeover.Capture(network);
        snapshot.BoundToLoopback = true;
        snapshot.WrittenLocal = NetworkTakeover.LocalEntries(LoopbackOnly()).ToList();
        NetworkTakeover.ApplyManaged(network, LoopbackOnly(), snapshot);

        // Nothing but this machine can reach Jellyfin, and local apps are sent to the public address.
        Assert.Equal(new[] { "127.0.0.1", "::1" }, network.LocalNetworkAddresses);
        // Jellyfin tells LAN clients apart by the networks it listens on, only this machine's now, so every
        // address range is sent to the public address rather than "internal".
        Assert.Contains("0.0.0.0/0=https://media.example.com", network.PublishedServerUriBySubnet);
        Assert.Contains("::/0=https://media.example.com", network.PublishedServerUriBySubnet);
        Assert.DoesNotContain("internal=http://192.168.1.10:8096", network.PublishedServerUriBySubnet);
        Assert.Equal(new Uri("http://127.0.0.1:8096/"), NetworkTakeover.BackendUri(network));

        NetworkTakeover.Restore(network, snapshot);
        Assert.Equal(new[] { "192.168.1.10" }, network.LocalNetworkAddresses);
        Assert.Equal(new[] { "internal=http://192.168.1.10:8096" }, network.PublishedServerUriBySubnet);
    }

    [Fact]
    public void OnlyThroughTheProxy_TurnedOffWhileTrusted_PutsTheAddressesBack()
    {
        var network = Original();
        network.EnableIPv4 = true;
        network.EnableIPv6 = false;
        var snapshot = NetworkTakeover.Capture(network);
        var written = NetworkTakeover.LocalEntries(LoopbackOnly());
        NetworkTakeover.ApplyManaged(network, LoopbackOnly(), snapshot);
        Assert.Equal(new[] { "127.0.0.1" }, network.LocalNetworkAddresses);

        // Applied again with the option off: the original bind comes back, with loopback added as usual, in
        // IPv4 alone since IPv6 is off.
        NetworkTakeover.ApplyManaged(network, Settings(), snapshot, wasBound: true, writtenLocal: written);
        Assert.Equal(new[] { "192.168.1.10", "127.0.0.1" }, network.LocalNetworkAddresses);
        Assert.All(written, w => Assert.DoesNotContain(w, network.PublishedServerUriBySubnet));
        Assert.Equal(new[] { "external=https://media.example.com" }, network.PublishedServerUriBySubnet);
    }

    [Fact]
    public void OnlyThroughTheProxy_AnOlderVersionsInternalEntry_IsStillRemovedOnUndo()
    {
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);
        snapshot.BoundToLoopback = true;
        snapshot.WrittenInternal = "internal=https://media.example.com";
        network.LocalNetworkAddresses = new[] { "127.0.0.1" };
        network.PublishedServerUriBySubnet = new[] { "internal=https://media.example.com", "external=https://media.example.com" };
        snapshot.WrittenExternal = "external=https://media.example.com";

        NetworkTakeover.Restore(network, snapshot);
        Assert.Equal(new[] { "all=https://old.example.com" }, network.PublishedServerUriBySubnet);
        Assert.Equal(new[] { "192.168.1.10" }, network.LocalNetworkAddresses);
    }

    [Fact]
    public void Backend_WithIPv4Off_IsReachedOverIPv6()
    {
        var network = new NetworkConfiguration { EnableIPv4 = false, EnableIPv6 = true, InternalHttpPort = 8096 };
        Assert.Equal(new Uri("http://[::1]:8096/"), NetworkTakeover.BackendUri(network));
    }

    [Fact]
    public void OnlyThroughTheProxy_NeedsAnExactAddress()
    {
        var settings = new ProxySettings { Enabled = true, Routes = TestRoutes.Of("*.example.com") };
        settings.Advanced.JellyfinLoopbackOnly = true;
        ProxySettingsValidator.Normalize(settings);
        Assert.Contains(ProxySettingsValidator.Validate(settings), e => e.Contains("Only through the proxy", StringComparison.Ordinal));
    }

    [Fact]
    public void ApplyManaged_TrustsTheProxyAndLeavesThePortsAlone()
    {
        var network = Original();
        NetworkTakeover.ApplyManaged(network, Settings());

        // Jellyfin keeps its ports and its own HTTPS.
        var original = Original();
        Assert.Equal(original.InternalHttpPort, network.InternalHttpPort);
        Assert.Equal(original.InternalHttpsPort, network.InternalHttpsPort);
        Assert.Equal(original.EnableHttps, network.EnableHttps);
        Assert.Equal(original.RequireHttps, network.RequireHttps);
        Assert.Equal(original.PublicHttpPort, network.PublicHttpPort);
        Assert.Equal(original.PublicHttpsPort, network.PublicHttpsPort);

        Assert.True(network.EnableRemoteAccess);
        Assert.Equal(new[] { "10.0.0.5", "127.0.0.1", "::1" }, network.KnownProxies);

        // Bound to a LAN address: loopback is added so the proxy reaches Jellyfin from a trusted address.
        // Loopback only in the families Jellyfin uses: IPv6 is off by default, and Jellyfin will not bind ::1 then.
        Assert.Equal(new[] { "192.168.1.10", "127.0.0.1" }, network.LocalNetworkAddresses);
        Assert.Equal(new Uri("http://127.0.0.1:8096/"), NetworkTakeover.BackendUri(network));
        Assert.True(NetworkTakeover.TrustsForwarding(network));

        // An "all" entry would make Jellyfin ignore every other entry, so it goes until Undo. The internet's entry
        // points at the public name.
        Assert.Equal(new[] { "external=https://media.example.com" }, network.PublishedServerUriBySubnet);
    }

    [Fact]
    public void ApplyManaged_AllInterfacesStayAllInterfaces()
    {
        var network = Original();
        network.LocalNetworkAddresses = Array.Empty<string>();
        NetworkTakeover.ApplyManaged(network, Settings());
        Assert.Empty(network.LocalNetworkAddresses);
    }

    [Fact]
    public void Restore_PutsBackExactlyWhatWasCaptured()
    {
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);
        NetworkTakeover.ApplyManaged(network, Settings());

        // A setting the takeover never touches, changed while managed, survives the restore.
        network.BaseUrl = "/jf";
        NetworkTakeover.Restore(network, snapshot);

        var original = Original();
        Assert.Equal(original.EnableRemoteAccess, network.EnableRemoteAccess);
        Assert.Equal(original.LocalNetworkAddresses, network.LocalNetworkAddresses);
        Assert.Equal(original.KnownProxies, network.KnownProxies);
        Assert.Equal(original.PublishedServerUriBySubnet, network.PublishedServerUriBySubnet);
        Assert.Equal("/jf", network.BaseUrl);
    }

    [Fact]
    public void Restore_KeepsWhatTheAdministratorChangedWhileTrusted()
    {
        var network = Original();
        var snapshot = NetworkTakeover.Capture(network);
        NetworkTakeover.ApplyManaged(network, Settings());

        // Changed while trusted: a new port, HTTPS off, another known proxy and another published entry.
        network.InternalHttpPort = 8097;
        network.EnableHttps = false;
        network.KnownProxies = network.KnownProxies.Append("10.0.0.9").ToArray();
        network.PublishedServerUriBySubnet = network.PublishedServerUriBySubnet.Append("internal=http://192.168.1.10:8097").ToArray();
        NetworkTakeover.Restore(network, snapshot);

        Assert.Equal(8097, network.InternalHttpPort);
        Assert.False(network.EnableHttps);
        Assert.False(network.EnableRemoteAccess);
        Assert.Equal(new[] { "10.0.0.5", "10.0.0.9" }, network.KnownProxies);
        Assert.Equal(new[] { "192.168.1.10" }, network.LocalNetworkAddresses);
        Assert.Equal(new[] { "all=https://old.example.com", "internal=http://192.168.1.10:8097" }, network.PublishedServerUriBySubnet);
    }

    [Fact]
    public void Restore_KeepsLoopbackThatWasListedBefore()
    {
        var network = Original();
        network.KnownProxies = new[] { "127.0.0.1" };
        network.PublishedServerUriBySubnet = new[] { "external=https://old.example.com" };
        var snapshot = NetworkTakeover.Capture(network);
        NetworkTakeover.ApplyManaged(network, Settings());
        NetworkTakeover.Restore(network, snapshot);

        Assert.Equal(new[] { "127.0.0.1" }, network.KnownProxies);
        Assert.Equal(new[] { "external=https://old.example.com" }, network.PublishedServerUriBySubnet);
    }

    [Fact]
    public void PublishedUris_ReplaceOnlyTheExternalEntry()
    {
        var uris = NetworkTakeover.PublishedUris(new[] { "internal=http://192.168.1.10:8096", "external=https://old.example.com" }, Settings()).ToList();
        Assert.Equal(new[] { "internal=http://192.168.1.10:8096", "external=https://media.example.com" }, uris);

        // Without a public name nothing is replaced.
        var none = new ProxySettings { Routes = TestRoutes.Of("*.example.com") };
        Assert.Equal(new[] { "external=https://old.example.com" }, NetworkTakeover.PublishedUris(new[] { "external=https://old.example.com" }, none));
    }

    [Theory]
    [InlineData(new string[0], "http://127.0.0.1:8096/")]
    [InlineData(new[] { "127.0.0.1", "::1" }, "http://127.0.0.1:8096/")]
    [InlineData(new[] { "0.0.0.0" }, "http://127.0.0.1:8096/")]
    [InlineData(new[] { "192.168.1.10" }, "http://192.168.1.10:8096/")]
    [InlineData(new[] { "eth0" }, "http://127.0.0.1:8096/")]
    public void BackendUri_FollowsBindAddresses(string[] bound, string expected)
    {
        var network = new NetworkConfiguration { InternalHttpPort = 8096, LocalNetworkAddresses = bound };
        Assert.Equal(new Uri(expected), NetworkTakeover.BackendUri(network));
    }

    [Fact]
    public void TrustsForwarding_NeedsKnownProxies()
    {
        Assert.False(NetworkTakeover.TrustsForwarding(new NetworkConfiguration { KnownProxies = Array.Empty<string>() }));
        Assert.True(NetworkTakeover.TrustsForwarding(new NetworkConfiguration { KnownProxies = new[] { "127.0.0.1" } }));

        // Bound to a LAN address only: the proxy connects from it, so it must be listed.
        var lanOnly = new NetworkConfiguration { InternalHttpPort = 8096, LocalNetworkAddresses = new[] { "192.168.1.10" }, KnownProxies = new[] { "127.0.0.1" } };
        Assert.False(NetworkTakeover.TrustsForwarding(lanOnly));
        lanOnly.KnownProxies = new[] { "127.0.0.1", "192.168.1.10" };
        Assert.True(NetworkTakeover.TrustsForwarding(lanOnly));
    }

    [Fact]
    public void NetworkView_UsesRunningPort()
    {
        var view = JellyfinNetworkView.From(new NetworkConfiguration { InternalHttpPort = 9999, BaseUrl = "/jf" }, 8096, 0);
        Assert.Equal(new Uri("http://127.0.0.1:8096/"), view.Backend);
        Assert.Equal("/jf", view.BaseUrl);
    }
}
