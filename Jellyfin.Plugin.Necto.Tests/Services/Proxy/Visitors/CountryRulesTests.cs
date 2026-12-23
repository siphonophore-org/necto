using System.Collections.Generic;
using Xunit;
using Jellyfin.Plugin.Necto.Configuration.Ddns;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers.Implementations;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Acme;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Jellyfin.Plugin.Necto.Api.Ddns;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy.Visitors;

/// <summary>
/// Country rules: which internet connections are allowed, and the safe behaviour around missing data.
/// </summary>
public class CountryRulesTests
{
    private static ProxyOptions Options(CountryRuleMode mode, bool blockUnknown = false, bool blockWithoutDb = false, params string[] countries)
        => ProxyOptions.From(new ProxyAdvancedSettings
        {
            CountryMode = mode,
            Countries = new List<string>(countries),
            BlockUnknownCountries = blockUnknown,
            BlockWithoutDatabase = blockWithoutDb
        });

    [Fact]
    public void Off_AllowsEverything()
    {
        var o = Options(CountryRuleMode.Off, true, true, "RU");
        Assert.True(CountryRules.Allows(o, true, "RU"));
        Assert.True(CountryRules.Allows(o, false, string.Empty));
        Assert.False(CountryRules.NeedsDatabase(o));
    }

    [Fact]
    public void Block_RefusesListedOnly()
    {
        var o = Options(CountryRuleMode.Block, countries: new[] { "RU", "CN" });
        Assert.False(CountryRules.Allows(o, true, "RU"));
        Assert.False(CountryRules.Allows(o, true, "cn"));
        Assert.True(CountryRules.Allows(o, true, "US"));
    }

    [Fact]
    public void AllowOnly_RefusesEverythingElse()
    {
        var o = Options(CountryRuleMode.AllowOnly, countries: new[] { "US", "CA" });
        Assert.True(CountryRules.Allows(o, true, "US"));
        Assert.False(CountryRules.Allows(o, true, "DE"));
    }

    /// <summary>
    /// Tunnelling and reserved addresses cannot be placed, while private ranges a home network or VPN hands out, and
    /// 6to4 and NAT64 around a public address, can be judged as before.
    /// True: Teredo and its kind are told apart from a Tailscale or LAN visitor.
    /// False: a Teredo visitor slips past the country rule, or a VPN user is refused.
    /// </summary>
    [Theory]
    [InlineData("2001:0:4136:e378::1", true)]
    [InlineData("2002:0a00:0001::1", true)]
    [InlineData("64:ff9b::10.0.0.1", true)]
    [InlineData("64:ff9b:1::1", true)]
    [InlineData("198.51.100.4", true)]
    [InlineData("4000::1", true)]
    [InlineData("2002:0808:0808::1", false)]
    [InlineData("64:ff9b::8.8.8.8", false)]
    [InlineData("8.8.8.8", false)]
    [InlineData("100.100.1.2", false)]
    [InlineData("10.1.2.3", false)]
    [InlineData("fd7a:115c:a1e0::1", false)]
    [InlineData("fe80::1", false)]
    [InlineData("::ffff:192.168.1.4", false)]
    [InlineData("fec0::1", false)]
    [InlineData("::1", false)]
    [InlineData("169.254.1.1", false)]
    [InlineData("224.0.0.1", true)]
    public void CannotPlace_TunnelsAndReservedRanges(string address, bool expected)
        => Assert.Equal(expected, CountryRules.CannotPlace(System.Net.IPAddress.Parse(address)));

    /// <summary>
    /// With a country rule on and the database loaded, an address that cannot be placed is refused, whatever
    /// Refuse unknown places says. Until the server's country is known the default rule still refuses nobody.
    /// True: a visitor over Teredo cannot pass a rule by hiding where it is.
    /// False: tunnelling past the country rule works, or the default rule shuts everyone out before it knows the country.
    /// </summary>
    [Fact]
    public void Unplaceable_IsRefusedWhileARuleIsOn()
    {
        Assert.False(CountryRules.Allows(Options(CountryRuleMode.ServerCountry), true, string.Empty, "US", unplaceable: true));
        Assert.False(CountryRules.Allows(Options(CountryRuleMode.Block, countries: "RU"), true, string.Empty, "US", unplaceable: true));
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.Block, countries: "RU"), true, string.Empty, "US"));
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.ServerCountry), true, string.Empty, string.Empty, unplaceable: true));
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.Off), true, string.Empty, "US", unplaceable: true));
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.ServerCountry), false, string.Empty, "US", unplaceable: true));
    }

    [Fact]
    public void UnknownAddresses_AllowedUnlessSet()
    {
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.AllowOnly, countries: "US"), true, string.Empty));
        Assert.False(CountryRules.Allows(Options(CountryRuleMode.AllowOnly, blockUnknown: true, countries: "US"), true, string.Empty));
    }

    [Fact]
    public void MissingDatabase_FailsOpenUnlessSet()
    {
        // Without the database nothing is known; the default lets everyone in rather than shutting everyone out.
        Assert.True(CountryRules.Allows(Options(CountryRuleMode.AllowOnly, countries: "US"), false, string.Empty));
        Assert.False(CountryRules.Allows(Options(CountryRuleMode.AllowOnly, blockWithoutDb: true, countries: "US"), false, string.Empty));
    }

    [Theory]
    [InlineData(LocationDetail.Off, false, LocationDetail.Off)]
    [InlineData(LocationDetail.Off, true, LocationDetail.Country)]
    [InlineData(LocationDetail.City, true, LocationDetail.City)]
    [InlineData(LocationDetail.Country, false, LocationDetail.Country)]
    public void RulesKeepTheDatabaseLoaded(LocationDetail people, bool rulesOn, LocationDetail expected)
        => Assert.Equal(expected, CountryRules.RequiredDetail(people, rulesOn));

    [Fact]
    public void Validator_NormalizesCodesAndNeedsACountryToAllow()
    {
        var s = new ProxySettings();
        s.Advanced.CountryMode = CountryRuleMode.AllowOnly;
        s.Advanced.Countries = new List<string> { " us", "US", "Canada", "x1", "ca" };
        ProxySettingsValidator.Normalize(s);
        Assert.Equal(new[] { "US", "CA" }, s.Advanced.Countries);
        Assert.Empty(ProxySettingsValidator.Validate(s));

        s.Advanced.Countries = new List<string>();
        Assert.Contains(ProxySettingsValidator.Validate(s), e => e.Contains("at least one country", System.StringComparison.Ordinal));
    }
}
