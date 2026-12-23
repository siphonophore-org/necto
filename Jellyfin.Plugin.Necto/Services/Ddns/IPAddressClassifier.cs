using System;
using System.Net;
using System.Net.Sockets;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Ddns;

/// <summary>
/// Classifies an IP address as public or internal (private, loopback, link local, CGNAT, or otherwise
/// reserved). Shared by detection and the update decision so both judge an address the same way.
/// </summary>
public static class IPAddressClassifier
{
    /// <summary>Returns whether the address is a public, globally routable address.</summary>
    /// <param name="address">The address to classify.</param>
    /// <returns>True when the address is public, false when it is internal or reserved.</returns>
    public static bool IsPublic(IPAddress address)
        => IpAddresses.KindOf(address) == AddressKind.Public;

    /// <summary>
    /// The IPv4 address an IPv6 one carries, which a translator or tunnel would reach: NAT64 (the well-known and
    /// local-use prefixes), the deprecated IPv4-compatible form, and 6to4.
    /// </summary>
    /// <param name="address">The address.</param>
    /// <returns>The IPv4 address inside, or null when there is none.</returns>
    public static IPAddress? EmbeddedIPv4(IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);
        if (address.AddressFamily != AddressFamily.InterNetworkV6 || address.IsIPv4MappedToIPv6)
        {
            return null;
        }

        var b = address.GetAddressBytes();
        if ((b[0] == 0x00 && b[1] == 0x64 && b[2] == 0xFF && b[3] == 0x9B) || b.AsSpan(0, 12).IndexOfAnyExcept((byte)0) < 0)
        {
            return new IPAddress(b[12..16]);
        }

        return b[0] == 0x20 && b[1] == 0x02 ? new IPAddress(b[2..6]) : null;
    }
}
