using System;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Visitors;

/// <summary>
/// Decides whether a country may connect. Pure, so every case is unit-tested.
/// </summary>
public static class CountryRules
{
    /// <summary>
    /// Whether an internet connection from a country may proceed.
    /// </summary>
    /// <param name="options">The resolved options holding the rule.</param>
    /// <param name="databaseLoaded">Whether the location database is available.</param>
    /// <param name="countryCode">The two-letter country of the address, empty when the database does not know it.</param>
    /// <param name="serverCountry">The two-letter country this server is in, empty while unknown.</param>
    /// <param name="unplaceable">Whether the address hides where its visitor is, as <see cref="CannotPlace"/> tells.</param>
    /// <returns>True to allow.</returns>
    public static bool Allows(ProxyOptions options, bool databaseLoaded, string countryCode, string serverCountry = "", bool unplaceable = false)
    {
        ArgumentNullException.ThrowIfNull(options);
        if (options.CountryMode == CountryRuleMode.Off)
        {
            return true;
        }

        if (!databaseLoaded)
        {
            return !options.BlockWithoutDatabase;
        }

        // A tunnelling or reserved address could carry a visitor from anywhere past the rule. Until the server's
        // country is known the default rule cuts nobody off, these included.
        if (unplaceable)
        {
            return options.CountryMode == CountryRuleMode.ServerCountry && string.IsNullOrEmpty(serverCountry);
        }

        if (string.IsNullOrEmpty(countryCode))
        {
            return !options.BlockUnknownCountries;
        }

        var listed = options.Countries.Contains(countryCode, StringComparer.OrdinalIgnoreCase);

        // The server's own country plus any listed. Until the server's country is known there is nothing to
        // compare with, so nobody is cut off.
        if (options.CountryMode == CountryRuleMode.ServerCountry)
        {
            return string.IsNullOrEmpty(serverCountry) || listed || string.Equals(countryCode, serverCountry, StringComparison.OrdinalIgnoreCase);
        }

        return options.CountryMode == CountryRuleMode.Block ? !listed : listed;
    }

    /// <summary>
    /// Whether an internet address hides where its visitor is: neither public nor in a range a private network or a
    /// VPN hands out. Teredo, 6to4 and NAT64 around a private address, documentation and other reserved ranges are,
    /// while 6to4 and NAT64 around a public address are placed by that address.
    /// </summary>
    /// <param name="address">The client address.</param>
    /// <returns>True when no country can be told for it.</returns>
    public static bool CannotPlace(IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);
        var ip = NetworkClassifier.Normalize(address);
        return !IPAddressClassifier.IsPublic(ip) && !IsPrivateUse(ip);
    }

    // The ranges a home network, a VPN such as Tailscale, or a link hands out. The database never knows them, and
    // a visitor from one is someone the administrator let in.
    private static bool IsPrivateUse(IPAddress ip)
    {
        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            return IPAddress.IsLoopback(ip) || ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6UniqueLocal;
        }

        return ip.GetAddressBytes() switch
        {
            [10, ..] => true,
            [127, ..] => true,
            [100, >= 64 and <= 127, ..] => true,
            [169, 254, ..] => true,
            [172, >= 16 and <= 31, ..] => true,
            [192, 168, ..] => true,
            _ => false
        };
    }

    /// <summary>
    /// Whether a rule needs the location database.
    /// </summary>
    /// <param name="options">The resolved options.</param>
    /// <returns>True when country rules are on.</returns>
    public static bool NeedsDatabase(ProxyOptions options) => options?.CountryMode is CountryRuleMode.ServerCountry or CountryRuleMode.Block or CountryRuleMode.AllowOnly;

    /// <summary>
    /// The location database detail to keep loaded: what the history asks for, and at least country
    /// detail while something needs countries, such as the country rules.
    /// </summary>
    /// <param name="people">The history's detail.</param>
    /// <param name="rulesOn">Whether something needs country detail, such as the country rules or the WireGuard map layers.</param>
    /// <returns>The detail to load.</returns>
    public static LocationDetail RequiredDetail(LocationDetail people, bool rulesOn)
        => people == LocationDetail.Off && rulesOn ? LocationDetail.Country : people;
}
