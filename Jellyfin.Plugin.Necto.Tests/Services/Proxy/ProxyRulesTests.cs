using System.Linq;
using System.Net;
using Microsoft.AspNetCore.Http;
using Xunit;
using Jellyfin.Plugin.Necto.Configuration.Ddns;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers.Implementations;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Acme;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Api.Ddns;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// The pure building blocks of the proxy: hostname matching, LAN classification, credential masking and
/// Jellyfin path classification.
/// </summary>
public class ProxyRulesTests
{
    [Theory]
    [InlineData("media.example.com", "media.example.com", true)]
    [InlineData("MEDIA.example.com.", "media.example.com", true)]
    [InlineData("other.example.com", "media.example.com", false)]
    [InlineData("media.example.com", "*.example.com", true)]
    [InlineData("example.com", "*.example.com", false)]
    [InlineData("a.b.example.com", "*.example.com", false)]
    [InlineData("evilexample.com", "*.example.com", false)]
    [InlineData("", "media.example.com", false)]
    public void Hostname_MatchesLikeCertificates(string host, string pattern, bool expected)
        => Assert.Equal(expected, HostnameMatcher.Matches(host, pattern));

    [Theory]
    [InlineData(" Media.Example.COM. ", "media.example.com")]
    [InlineData("*.example.com", "*.example.com")]
    [InlineData("*.com", "")]
    [InlineData("localhost", "")]
    [InlineData("https://media.example.com", "")]
    [InlineData("media.example.com:8920", "")]
    [InlineData("-bad.example.com", "")]
    [InlineData("a.*.example.com", "")]
    public void Hostname_NormalizesOrRejects(string raw, string expected)
        => Assert.Equal(expected, HostnameMatcher.Normalize(raw));

    [Fact]
    public void Classifier_UsesLanTestTrustedNetworksAndLoopback()
    {
        var lan = IPNetwork.Parse("192.168.1.0/24");
        var classifier = new NetworkClassifier(ip => lan.Contains(ip), NetworkClassifier.ParseNetworks(new[] { "100.64.0.0/10", "203.0.113.9", "junk" }));

        Assert.True(classifier.IsLocal(IPAddress.Parse("192.168.1.20")));
        Assert.True(classifier.IsLocal(IPAddress.Parse("::ffff:192.168.1.20")));
        Assert.True(classifier.IsLocal(IPAddress.Parse("100.100.1.1")));
        Assert.True(classifier.IsLocal(IPAddress.Parse("203.0.113.9")));
        Assert.True(classifier.IsLocal(IPAddress.Loopback));
        Assert.False(classifier.IsLocal(IPAddress.Parse("203.0.113.10")));
        Assert.False(classifier.IsLocal(null));
    }

    [Theory]
    [InlineData("/Videos/1/stream?api_key=abc123&static=true", "/Videos/1/stream?api_key=***&static=true")]
    [InlineData("/Items/1/Images/Primary?ApiKey=SECRET", "/Items/1/Images/Primary?ApiKey=***")]
    [InlineData("GET http://host/x?token=t0k&access_token=a1 failed", "GET http://host/x?token=***&access_token=*** failed")]
    [InlineData("MediaBrowser Client=\"web\", Token=\"deadbeef\"", "MediaBrowser Client=\"web\", Token=\"***\"")]
    [InlineData("/Users/Public?tokenize=1", "/Users/Public?tokenize=1")]
    [InlineData("https://www.duckdns.org/update?domains=home&token=abc&ip=1.2.3.4", "https://www.duckdns.org/update?domains=home&token=***&ip=1.2.3.4")]
    [InlineData("https://ddnss.de/upd.php?key=K3Y&host=x", "https://ddnss.de/upd.php?key=***&host=x")]
    [InlineData("https://njal.la/update/?h=x&k=s3cret&auto", "https://njal.la/update/?h=x&k=***&auto")]
    [InlineData("https://cp.dnsmadeeasy.com/servlet/updateip?username=u&password=p4ss&id=1", "https://cp.dnsmadeeasy.com/servlet/updateip?username=u&password=***&id=1")]
    [InlineData("https://www.sitelutions.com/dnsup?id=1&user=u&pass=p4ss", "https://www.sitelutions.com/dnsup?id=1&user=u&pass=***")]
    [InlineData("https://api.dynadot.com/api3.xml?key=1&pwd=p4ss", "https://api.dynadot.com/api3.xml?key=***&pwd=***")]
    [InlineData("https://dynamic.name-services.com/interface.asp?DomainPassword=p4ss", "https://dynamic.name-services.com/interface.asp?DomainPassword=***")]
    [InlineData("https://freedns.afraid.org/api/?action=getdyndns&sha=0123abcd", "https://freedns.afraid.org/api/?action=getdyndns&sha=***")]
    [InlineData("https://user:p4ss@members.dyndns.org/nic/update", "https://***@members.dyndns.org/nic/update")]
    [InlineData("Authorization: Basic dXNlcjpwYXNz", "Authorization: Basic ***")]
    [InlineData("Authorization: Bearer abcdef123456", "Authorization: Bearer ***")]
    [InlineData("Authorization: sso-key KEY123:SECRET456", "Authorization: sso-key ***")]
    [InlineData("{\"error\":\"bad\",\"password\":\"p4ss\",\"apiKey\":\"k3y\"}", "{\"error\":\"bad\",\"password\":\"***\",\"apiKey\":\"***\"}")]
    [InlineData("<response><token>abc</token><code>1</code></response>", "<response><token>***</token><code>1</code></response>")]
    [InlineData("good 203.0.113.7", "good 203.0.113.7")]
    [InlineData("no 'A' record at Cloudflare", "no 'A' record at Cloudflare")]
    public void Redactor_MasksEveryTokenForm(string input, string expected)
        => Assert.Equal(expected, CredentialRedactor.Redact(input));

    [Fact]
    public void Redactor_MasksTheCredentialsInUseWherever_TheyAppear()
    {
        // A provider echoing the token back in free text, or URL encoded, never gets it logged.
        var text = "Invalid token Abc/123+xyz for home, sent as Abc%2F123%2Bxyz";
        Assert.Equal("Invalid token *** for home, sent as ***", CredentialRedactor.Redact(text, new[] { "Abc/123+xyz", null, "" }));

        // Very short values are left alone, so the text stays readable.
        Assert.Equal("ok on", CredentialRedactor.Redact("ok on", new[] { "on" }));
    }

    [Theory]
    [InlineData("/Startup/Configuration", true)]
    [InlineData("/startup/user", true)]
    [InlineData("/StartupThing", false)]
    [InlineData("/System/Info", false)]
    public void Path_Startup(string path, bool expected) => Assert.Equal(expected, PathRules.IsStartup(path));

    [Theory]
    [InlineData("/api-docs/openapi.json", true)]
    [InlineData("/API-Docs/swagger/index.html", true)]
    [InlineData("//api-docs/swagger", true)]
    [InlineData("/api-docs", true)]
    [InlineData("/api-docsy", false)]
    [InlineData("/System/Info", false)]
    public void Path_ApiDocs(string path, bool expected) => Assert.Equal(expected, PathRules.IsApiDocs(path));

    [Theory]
    [InlineData("/Videos/1/stream.mkv", true)]
    [InlineData("/videos/1/hls1/main/0.ts", true)]
    [InlineData("/Audio/1/universal", true)]
    [InlineData("/Items/1/Download", true)]
    [InlineData("/LiveTv/LiveRecordings/1/stream", true)]
    [InlineData("/LiveTv/Channels", false)]
    [InlineData("/Items/1/Images/Primary", false)]
    [InlineData("/Items", false)]
    [InlineData("/Users/1/Items", false)]
    public void Path_Media(string path, bool expected) => Assert.Equal(expected, PathRules.IsMedia(path));

    [Theory]
    [InlineData("/Users/AuthenticateByName", true)]
    [InlineData("/users/authenticatebyname/", true)]
    [InlineData("/Users/AuthenticateByName//", true)]
    [InlineData("/Users/AuthenticateWithQuickConnect/", true)]
    [InlineData("/Users/0123456789abcdef/Authenticate", true)]
    [InlineData("/Users/0123456789abcdef/Authenticate/", true)]
    [InlineData("/Users/ForgotPassword", true)]
    [InlineData("/Users/ForgotPassword/Pin/", true)]
    [InlineData("/QuickConnect/Connect", true)]
    [InlineData("/QuickConnect/Initiate", false)]
    [InlineData("/Users/Public", false)]
    [InlineData("/Users/0123/Images/Primary", false)]
    public void Path_SignIn(string path, bool expected) => Assert.Equal(expected, PathRules.IsSignIn(path));

    /// <summary>
    /// Quick Connect's start and poll are told apart from every other path.
    /// True: only those two are kept to a human pace.
    /// False: Quick Connect is unthrottled, or another path is throttled by mistake.
    /// </summary>
    [Theory]
    [InlineData("/QuickConnect/Initiate", true, false)]
    [InlineData("/quickconnect/initiate/", true, false)]
    [InlineData("/QuickConnect/Connect", false, true)]
    [InlineData("/QuickConnect/Enabled", false, false)]
    [InlineData("/QuickConnect/Authorize", false, false)]
    public void Path_QuickConnect(string path, bool initiate, bool poll)
        => Assert.Equal((initiate, poll), (PathRules.IsQuickConnectInitiate(path), PathRules.IsQuickConnectPoll(path)));

    [Theory]
    [InlineData("media.example.com", true)]
    [InlineData("*.example.co.uk", true)]
    [InlineData("nas.lan", false)]
    [InlineData("media.home.arpa", false)]
    [InlineData("server.local", false)]
    [InlineData("localhost", false)]
    [InlineData("203.0.113.7", false)]
    public void Hostname_IsPublicName(string name, bool expected) => Assert.Equal(expected, HostnameMatcher.IsPublicName(name));

    [Fact]
    public void Group_PutsIPv6InItsSlash64()
    {
        Assert.Equal("2001:db8:1:2::/64", NetworkClassifier.GroupKey(IPAddress.Parse("2001:db8:1:2:aaaa:bbbb:cccc:dddd")));
        Assert.Equal(NetworkClassifier.GroupKey(IPAddress.Parse("2001:db8:1:2::1")), NetworkClassifier.GroupKey(IPAddress.Parse("2001:db8:1:2:ffff::9")));
        Assert.Equal("203.0.113.7", NetworkClassifier.GroupKey(IPAddress.Parse("203.0.113.7")));
    }

    /// <summary>
    /// A NAT64 address is counted under the IPv4 address it carries, with no /56 or /48, while other IPv6 keeps its
    /// /64, /56 and /48.
    /// True: each NAT64 visitor is banned and capped alone.
    /// False: every visitor behind one NAT64 translator shares one /64 key, and one ban locks them all out.
    /// </summary>
    [Fact]
    public void Group_UnwrapsNat64ToItsIPv4Address()
    {
        var nat64 = IPAddress.Parse("64:ff9b::198.51.100.7");
        Assert.Equal("198.51.100.7", NetworkClassifier.GroupKey(nat64));
        Assert.NotEqual(NetworkClassifier.GroupKey(nat64), NetworkClassifier.GroupKey(IPAddress.Parse("64:ff9b::198.51.100.8")));
        Assert.Null(NetworkClassifier.Prefix(nat64, 56));
        Assert.Equal(new[] { "198.51.100.7" }, NetworkClassifier.TierKeys(nat64));
        Assert.Equal(3, NetworkClassifier.TierKeys(IPAddress.Parse("2001:db8:1:2::1")).Count());

        // Only the well-known /96 carries an address. The local-use prefix keeps its /64.
        Assert.Equal("64:ff9b:1::/64", NetworkClassifier.GroupKey(IPAddress.Parse("64:ff9b:1::5")));
    }

    /// <summary>
    /// An IPv4-mapped CIDR entry names the IPv4 network, as a bare mapped address already did.
    /// True: such an entry in the block list, trusted networks or relay addresses matches the IPv4 clients it names.
    /// False: the entry is kept mapped and never matches, since clients are compared as IPv4.
    /// </summary>
    [Theory]
    [InlineData("::ffff:203.0.113.0/120", "203.0.113.0/24")]
    [InlineData("::ffff:10.0.0.0/104", "10.0.0.0/8")]
    [InlineData("::ffff:203.0.113.5", "203.0.113.5/32")]
    [InlineData("2001:db8::/32", "2001:db8::/32")]
    public void Networks_MappedEntriesNameTheirIPv4Network(string entry, string expected)
    {
        Assert.True(NetworkClassifier.TryParseNetwork(entry, out var network));
        Assert.Equal(expected, network.ToString());
    }

    /// <summary>
    /// A mapped CIDR entry matches the IPv4 client in every list the classifier reads.
    /// True: trusting or relaying ::ffff:10.0.0.0/104 covers 10.0.0.5.
    /// False: the entry silently matches nothing.
    /// </summary>
    [Fact]
    public void Networks_MappedEntriesMatchIPv4Clients()
    {
        var trusted = new NetworkClassifier(_ => false, NetworkClassifier.ParseNetworks(new[] { "::ffff:10.0.0.0/104" }));
        Assert.True(trusted.IsLocal(IPAddress.Parse("10.0.0.5")));
        var relays = new NetworkClassifier(_ => true, System.Array.Empty<IPNetwork>(), NetworkClassifier.ParseNetworks(new[] { "::ffff:172.17.0.0/112" }));
        Assert.True(relays.IsRelay(IPAddress.Parse("172.17.0.1")));
    }

    [Fact]
    public void Path_StripsBaseUrl()
    {
        Assert.Equal("/Startup/User", PathRules.StripBase("/jellyfin/Startup/User", "/jellyfin").Value);
        Assert.Equal("/Startup/User", PathRules.StripBase("/Startup/User", string.Empty).Value);
        Assert.Equal("/other/Startup", PathRules.StripBase("/other/Startup", "/jellyfin").Value);
    }
}
