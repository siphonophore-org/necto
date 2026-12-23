using System.Net;
using System.Net.Sockets;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Invites;

/// <summary>
/// Turns a request's remote address into the key the invite attempt limiter counts against.
/// </summary>
public static class ClientAddress
{
    /// <summary>
    /// Returns the limiter key for an address. IPv4 (including IPv4 mapped IPv6) is keyed by the full
    /// address. IPv6 is keyed by its /64 prefix, the block a single home or host is normally given, so a
    /// client cannot escape its limit by rotating through the addresses of its own prefix.
    /// </summary>
    /// <param name="address">The remote address, or null when unknown.</param>
    /// <returns>The key, or <c>null</c> when the address is unknown.</returns>
    public static string? Key(IPAddress? address)
    {
        if (address is null)
        {
            return null;
        }

        address = IpAddresses.Normalize(address);
        return address.AddressFamily == AddressFamily.InterNetworkV6 ? IpAddresses.NetworkOf(address, 64).ToString() : address.ToString();
    }

    /// <summary>
    /// Whether the address is loopback, private (RFC 1918 or IPv6 unique local) or link local: the kind of
    /// address a reverse proxy on the same host or network connects from.
    /// </summary>
    /// <param name="address">The address.</param>
    /// <returns><c>true</c> for a loopback, private or link local address.</returns>
    public static bool IsPrivate(IPAddress? address)
    {
        if (address is null)
        {
            return false;
        }

        // Not the IPv6 forms that only carry a private IPv4 address, nor the retired site local range.
        address = IpAddresses.Normalize(address);
        return address.AddressFamily == AddressFamily.InterNetworkV6
            ? IPAddress.IsLoopback(address) || address.IsIPv6LinkLocal || address.IsIPv6UniqueLocal
            : IpAddresses.KindOf(address) is AddressKind.Loopback or AddressKind.Private or AddressKind.LinkLocal;
    }
}
