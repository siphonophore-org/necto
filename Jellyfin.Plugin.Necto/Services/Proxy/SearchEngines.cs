using System;
using Microsoft.AspNetCore.Http;

namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// Keeps search engines and AI crawlers away from a route. Every answer carries <see cref="NoIndex"/>, robots.txt
/// asks every crawler to stay away, and crawlers that name themselves in their User-Agent are refused. Crawlers that
/// pretend to be a browser are not caught here, and the no-index header still keeps what they find out of results.
/// </summary>
public static class SearchEngines
{
    /// <summary>The X-Robots-Tag header's name.</summary>
    public const string HeaderName = "X-Robots-Tag";

    /// <summary>The X-Robots-Tag value: no listing, no following links, no cached copy, no snippet.</summary>
    public const string NoIndex = "noindex, nofollow, noarchive, nosnippet";

    /// <summary>The robots.txt the proxy answers, which asks every crawler to stay away from every path.</summary>
    public const string RobotsTxt = "User-agent: *\nDisallow: /\n";

    // Words that crawlers put in their User-Agent. Matched anywhere, ignoring case. Kept to names a browser or a
    // Jellyfin app never sends.
    private static readonly string[] _crawlers =
    {
        // Search engines.
        "Googlebot", "Google-InspectionTool", "GoogleOther", "Storebot-Google", "AdsBot-Google", "Mediapartners-Google",
        "bingbot", "BingPreview", "msnbot", "adidxbot", "Slurp", "DuckDuckBot", "DuckAssistBot", "Baiduspider",
        "YandexBot", "YandexImages", "Sogou", "Exabot", "SeznamBot", "Qwantbot", "Applebot", "PetalBot", "Mojeek",
        "Yeti/", "coccocbot",

        // AI crawlers.
        "GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-User", "Claude-SearchBot", "anthropic-ai",
        "CCBot", "PerplexityBot", "Perplexity-User", "Bytespider", "Google-Extended", "Applebot-Extended",
        "Amazonbot", "meta-externalagent", "FacebookBot", "cohere-ai", "Diffbot", "YouBot", "AI2Bot", "Timpibot",
        "ImagesiftBot", "omgili", "Kangaroo Bot",

        // Indexers and archivers.
        "AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "BLEXBot", "DataForSeoBot", "serpstatbot", "ia_archiver",
        "archive.org_bot", "SeekportBot"
    };

    /// <summary>
    /// Tells whether a path is robots.txt, which crawlers always ask for at the root.
    /// </summary>
    /// <param name="path">The request path.</param>
    /// <returns>True for <c>/robots.txt</c>.</returns>
    public static bool IsRobotsPath(PathString path)
        => string.Equals(path.Value, "/robots.txt", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Tells whether a User-Agent names a search engine, AI or indexing crawler.
    /// </summary>
    /// <param name="userAgent">The User-Agent header.</param>
    /// <returns>True for a crawler that names itself.</returns>
    public static bool IsCrawler(string? userAgent)
    {
        if (string.IsNullOrEmpty(userAgent))
        {
            return false;
        }

        foreach (var name in _crawlers)
        {
            if (userAgent.Contains(name, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }
}
