using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using Jellyfin.Database.Implementations.Entities;
using Siphonophore.Stolon;
using MediaBrowser.Model.Activity;
using Microsoft.Extensions.Logging;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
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
using Jellyfin.Plugin.Necto.Api.Proxy;
using Jellyfin.Plugin.Necto.Tests.Fakes;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy.Visitors;

/// <summary>
/// The block list and the server-country rule: what is refused, and what is buffered for the history.
/// </summary>
public sealed class BlockingTests : IDisposable
{
    private readonly string _dir = Path.Join(Path.GetTempPath(), "remoteaccess-block-" + Guid.NewGuid().ToString("N"));
    private readonly BlockFilter _filter;
    private readonly BanList _bans;
    private readonly VisitorStore _store;

    public BlockingTests()
    {
        Directory.CreateDirectory(_dir);
        var http = Stubs.NoHttp();
        var paths = Stubs.Paths(_dir);
        var geo = new GeoIpService(new ProxyPaths(_dir), http, NullLogger<GeoIpService>.Instance);
        var server = new ServerLocation(
            new IPDetectionService(http, NullLogger<IPDetectionService>.Instance),
            new StatusStoreService(paths, NullLogger<StatusStoreService>.Instance),
            geo,
            NullLogger<ServerLocation>.Instance);
        _store = new VisitorStore(new ProxyPaths(_dir), NullLogger<VisitorStore>.Instance);
        _bans = new BanList(_store, geo, NullLogger<BanList>.Instance);
        _filter = new BlockFilter(geo, server, _bans, NullLogger<BlockFilter>.Instance);
    }

    public void Dispose()
    {
        try
        {
            Directory.Delete(_dir, recursive: true);
        }
        catch (IOException)
        {
            // A file still held open is left for the system's temporary-file cleanup.
        }
    }

    [Fact]
    public void BlockedAddress_IsRefusedAndBuffered()
    {
        var runtime = Runtime(CountryRuleMode.Off, "203.0.113.0/24", "198.51.100.9");
        Assert.False(_filter.Allow(IPAddress.Parse("203.0.113.40"), runtime));
        Assert.False(_filter.Allow(IPAddress.Parse("203.0.113.40"), runtime));
        Assert.False(_filter.Allow(IPAddress.Parse("198.51.100.9"), runtime));
        Assert.True(_filter.Allow(IPAddress.Parse("198.51.100.10"), runtime));

        var drained = _filter.Drain();
        Assert.Equal(2, drained.Count);
        var repeat = Assert.Single(drained, d => d.Ip == "203.0.113.40");
        Assert.Equal(2, repeat.Attempts);
        Assert.Equal(BlockReason.Address, repeat.Reason);
        Assert.Empty(_filter.Drain());
    }

    [Fact]
    public void Ban_AfterTooManyFailures_RefusesUntilLifted()
    {
        var runtime = Runtime(CountryRuleMode.Off);
        var options = runtime.Options with { BanFailures = 3 };
        var ip = IPAddress.Parse("203.0.113.66");

        _bans.RecordFailure(ip, options);
        _bans.RecordFailure(ip, options);
        Assert.True(_filter.Allow(ip, runtime));

        _bans.RecordFailure(ip, options);
        Assert.False(_filter.Allow(ip, runtime));
        var ban = Assert.Single(_bans.Active());
        Assert.Equal(3, ban.Failures);
        Assert.NotNull(ban.UntilUtc);
        Assert.Equal(BlockReason.Ban, Assert.Single(_filter.Drain()).Reason);

        // A ban is saved, so a restart keeps it.
        var reloaded = new BanList(_store, new GeoIpService(new ProxyPaths(_dir), Stubs.NoHttp(), NullLogger<GeoIpService>.Instance), NullLogger<BanList>.Instance);
        Assert.True(reloaded.IsBanned(ip));

        Assert.True(_bans.Unban("203.0.113.66"));
        Assert.True(_filter.Allow(ip, runtime));
        Assert.False(_bans.Unban("203.0.113.66"));
        Assert.Empty(_store.GetBans());
    }

    [Fact]
    public void Ban_OffAtZero_AndForeverAtZeroMinutes()
    {
        var ip = IPAddress.Parse("203.0.113.67");
        var off = Runtime(CountryRuleMode.Off).Options with { BanFailures = 0 };
        for (var i = 0; i < 10; i++)
        {
            _bans.RecordFailure(ip, off);
        }

        Assert.False(_bans.IsBanned(ip));

        var forever = off with { BanFailures = 1, BanMinutes = 0 };
        _bans.RecordFailure(ip, forever);
        Assert.Null(Assert.Single(_bans.Active()).UntilUtc);
    }

    [Fact]
    public void Ban_ExpiredBanIsLiftedAndPruned()
    {
        var now = DateTime.UtcNow;
        _store.SaveBan(new Ban { Ip = "203.0.113.68", Failures = 5, BannedUtc = now.AddHours(-2), UntilUtc = now.AddHours(-1) });
        var bans = new BanList(_store, new GeoIpService(new ProxyPaths(_dir), Stubs.NoHttp(), NullLogger<GeoIpService>.Instance), NullLogger<BanList>.Instance);
        Assert.False(bans.IsBanned(IPAddress.Parse("203.0.113.68")));
        Assert.Empty(bans.Active());

        _store.SaveBan(new Ban { Ip = "203.0.113.69", Failures = 5, BannedUtc = now.AddHours(-2), UntilUtc = now.AddHours(-1) });
        _store.Prune(90);
        Assert.Empty(_store.GetBans());
    }

    [Fact]
    public void Ban_IsWrittenToTheActivityLog()
    {
        var entries = new List<ActivityLog>();
                var activity = Stubs.Activity(entries.Add);
        var geo = new GeoIpService(new ProxyPaths(_dir), Stubs.NoHttp(), NullLogger<GeoIpService>.Instance);
        var bans = new BanList(_store, geo, NullLogger<BanList>.Instance, activity);
        var options = Runtime(CountryRuleMode.Off).Options with { BanFailures = 2, BanMinutes = 30 };

        bans.RecordFailure(IPAddress.Parse("203.0.113.70"), options);
        Assert.Empty(entries);
        bans.RecordFailure(IPAddress.Parse("203.0.113.70"), options);

        var entry = Assert.Single(entries);
        Assert.Equal("Address banned", entry.Name);
        Assert.Equal("Necto.Proxy.AddressBanned", entry.Type);
        Assert.Equal("203.0.113.70 banned for 30 minutes after 2 failed sign-ins from an unknown country", entry.ShortOverview);
    }

    [Fact]
    public void Bans_PastFiveAMinute_AreSummedByCountry()
    {
        var entries = new List<ActivityLog>();
                var activity = Stubs.Activity(e => { lock (entries) { entries.Add(e); } });
        var geo = new GeoIpService(new ProxyPaths(_dir), Stubs.NoHttp(), NullLogger<GeoIpService>.Instance);
        var summary = new ActivitySummary(activity);
        var bans = new BanList(_store, geo, NullLogger<BanList>.Instance, activity, summary);
        var options = Runtime(CountryRuleMode.Off).Options with { BanFailures = 1, BanMinutes = 30 };

        for (var i = 1; i <= 8; i++)
        {
            bans.RecordFailure(IPAddress.Parse("198.51.100." + i), options);
        }

        // Five are written one by one, unless the minute turned over between them, and the rest wait in the summary.
        summary.Dispose();
        lock (entries)
        {
            var summed = entries.Where(e => e.Name.StartsWith("Client", StringComparison.Ordinal)).ToList();
            var single = entries.Where(e => e.Name == "Address banned").ToList();
            Assert.True(single.Count >= 5);
            Assert.Equal(8, single.Count + summed.Sum(e => int.Parse(e.ShortOverview!.Split(' ')[1], System.Globalization.CultureInfo.InvariantCulture)));
            if (single.Count == 5)
            {
                var entry = Assert.Single(summed);
                Assert.Equal("Clients banned", entry.Name);
                Assert.Equal("Necto.Proxy.AddressBanned", entry.Type);
                Assert.Equal(LogLevel.Warning, entry.LogSeverity);
                Assert.Equal("Banned 3 clients after failed sign-ins from an unknown country (3)", entry.ShortOverview);
            }
        }
    }

    [Fact]
    public void Ban_CoversTheWholeIPv6Slash64()
    {
        var runtime = Runtime(CountryRuleMode.Off);
        var options = runtime.Options with { BanFailures = 3 };

        // Three guesses from three addresses in one /64 are one client.
        Assert.False(_bans.RecordFailure(IPAddress.Parse("2001:db8:1:2::a"), options));
        Assert.False(_bans.RecordFailure(IPAddress.Parse("2001:db8:1:2::b"), options));
        Assert.True(_bans.RecordFailure(IPAddress.Parse("2001:db8:1:2::c"), options));

        Assert.False(_filter.Allow(IPAddress.Parse("2001:db8:1:2:ffff::1"), runtime));
        Assert.True(_filter.Allow(IPAddress.Parse("2001:db8:1:3::1"), runtime));
        Assert.Equal("2001:db8:1:2::/64", Assert.Single(_bans.Active()).Ip);
        Assert.True(_bans.Unban("2001:db8:1:2::/64"));
    }

    [Fact]
    public void Ban_FullTrackerKeepsEveryonesCounts()
    {
        // Filling the tracker with fresh addresses must not reset the count of an address already guessing.
        var options = Runtime(CountryRuleMode.Off).Options with { BanFailures = 2 };
        var attacker = IPAddress.Parse("203.0.113.90");
        _bans.RecordFailure(attacker, options);
        for (var i = 0; i < 10_000; i++)
        {
            _bans.RecordFailure(new IPAddress(new byte[] { 10, (byte)(i >> 16), (byte)(i >> 8), (byte)i }), options with { BanFailures = 100 });
        }

        Assert.True(_bans.RecordFailure(attacker, options));
    }

    [Fact]
    public void Validator_RefusesUnknownEnumValues()
    {
        var s = new ProxySettings();
        s.Advanced.CountryMode = (CountryRuleMode)9;
        var route = new ProxyRoute { Host = "media.example.com" };
        route.Certificate.Mode = (CertificateMode)7;
        var errors = ProxySettingsValidator.Validate(s).Concat(ProxySettingsValidator.ValidateRoute(route, Array.Empty<ProxyRoute>())).ToList();
        Assert.Contains(errors, e => e.StartsWith("Country rule", StringComparison.Ordinal));
        Assert.Contains(errors, e => e.StartsWith("Certificate source", StringComparison.Ordinal));
    }

    [Fact]
    public void Ban_DefaultsAreOnAndAnHour()
    {
        var o = ProxyOptions.From(new ProxyAdvancedSettings());
        Assert.Equal((5, 10, 60), (o.BanFailures, o.BanWindowMinutes, o.BanMinutes));
    }

    [Fact]
    public void ServerCountry_WithoutDatabase_AllowsByDefault()
    {
        // The default rule must never shut everyone out while the database or the server's country is unknown.
        var runtime = Runtime(CountryRuleMode.ServerCountry);
        Assert.True(_filter.Allow(IPAddress.Parse("198.51.100.10"), runtime));
        Assert.Empty(_filter.Drain());
    }

    [Fact]
    public void ServerCountry_AllowsOnlyTheServersCountry()
    {
        var o = ProxyOptions.From(new ProxyAdvancedSettings { CountryMode = CountryRuleMode.ServerCountry });
        Assert.True(CountryRules.NeedsDatabase(o));
        Assert.True(CountryRules.Allows(o, true, "US", "US"));
        Assert.True(CountryRules.Allows(o, true, "us", "US"));
        Assert.False(CountryRules.Allows(o, true, "DE", "US"));
        Assert.True(CountryRules.Allows(o, true, "DE", string.Empty));
        Assert.True(CountryRules.Allows(o, true, string.Empty, "US"));

        // Listed countries are allowed alongside the server's own.
        var extra = ProxyOptions.From(new ProxyAdvancedSettings { CountryMode = CountryRuleMode.ServerCountry, Countries = new List<string> { "DE" } });
        Assert.True(CountryRules.Allows(extra, true, "DE", "US"));
        Assert.False(CountryRules.Allows(extra, true, "FR", "US"));
    }

    [Fact]
    public void ServerCountry_IsTheDefault()
        => Assert.Equal(CountryRuleMode.ServerCountry, ProxyOptions.From(new ProxyAdvancedSettings()).CountryMode);

    [Fact]
    public void Validator_ChecksBlockedAddresses()
    {
        var s = new ProxySettings();
        s.Advanced.BlockedAddresses = new List<string> { " 203.0.113.7 ", "203.0.113.7", "", "2001:db8::/32", "nope" };
        ProxySettingsValidator.Normalize(s);
        Assert.Equal(new[] { "203.0.113.7", "2001:db8::/32", "nope" }, s.Advanced.BlockedAddresses);
        Assert.Contains(ProxySettingsValidator.Validate(s), e => e.Contains("\"nope\"", StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("203.0.113.7", "203.0.113.7", true)]
    [InlineData("203.0.113.7/32", "203.0.113.7", true)]
    [InlineData("203.0.113.0/24", "203.0.113.7", false)]
    [InlineData("2001:db8::1", "2001:db8::1", true)]
    [InlineData("2001:db8::/64", "2001:db8::1", false)]
    [InlineData("203.0.113.8", "203.0.113.7", false)]
    public void BlockGuard_NamesOnlyOneAddress(string entry, string ip, bool expected)
        => Assert.Equal(expected, Jellyfin.Plugin.Necto.Api.Proxy.BlockGuard.NamesOnly(entry, Jellyfin.Plugin.Necto.Api.Proxy.BlockGuard.Single(IPAddress.Parse(ip))));

    [Fact]
    public void FullTracker_StillCountsANewAddress()
    {
        // An attacker keeps the tracker full with one failure from each of many addresses, then guesses from
        // one more. That address must still be counted and banned.
        var options = Runtime(CountryRuleMode.Off).Options with { BanFailures = 5, BanWindowMinutes = 10 };
        for (var i = 0; i < 20_000; i++)
        {
            _bans.RecordFailure(new IPAddress(new byte[] { 198, 18, (byte)(i >> 8), (byte)i }), options);
        }

        var guesser = IPAddress.Parse("203.0.113.200");
        var banned = false;
        for (var i = 0; i < 5; i++)
        {
            banned = _bans.RecordFailure(guesser, options);
        }

        Assert.True(banned);
        Assert.True(_bans.IsBanned(guesser));
    }

    /// <summary>
    /// A relay address meets its bans, but the block list and country rules, which cannot see the real visitor, skip it.
    /// True: a ban on a tunnel's address holds, and a block list range covering it does not cut off every visitor.
    /// False: a relay escapes bans, or a rule meant for strangers refuses everyone behind the tunnel.
    /// </summary>
    [Fact]
    public void Relay_MeetsBansButSkipsTheBlockListAndCountries()
    {
        // Refuse without the database turns the country rule against every address here, which no database places.
        var runtime = Runtime(CountryRuleMode.AllowOnly, new[] { "172.17.0.1" }, true, "172.17.0.0/16");
        var relay = IPAddress.Parse("172.17.0.1");
        Assert.True(_filter.Allow(relay, runtime));
        Assert.False(_filter.Allow(IPAddress.Parse("172.17.0.9"), runtime));
        Assert.False(_filter.Allow(IPAddress.Parse("198.51.100.20"), runtime));

        var options = runtime.Options with { BanFailures = 2 };
        _bans.RecordFailure(relay, options);
        _bans.RecordFailure(relay, options);
        Assert.False(_filter.Allow(relay, runtime));
    }

    /// <summary>
    /// With a country rule on, an address the location database cannot place stays allowed while the database is
    /// missing, and a relay is never judged by country.
    /// True: the default rule never shuts everyone out before the database loads.
    /// False: tunnelling addresses or relays are refused while nothing can be known about them.
    /// </summary>
    [Fact]
    public void Unplaceable_WaitsForTheDatabase()
    {
        var runtime = Runtime(CountryRuleMode.Block, new[] { "10.9.9.9" }, false);
        Assert.True(_filter.Allow(IPAddress.Parse("2001:0:4136:e378::1"), runtime));
        Assert.True(_filter.Allow(IPAddress.Parse("10.9.9.9"), runtime));
        Assert.Empty(_filter.Drain());
    }

    private static ProxyRuntime Runtime(CountryRuleMode mode, params string[] blocked) => Runtime(mode, Array.Empty<string>(), false, blocked);

    private static ProxyRuntime Runtime(CountryRuleMode mode, string[] relays, bool blockWithoutDatabase, params string[] blocked)
    {
        var settings = new ProxySettings { Enabled = true, Routes = TestRoutes.Of("media.example.com") };
        settings.Advanced.CountryMode = mode;
        settings.Advanced.RelayAddresses = new List<string>(relays);
        settings.Advanced.BlockWithoutDatabase = blockWithoutDatabase;
        settings.Advanced.BlockedAddresses = new List<string>(blocked);
        ProxySettingsValidator.Normalize(settings);
        var view = new JellyfinNetworkView(new Uri("http://127.0.0.1:8097/"), string.Empty, true, 8097, 0);
        return ProxyRuntimeFactory.Build(settings, view, _ => false, httpsAvailable: true);
    }
}
