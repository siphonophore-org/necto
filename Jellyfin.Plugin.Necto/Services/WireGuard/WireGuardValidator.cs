using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.Necto.Configuration.WireGuard;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.WireGuard;

/// <summary>
/// Refuses WireGuard settings that could not run. The pages check the same things, but settings can arrive from any
/// API client.
/// </summary>
public static partial class WireGuardValidator
{
    /// <summary>
    /// Checks the WireGuard settings of a configuration save, and keeps the stored peers, connections, and host keys,
    /// which only the WireGuard routes change. A page that read the settings earlier never undoes a peer added since.
    /// A tunnel subnet that would leave a stored peer outside it is refused.
    /// </summary>
    /// <param name="incoming">The settings about to be saved, or null.</param>
    /// <param name="stored">The settings in effect.</param>
    /// <returns>The settings to save.</returns>
    /// <exception cref="ArgumentException">When a setting is not valid, or a stored peer is outside the subnet.</exception>
    public static WireGuardSettings Saving(WireGuardSettings? incoming, WireGuardSettings? stored)
    {
        var result = incoming ?? new WireGuardSettings();
        stored ??= new WireGuardSettings();
        result.Peers = stored.Peers;
        result.Connections = stored.Connections;
        result.HostPrivateKey = stored.HostPrivateKey;
        result.HostPublicKey = stored.HostPublicKey;
        Validate(result);
        ValidateAddresses(result);
        return result;
    }

    /// <summary>Checks the settings, before keys and addresses are filled in.</summary>
    /// <param name="config">The incoming configuration.</param>
    /// <param name="language">The language of the reason a refusal gives, or <c>null</c> for the server's.</param>
    /// <exception cref="ArgumentException">When a setting is not valid.</exception>
    public static void Validate(WireGuardSettings config, string? language = null)
    {
        ArgumentNullException.ThrowIfNull(config);

        if (config.HostEnabled && !SidecarConfigBuilder.TryHostAddress(config.TunnelSubnet, out _))
        {
            throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorTunnelSubnet));
        }

        if (config.ListenPort is < 1 or > 65535)
        {
            throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorListenPort));
        }

        if (config.Mtu is < 1280 or > 1500)
        {
            throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorMtu));
        }

        if (config.Keepalive is < 0 or > 3600)
        {
            throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorKeepalive));
        }

        if (config.DnsEnabled)
        {
            if (!DnsNamePattern().IsMatch(config.DnsName.Trim().TrimEnd('.')))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorDnsName));
            }

            var upstreams = config.DnsUpstreams.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
            if (upstreams.Length == 0 || upstreams.Any(u => !IPEndPoint.TryParse(u, out _)))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorDnsUpstreams));
            }
        }

        var limits = new long[]
        {
            config.PeerDownloadMbps, config.PeerUploadMbps, config.PeerDataLimit,
            config.ConnectionDownloadMbps, config.ConnectionUploadMbps, config.ConnectionDataLimit
        }
            .Concat(config.Peers.SelectMany(p => new long?[] { p.DownloadMbps, p.UploadMbps, p.DataLimit }).OfType<long>())
            .Concat(config.Connections.SelectMany(c => new long?[] { c.DownloadMbps, c.UploadMbps, c.DataLimit }).OfType<long>());
        if (limits.Any(l => l < 0))
        {
            throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorNegativeLimit));
        }
    }

    /// <summary>Checks peer and connection addresses, after empty ones are filled in.</summary>
    /// <param name="config">The incoming configuration.</param>
    /// <param name="language">The language of the reason a refusal gives, or <c>null</c> for the server's.</param>
    /// <exception cref="ArgumentException">When an address is not valid or is used twice.</exception>
    public static void ValidateAddresses(WireGuardSettings config, string? language = null)
    {
        ArgumentNullException.ThrowIfNull(config);

        var seen = new HashSet<IPAddress>();
        var ids = new HashSet<Guid>();
        var keys = new HashSet<string>(StringComparer.Ordinal);
        if (!string.IsNullOrEmpty(config.HostPublicKey))
        {
            keys.Add(config.HostPublicKey);
        }

        // With no valid subnet, IsPeerAddress below refuses every peer, so the overlap check has nothing to add.
        var hasTunnel = IPNetwork.TryParse((config.TunnelSubnet ?? string.Empty).Trim(), out var tunnel);
        foreach (var peer in config.Peers)
        {
            if (!ids.Add(peer.Id))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorPeerIdTaken, peer.Id));
            }

            if (!SidecarConfigBuilder.IsPeerAddress(config.TunnelSubnet, peer.Address))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorPeerAddress, peer.Address, config.TunnelSubnet));
            }

            // Compared as addresses, so 10.66.0.2 and " 10.66.0.2" are one address.
            if (!seen.Add(IPAddress.Parse(peer.Address.Trim())))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorAddressTaken, peer.Address));
            }

            // Two peers on one key would share one session, and the second would take the first's routes.
            if (!string.IsNullOrEmpty(peer.PublicKey) && !keys.Add(peer.PublicKey))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorPublicKeyTaken, peer.Name));
            }

            foreach (var subnet in peer.RoutedSubnets)
            {
                if (!IPNetwork.TryParse(subnet, out var child))
                {
                    throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorChildNetwork, peer.Name));
                }

                // A child network over the tunnel would let the peer send as other peers' addresses.
                if (hasTunnel && Overlaps(child, tunnel))
                {
                    throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorChildOverlaps, peer.Name));
                }
            }
        }

        var connectionIds = new HashSet<Guid>();
        foreach (var connection in config.Connections)
        {
            if (!connectionIds.Add(connection.Id))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorConnectionIdTaken, connection.Id));
            }

            if (!string.IsNullOrEmpty(connection.Address) && !IPAddress.TryParse(connection.Address, out _))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorConnectionAddress, connection.Name));
            }

            var ports = connection.Forwards.Select(f => f.LocalPort).ToList();
            if (ports.Distinct().Count() != ports.Count
                || config.Connections.Where(c => c != connection).SelectMany(c => c.Forwards).Any(f => ports.Contains(f.LocalPort)))
            {
                throw new ArgumentException(ServerText.In(language, TranslationKeys.WireGuardErrorLocalPortTaken, connection.Name));
            }
        }
    }

    // Whether two networks share any address. One of two IPv4 networks always holds the other's base
    // address when they overlap.
    private static bool Overlaps(IPNetwork a, IPNetwork b)
        => a.BaseAddress.AddressFamily == b.BaseAddress.AddressFamily && b.PrefixLength > 0
            && (a.Contains(b.BaseAddress) || b.Contains(a.BaseAddress));

    // One or more labels of letters, digits, and hyphens, separated by dots.
    [GeneratedRegex(@"^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$")]
    private static partial Regex DnsNamePattern();
}
