using System;
using System.Linq;
using System.Net;
using Jellyfin.Plugin.Necto.Api.Proxy;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// Hiding a route from search engines, and dismissing the looks-local notice.
/// </summary>
public sealed class SearchEnginesTests
{
    private const string Googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    private const string Firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:128.0) Gecko/20100101 Firefox/128.0";
    private static readonly JellyfinNetworkView Jellyfin = new(new Uri("http://127.0.0.1:8096/"), string.Empty, true, 8096, 0);

    private static ProxyRuntime Runtime(bool hide)
    {
        var settings = new ProxySettings
        {
            Enabled = true,
            Routes = { new ProxyRoute { Host = "media.example.com", HideFromSearch = hide } }
        };
        ProxySettingsValidator.Normalize(settings);
        return ProxyRuntimeFactory.Build(settings, Jellyfin with { TrustsForwarding = true }, _ => false, httpsAvailable: true);
    }

    private static RequestDecision Decide(ProxyRuntime runtime, bool local, string path, string userAgent)
        => RequestPolicy.Decide(runtime, new RequestFacts(local, true, "media.example.com", "GET", path, QueryString.Empty, userAgent), new Http01ChallengeStore());

    /// <summary>
    /// Crawlers that name themselves are known, and browsers and Jellyfin apps are not.
    /// True: Googlebot, GPTBot and ClaudeBot are crawlers.
    /// False: a browser, a Jellyfin app or a link preview bot would be refused.
    /// </summary>
    [Fact]
    public void IsCrawler_KnowsCrawlersThatNameThemselves()
    {
        Assert.True(SearchEngines.IsCrawler(Googlebot));
        Assert.True(SearchEngines.IsCrawler("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)"));
        Assert.True(SearchEngines.IsCrawler("Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"));
        Assert.False(SearchEngines.IsCrawler(Firefox));
        Assert.False(SearchEngines.IsCrawler("Swiftfin/1.3 (iOS 18.0; iPhone)"));
        Assert.False(SearchEngines.IsCrawler("Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)"));
        Assert.False(SearchEngines.IsCrawler(string.Empty));
        Assert.False(SearchEngines.IsCrawler(null));
    }

    /// <summary>
    /// A hidden route answers robots.txt itself and refuses internet crawlers, and leaves everyone else alone.
    /// True: robots.txt is answered, a crawler is refused, and a browser and a local crawler go through.
    /// False: a route that is not hidden would answer the same.
    /// </summary>
    [Fact]
    public void Decide_HiddenRouteAnswersRobotsAndRefusesCrawlers()
    {
        var hidden = Runtime(hide: true);
        Assert.Equal(RequestAction.Robots, Decide(hidden, false, "/robots.txt", Firefox).Action);
        Assert.Equal(RequestAction.Robots, Decide(hidden, true, "/ROBOTS.TXT", Firefox).Action);
        Assert.Equal(RequestAction.Crawler, Decide(hidden, false, "/web/", Googlebot).Action);
        Assert.Equal(RequestAction.Forward, Decide(hidden, false, "/web/", Firefox).Action);
        Assert.Equal(RequestAction.Forward, Decide(hidden, true, "/web/", Googlebot).Action);

        var shown = Runtime(hide: false);
        Assert.Equal(RequestAction.Forward, Decide(shown, false, "/robots.txt", Firefox).Action);
        Assert.Equal(RequestAction.Forward, Decide(shown, false, "/web/", Googlebot).Action);
        Assert.True(Runtime(hide: true).Routes.Single().HideFromSearch);
    }

    /// <summary>
    /// Routes are hidden unless turned off, so routes saved before the setting existed are hidden too.
    /// True: a new route hides from search engines.
    /// False: an existing route would start showing in search results.
    /// </summary>
    [Fact]
    public void ProxyRoute_HidesFromSearchByDefault()
        => Assert.True(new ProxyRoute().HideFromSearch);

    /// <summary>
    /// Crawler refusals are counted and named in the summary.
    /// True: the totals add crawlers and describe them.
    /// False: crawlers would be refused without showing anywhere.
    /// </summary>
    [Fact]
    public void RefusalTotals_CountCrawlers()
    {
        var totals = new RefusalTotals(0, 0, 0) { Crawler = 2 } + new RefusalTotals(1, 0, 0) { Crawler = 1 };
        Assert.Equal(3, totals.Crawler);
        Assert.Equal(4, totals.Total);
        Assert.Contains("3 as search engine crawlers", totals.Describe(), StringComparison.Ordinal);
    }

    /// <summary>
    /// The looks-local notice stays dismissed only for the address it was dismissed for, and a settings save keeps it.
    /// True: the same address is dismissed, IPv4-mapped or not, and a save keeps the dismissal.
    /// False: another address would stay hidden, or saving Settings would bring the notice back.
    /// </summary>
    [Fact]
    public void LocalNoticeDismissed_HoldsForTheDismissedAddressOnly()
    {
        var settings = new ProxySettings { DismissedLocalSource = "10.192.0.1" };
        Assert.True(ProxyManager.LocalNoticeDismissed(settings, IPAddress.Parse("10.192.0.1")));
        Assert.False(ProxyManager.LocalNoticeDismissed(settings, IPAddress.Parse("172.17.0.1")));
        Assert.False(ProxyManager.LocalNoticeDismissed(settings, null));
        Assert.False(ProxyManager.LocalNoticeDismissed(new ProxySettings(), IPAddress.Parse("10.192.0.1")));

        var saved = new ProxySettingsChange { Enabled = true }.MergedWith(settings);
        Assert.Equal("10.192.0.1", saved.DismissedLocalSource);
    }
}
