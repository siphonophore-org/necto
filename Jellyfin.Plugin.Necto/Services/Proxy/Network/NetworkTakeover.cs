using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using MediaBrowser.Common.Net;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Network;

/// <summary>
/// The pure parts of trusting the proxy: what to capture, what to write, and what to put back. Jellyfin keeps its
/// own ports and HTTPS. It only learns to trust the proxy on this machine and to accept remote clients.
/// </summary>
public static class NetworkTakeover
{
    private static readonly string[] _loopback = { "127.0.0.1", "::1" };

    // Interface names that belong to containers, VMs and VPNs rather than the LAN.
    private static readonly string[] _virtualPrefixes = { "docker", "br-", "veth", "virbr", "vmnet", "utun", "tun", "tap", "wg", "zt", "tailscale" };

    /// <summary>
    /// Copies the network settings trusting the proxy changes onto a fresh configuration, so a change can be worked
    /// out without touching Jellyfin's own.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration.</param>
    /// <returns>The copy.</returns>
    public static NetworkConfiguration Copy(NetworkConfiguration network)
    {
        ArgumentNullException.ThrowIfNull(network);
        return new NetworkConfiguration
        {
            EnableIPv4 = network.EnableIPv4,
            EnableIPv6 = network.EnableIPv6,
            EnableRemoteAccess = network.EnableRemoteAccess,
            LocalNetworkAddresses = network.LocalNetworkAddresses.ToArray(),
            LocalNetworkSubnets = network.LocalNetworkSubnets.ToArray(),
            KnownProxies = network.KnownProxies.ToArray(),
            PublishedServerUriBySubnet = network.PublishedServerUriBySubnet.ToArray(),
            VirtualInterfaceNames = network.VirtualInterfaceNames.ToArray()
        };
    }

    /// <summary>
    /// Whether two network configurations agree on every setting trusting the proxy writes.
    /// </summary>
    /// <param name="a">One configuration.</param>
    /// <param name="b">The other.</param>
    /// <returns><c>true</c> when they agree.</returns>
    public static bool SameManaged(NetworkConfiguration a, NetworkConfiguration b)
    {
        ArgumentNullException.ThrowIfNull(a);
        ArgumentNullException.ThrowIfNull(b);
        return a.EnableRemoteAccess == b.EnableRemoteAccess
            && a.LocalNetworkAddresses.SequenceEqual(b.LocalNetworkAddresses, StringComparer.OrdinalIgnoreCase)
            && a.LocalNetworkSubnets.SequenceEqual(b.LocalNetworkSubnets, StringComparer.OrdinalIgnoreCase)
            && a.KnownProxies.SequenceEqual(b.KnownProxies, StringComparer.OrdinalIgnoreCase)
            && a.PublishedServerUriBySubnet.SequenceEqual(b.PublishedServerUriBySubnet, StringComparer.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Captures the settings trusting the proxy changes.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration.</param>
    /// <returns>The snapshot.</returns>
    public static NetworkSnapshot Capture(NetworkConfiguration network)
    {
        ArgumentNullException.ThrowIfNull(network);
        return new NetworkSnapshot
        {
            EnableRemoteAccess = network.EnableRemoteAccess,
            LocalNetworkAddresses = network.LocalNetworkAddresses.ToList(),
            KnownProxies = network.KnownProxies.ToList(),
            PublishedServerUriBySubnet = network.PublishedServerUriBySubnet.ToList()
        };
    }

    /// <summary>
    /// Writes the managed values: Jellyfin trusts the proxy's forwarding headers, accepts remote clients, and
    /// gives internet clients the public HTTPS address. Its ports and HTTPS are left alone. With
    /// <see cref="ProxyOptions.JellyfinLoopbackOnly"/>, Jellyfin also listens on this machine only, and local
    /// clients are given the public address too, since its local one can no longer be reached.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration, changed in place.</param>
    /// <param name="settings">The proxy settings.</param>
    /// <param name="snapshot">The settings from before trusting, for putting back what an earlier apply replaced.</param>
    /// <param name="wasBound">Whether an earlier apply bound Jellyfin to this machine only.</param>
    /// <param name="writtenLocal">The URL entries for every client that earlier apply wrote.</param>
    public static void ApplyManaged(NetworkConfiguration network, ProxySettings settings, NetworkSnapshot? snapshot = null, bool wasBound = false, IEnumerable<string>? writtenLocal = null)
    {
        ArgumentNullException.ThrowIfNull(network);
        ArgumentNullException.ThrowIfNull(settings);
        network.EnableRemoteAccess = true;

        // A wildcard among the known proxies trusts the forwarding headers of every client, so anyone could claim a
        // LAN address. Only this machine, where the proxy runs, is trusted.
        network.KnownProxies = network.KnownProxies
            .Where(p => !IsWildcard(p))
            .Concat(_loopback)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        // The entries an earlier apply wrote go first, so each apply writes the same entries once.
        var written = (writtenLocal ?? Enumerable.Empty<string>()).Where(w => !string.IsNullOrEmpty(w)).ToList();
        network.PublishedServerUriBySubnet = network.PublishedServerUriBySubnet
            .Where(e => !written.Contains(e, StringComparer.OrdinalIgnoreCase))
            .ToArray();

        var loopbackOnly = ProxyOptions.From(settings.Advanced).JellyfinLoopbackOnly;
        if (loopbackOnly)
        {
            // Jellyfin works out its LAN from the networks it listens on, which are then this machine's alone. Its LAN
            // networks are set to the ones it listened on before, so it and the proxy still treat the LAN as local.
            if (!network.LocalNetworkSubnets.Any(s => !string.IsNullOrWhiteSpace(s)) && snapshot is not null)
            {
                network.LocalNetworkSubnets = snapshot.WrittenSubnets.ToArray();
            }

            network.LocalNetworkAddresses = LoopbackBinds(network);
            network.PublishedServerUriBySubnet = ExternalFirst(PublishedUris(network.PublishedServerUriBySubnet, settings, forLocalToo: true));
            return;
        }

        // The option was turned off while trusting: what binding to this machine replaced comes back first.
        if (wasBound && snapshot is not null)
        {
            if (IsLoopbackOnly(network.LocalNetworkAddresses))
            {
                network.LocalNetworkAddresses = snapshot.LocalNetworkAddresses.ToArray();
            }

            network.LocalNetworkSubnets = WithoutWrittenSubnets(network.LocalNetworkSubnets, snapshot);

            network.PublishedServerUriBySubnet = PutBackLocal(network.PublishedServerUriBySubnet, snapshot, writtenLocal, removedAlready: true);
        }

        if (network.LocalNetworkAddresses.Any(a => !string.IsNullOrWhiteSpace(a)))
        {
            // Bound to specific addresses: add loopback, so the proxy reaches Jellyfin from an address
            // Jellyfin trusts as a proxy rather than from a LAN address it would treat as a local client. Only in
            // the families Jellyfin uses: it refuses to bind an address in one that is off.
            network.LocalNetworkAddresses = network.LocalNetworkAddresses
                .Concat(LoopbackBinds(network))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToArray();
        }

        network.PublishedServerUriBySubnet = ExternalFirst(PublishedUris(network.PublishedServerUriBySubnet, settings));
    }

    // An address or range that stands for every address.
    private static bool IsWildcard(string entry)
    {
        var value = (entry ?? string.Empty).Trim();
        var slash = value.IndexOf('/', StringComparison.Ordinal);
        if (slash >= 0)
        {
            return value[(slash + 1)..] == "0";
        }

        return IPAddress.TryParse(value, out var ip) && (ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any));
    }

    /// <summary>
    /// Undoes <see cref="ApplyManaged"/>: remote access goes back to how it was before, and only the loopback
    /// entries and the public URL it added are removed. Anything else changed since, such as ports, HTTPS,
    /// another known proxy or a public URL the administrator set, is kept.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration, changed in place.</param>
    /// <param name="snapshot">The snapshot.</param>
    public static void Restore(NetworkConfiguration network, NetworkSnapshot snapshot)
    {
        ArgumentNullException.ThrowIfNull(network);
        ArgumentNullException.ThrowIfNull(snapshot);
        network.EnableRemoteAccess = snapshot.EnableRemoteAccess;
        network.KnownProxies = WithoutAdded(network.KnownProxies, snapshot.KnownProxies, _loopback);
        network.LocalNetworkAddresses = snapshot.BoundToLoopback && IsLoopbackOnly(network.LocalNetworkAddresses)
            ? snapshot.LocalNetworkAddresses.ToArray()
            : WithoutAdded(network.LocalNetworkAddresses, snapshot.LocalNetworkAddresses, _loopback);
        network.LocalNetworkSubnets = WithoutWrittenSubnets(network.LocalNetworkSubnets, snapshot);
        network.PublishedServerUriBySubnet = PutBackLocal(network.PublishedServerUriBySubnet, snapshot, snapshot.AllWrittenLocal);

        // The external entry trusting wrote is removed and any the administrator had before comes back. When the
        // entry is no longer the one written, the administrator changed it since, and theirs stays.
        var entries = network.PublishedServerUriBySubnet.ToList();
        var written = snapshot.WrittenExternal;
        if (written is null)
        {
            entries = entries
                .Where(e => !IsExternal(e) || snapshot.PublishedServerUriBySubnet.Contains(e, StringComparer.OrdinalIgnoreCase))
                .ToList();
        }
        else if (written.Length > 0 && entries.RemoveAll(e => string.Equals(e, written, StringComparison.OrdinalIgnoreCase)) == 0)
        {
            network.PublishedServerUriBySubnet = WithAllEntries(entries, snapshot);
            return;
        }

        entries.AddRange(snapshot.PublishedServerUriBySubnet.Where(e => IsExternal(e) && !entries.Contains(e, StringComparer.OrdinalIgnoreCase)));
        network.PublishedServerUriBySubnet = WithAllEntries(entries, snapshot);
    }

    /// <summary>
    /// The public URL entry <see cref="ApplyManaged"/> writes for these settings.
    /// </summary>
    /// <param name="settings">The proxy settings.</param>
    /// <returns>The entry, or empty when no exact hostname is set.</returns>
    public static string ExternalEntry(ProxySettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);
        return PublicName(settings) is { } name ? "external=https://" + name : string.Empty;
    }

    // A wildcard hostname cannot be advertised, so the first exact one is used.
    private static string? PublicName(ProxySettings settings) => ProxyManager.JellyfinHostnames(settings).FirstOrDefault(h => !h.StartsWith('*'));

    // The current entries without the ones trusting added, keeping any that were there before it.
    private static string[] WithoutAdded(IEnumerable<string> current, ICollection<string> before, IEnumerable<string> added)
        => current
            .Where(e => !added.Contains(e, StringComparer.OrdinalIgnoreCase) || before.Contains(e, StringComparer.OrdinalIgnoreCase))
            .ToArray();

    /// <summary>
    /// The URL entries written while Jellyfin listens on this machine only, for clients on the LAN. Jellyfin then
    /// listens on no LAN interface, so it ignores an entry for a LAN subnet and only a catch-all range applies. The
    /// catch-all names the route's local name when it has one, such as home.example.com, and the public name
    /// otherwise. The <c>external</c> entry comes before it, so internet clients still get the public name.
    /// </summary>
    /// <param name="settings">The proxy settings.</param>
    /// <returns>The entries, or none when no exact hostname is set.</returns>
    public static IReadOnlyList<string> LocalEntries(ProxySettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);
        return LocalUrl(settings) is { } url
            ? new[] { "0.0.0.0/0=" + url, "::/0=" + url }
            : Array.Empty<string>();
    }

    /// <summary>
    /// The URL entries written for LAN clients. While Jellyfin listens on this machine only, they are the catch-all
    /// entries of <see cref="LocalEntries"/>. Otherwise a Jellyfin route's local name, when it has one, is given to
    /// LAN clients through an <c>internal</c> entry, so they too reach Jellyfin through the proxy by that name.
    /// </summary>
    /// <param name="settings">The proxy settings.</param>
    /// <param name="loopbackOnly">Whether Jellyfin listens on this machine only.</param>
    /// <returns>The entries, or none.</returns>
    public static IReadOnlyList<string> LanEntries(ProxySettings settings, bool loopbackOnly)
    {
        ArgumentNullException.ThrowIfNull(settings);
        if (loopbackOnly)
        {
            return LocalEntries(settings);
        }

        return HasLocalName(settings) && LocalUrl(settings) is { } url ? new[] { "internal=" + url } : Array.Empty<string>();
    }

    // Whether a Jellyfin route has a name of its own for the LAN.
    private static bool HasLocalName(ProxySettings settings)
        => settings.Routes.Where(r => r.Enabled && r.IsJellyfin)
            .SelectMany(r => r.LocalOnly ? new[] { r.Host, r.LocalHost } : new[] { r.LocalHost })
            .Select(HostnameMatcher.Normalize)
            .Any(n => n.Length > 0 && !n.StartsWith('*'));

    /// <summary>
    /// The address LAN clients reach Jellyfin at through the proxy: the local name of a Jellyfin route, over HTTPS
    /// when its route has a certificate and over HTTP otherwise, or the public name when there is no local one.
    /// </summary>
    /// <param name="settings">The proxy settings.</param>
    /// <returns>The URL, or null when no exact hostname is set.</returns>
    public static string? LocalUrl(ProxySettings settings)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var options = ProxyOptions.From(settings.Advanced);
        var routes = settings.Routes.Where(r => r.Enabled && r.IsJellyfin).ToList();
        var local = routes
            .Where(r => r.LocalOnly)
            .Select(r => (Route: r, Name: HostnameMatcher.Normalize(r.Host)))
            .Concat(routes.Select(r => (Route: r, Name: HostnameMatcher.Normalize(r.LocalHost))))
            .FirstOrDefault(c => c.Name.Length > 0 && !c.Name.StartsWith('*'));
        if (local.Route is null)
        {
            return PublicName(settings) is { } name ? "https://" + name : null;
        }

        var https = local.Route.Certificate.Mode != CertificateMode.None;
        var port = https ? options.HttpsPort : options.HttpPort;
        var standard = https ? ProxyOptions.PublicHttpsPort : ProxyOptions.PublicHttpPort;
        return (https ? "https://" : "http://") + local.Name + (port == standard ? string.Empty : ":" + port.ToString(CultureInfo.InvariantCulture));
    }

    /// <summary>
    /// Puts the <c>external</c> entry ahead of the catch-all entries written for LAN clients. Jellyfin weighs
    /// entries of the same range by their order, so an internet client then gets the public name.
    /// </summary>
    /// <param name="entries">The published server URL entries.</param>
    /// <returns>The entries, reordered.</returns>
    public static string[] ExternalFirst(IEnumerable<string> entries)
    {
        var list = (entries ?? Enumerable.Empty<string>()).ToList();
        return list.Where(IsExternal).Concat(list.Where(e => !IsExternal(e))).ToArray();
    }

    /// <summary>
    /// The LAN subnets of this machine's network interfaces, IPv4 and unique local IPv6, leaving out loopback,
    /// link-local, and the virtual interfaces Jellyfin is told to ignore, such as Docker's.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration, for its virtual interface names.</param>
    /// <returns>The subnets in CIDR form.</returns>
    public static IReadOnlyList<string> DetectLanSubnets(NetworkConfiguration network)
    {
        ArgumentNullException.ThrowIfNull(network);
        var skip = network.VirtualInterfaceNames.Concat(_virtualPrefixes)
            .Where(n => !string.IsNullOrWhiteSpace(n))
            .ToList();
        var subnets = new List<string>();
        NetworkInterface[] interfaces;
        try
        {
            interfaces = NetworkInterface.GetAllNetworkInterfaces();
        }
        catch (NetworkInformationException)
        {
            return subnets;
        }

        foreach (var nic in interfaces.Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback))
        {
            if (skip.Any(s => nic.Name.StartsWith(s, StringComparison.OrdinalIgnoreCase)))
            {
                continue;
            }

            foreach (var unicast in nic.GetIPProperties().UnicastAddresses)
            {
                if (LanSubnet(unicast.Address, unicast.PrefixLength) is { } subnet && !subnets.Contains(subnet, StringComparer.OrdinalIgnoreCase))
                {
                    subnets.Add(subnet);
                }
            }
        }

        return subnets;
    }

    /// <summary>
    /// The subnet an address is on when it is a LAN address: private IPv4, or unique local IPv6.
    /// </summary>
    /// <param name="address">The interface address.</param>
    /// <param name="prefixLength">Its prefix length.</param>
    /// <returns>The subnet in CIDR form, or null for any other address.</returns>
    public static string? LanSubnet(IPAddress address, int prefixLength)
    {
        ArgumentNullException.ThrowIfNull(address);
        var bytes = address.GetAddressBytes();
        var lan = address.AddressFamily == AddressFamily.InterNetwork
            ? bytes[0] == 10 || (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) || (bytes[0] == 192 && bytes[1] == 168)
            : address.AddressFamily == AddressFamily.InterNetworkV6 && (bytes[0] & 0xFE) == 0xFC;
        var max = bytes.Length * 8;
        if (!lan || prefixLength <= 0 || prefixLength > max)
        {
            return null;
        }

        for (var i = 0; i < bytes.Length; i++)
        {
            var keep = Math.Clamp(prefixLength - (i * 8), 0, 8);
            bytes[i] &= (byte)(0xFF << (8 - keep));
        }

        return new IPAddress(bytes) + "/" + prefixLength.ToString(CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// Whether every bind address is loopback, as binding to this machine only leaves them.
    /// </summary>
    /// <param name="addresses">Jellyfin's bind addresses.</param>
    /// <returns>True when there is at least one and all are loopback.</returns>
    public static bool IsLoopbackOnly(IEnumerable<string> addresses)
    {
        var list = (addresses ?? Enumerable.Empty<string>()).Where(a => !string.IsNullOrWhiteSpace(a)).ToList();
        return list.Count > 0 && list.All(a => IPAddress.TryParse(a, out var ip) && IPAddress.IsLoopback(ip));
    }

    // Loopback in each address family Jellyfin uses, so it binds nothing another machine can reach.
    private static string[] LoopbackBinds(NetworkConfiguration network)
    {
        var binds = new List<string>(2);
        if (network.EnableIPv4)
        {
            binds.Add("127.0.0.1");
        }

        if (network.EnableIPv6)
        {
            binds.Add("::1");
        }

        return binds.Count > 0 ? binds.ToArray() : new[] { "127.0.0.1" };
    }

    // Removes the entries for every client an apply wrote and brings back the administrator's own from before
    // it. Entries the administrator has changed since stay.
    private static string[] PutBackLocal(IEnumerable<string> current, NetworkSnapshot snapshot, IEnumerable<string>? written, bool removedAlready = false)
    {
        var entries = current.ToList();
        var mine = (written ?? Enumerable.Empty<string>()).Where(w => !string.IsNullOrEmpty(w)).ToList();
        if (entries.RemoveAll(e => mine.Contains(e, StringComparer.OrdinalIgnoreCase)) == 0 && !(removedAlready && mine.Count > 0))
        {
            return entries.ToArray();
        }

        entries.AddRange(snapshot.PublishedServerUriBySubnet.Where(e => !IsExternal(e) && !entries.Contains(e, StringComparer.OrdinalIgnoreCase)));
        return entries.ToArray();
    }

    // The LAN networks without the ones binding to this machine wrote. When they are no longer exactly those, the
    // administrator changed them since, and theirs stay.
    private static string[] WithoutWrittenSubnets(IEnumerable<string> current, NetworkSnapshot snapshot)
    {
        var list = current.Where(s => !string.IsNullOrWhiteSpace(s)).ToList();
        return snapshot.WrittenSubnets.Count > 0 && list.SequenceEqual(snapshot.WrittenSubnets, StringComparer.OrdinalIgnoreCase)
            ? Array.Empty<string>()
            : list.ToArray();
    }

    // Brings back an "all" entry the administrator had, which trusting the proxy removed, ahead of the rest as
    // the administrator had it.
    private static string[] WithAllEntries(List<string> entries, NetworkSnapshot snapshot)
        => snapshot.PublishedServerUriBySubnet
            .Where(e => IsAll(e) && !entries.Contains(e, StringComparer.OrdinalIgnoreCase))
            .Concat(entries)
            .ToArray();

    private static bool IsAll(string entry) => entry.StartsWith("all=", StringComparison.OrdinalIgnoreCase);

    private static bool IsExternal(string entry) => entry.StartsWith("external=", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The published server URLs: the administrator's own entries, with the internet's entry pointing at the
    /// public HTTPS name. Local clients keep reaching Jellyfin directly. A wildcard hostname cannot be
    /// advertised, so the first exact one is used.
    /// </summary>
    /// <param name="existing">The entries already configured.</param>
    /// <param name="settings">The proxy settings.</param>
    /// <param name="forLocalToo">Whether local clients are given the public address too.</param>
    /// <returns>The entries, in Jellyfin's <c>identifier=url</c> form.</returns>
    public static IEnumerable<string> PublishedUris(IEnumerable<string>? existing, ProxySettings settings, bool forLocalToo = false)
    {
        ArgumentNullException.ThrowIfNull(settings);
        var publicName = PublicName(settings);
        // While Jellyfin listens on this machine only, the administrator's own entries all go: each would send
        // someone to an address that no longer answers. An "all" entry goes too, since Jellyfin then ignores every
        // other entry. Undo brings them back.
        foreach (var entry in (existing ?? Enumerable.Empty<string>()).Where(e => publicName is null || !(IsExternal(e) || IsAll(e) || forLocalToo)))
        {
            yield return entry;
        }

        foreach (var entry in LanEntries(settings, forLocalToo))
        {
            yield return entry;
        }

        if (publicName is not null)
        {
            yield return ExternalEntry(settings);
        }
    }

    /// <summary>
    /// Jellyfin's address on this machine, from its network configuration: loopback when it listens there
    /// (which it does unless bound to specific addresses), otherwise its first bound address.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration.</param>
    /// <returns>The backend URL.</returns>
    public static Uri BackendUri(NetworkConfiguration network)
    {
        ArgumentNullException.ThrowIfNull(network);
        // With IPv4 off Jellyfin listens on IPv6 alone.
        var host = network.EnableIPv4 || !network.EnableIPv6 ? "127.0.0.1" : "[::1]";
        var bound = network.LocalNetworkAddresses
            .Select(a => IPAddress.TryParse(a, out var ip) ? ip : null)
            .OfType<IPAddress>()
            .ToList();
        if (bound.Count > 0 && !bound.Any(ip => ip.Equals(IPAddress.Loopback) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any)))
        {
            var first = bound[0];
            host = first.AddressFamily == AddressFamily.InterNetworkV6 ? "[" + first + "]" : first.ToString();
        }

        return new Uri("http://" + host + ":" + network.InternalHttpPort.ToString(CultureInfo.InvariantCulture) + "/");
    }

    /// <summary>
    /// Whether Jellyfin will honour the proxy's forwarding headers. Jellyfin ignores them entirely while its
    /// known-proxy list is empty, and then every proxied client looks like it is on this machine.
    /// </summary>
    /// <param name="network">Jellyfin's network configuration.</param>
    /// <returns>True when forwarding headers are honoured.</returns>
    public static bool TrustsForwarding(NetworkConfiguration network)
    {
        ArgumentNullException.ThrowIfNull(network);
        var proxies = network.KnownProxies.Where(p => !string.IsNullOrWhiteSpace(p)).ToList();
        if (proxies.Count == 0)
        {
            return false;
        }

        // ASP.NET trusts loopback once any proxy is listed. A backend reached on another address only trusts
        // the proxy if that address is listed itself.
        var backend = IPAddress.Parse(BackendUri(network).Host.Trim('[', ']'));
        return IPAddress.IsLoopback(backend) || proxies.Any(p => IPAddress.TryParse(p, out var ip) && ip.Equals(backend));
    }

    /// <summary>
    /// Finds this machine's LAN address: the first private IPv4 address on an interface that is up and
    /// has a gateway.
    /// </summary>
    /// <returns>The address, or null when none is found.</returns>
    public static IPAddress? DetectLanAddress()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .Select(n => n.GetIPProperties())
                .Where(p => p.GatewayAddresses.Any(g => !g.Address.Equals(IPAddress.Any)))
                .SelectMany(p => p.UnicastAddresses)
                .Select(u => u.Address)
                .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && IsPrivate(a));
        }
        catch (NetworkInformationException)
        {
            return null;
        }
    }

    /// <summary>
    /// A public address on this machine, such as a global IPv6 address or a VPS's own address, where anything
    /// listening on all interfaces can be reached from the internet without a router forwarding to it.
    /// </summary>
    /// <returns>The address, or null when the machine has none.</returns>
    public static IPAddress? DetectPublicAddress()
    {
        try
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
                .SelectMany(n => n.GetIPProperties().UnicastAddresses)
                .Select(u => u.Address)
                .FirstOrDefault(a => !a.IsIPv6LinkLocal && IPAddressClassifier.IsPublic(a));
        }
        catch (NetworkInformationException)
        {
            return null;
        }
    }

    private static bool IsPrivate(IPAddress address)
    {
        var b = address.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168);
    }
}
