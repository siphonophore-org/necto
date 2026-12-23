using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Siphonophore.Stolon;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;
using Jellyfin.Plugin.Necto.Configuration.Ddns;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Ddns;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers;
using Jellyfin.Plugin.Necto.Services.Ddns.Providers.Implementations;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Acme;
using Jellyfin.Plugin.Necto.Services.Proxy.Hosting;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Services.Proxy.Reachability;
using Jellyfin.Plugin.Necto.Services.Proxy.Visitors;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Jellyfin.Plugin.Necto.Api.Ddns;
using Jellyfin.Plugin.Necto.Tests.Fakes;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// Runs the real proxy host on loopback in front of a fake Jellyfin. Loopback is
/// classified as the internet here (unless a test says otherwise), so every internet rule is exercised over
/// real sockets and real TLS.
/// </summary>
public sealed class ProxyHostTests : IAsyncLifetime
{
    private const string Host = "media.example.com";

    private readonly string _dir = Path.Join(Path.GetTempPath(), "remoteaccess-proxy-tests-" + Guid.NewGuid().ToString("N"));
    private readonly CapturingLoggerFactory _logs = new();
    private WebApplication? _jellyfin;
    private Uri _jellyfinUri = null!;
    private volatile string _lastSignInBody = string.Empty;
    private int _webAssetHits;
    private int _uploads;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_dir);
        (_jellyfin, _jellyfinUri) = await StartBackendAsync(app =>
        {
            app.MapGet("/System/Info/Public", () => Results.Json(new { Id = "abc" }));
            app.MapGet("/Users/Public", () => Results.Json(new[] { new { Name = "alice" } }));
            app.MapPost("/Users/AuthenticateByName", async (HttpContext ctx) =>
            {
                using var reader = new System.IO.StreamReader(ctx.Request.Body);
                _lastSignInBody = await reader.ReadToEndAsync();
                return Results.Unauthorized();
            });
            app.MapPost("/Users/{id}/Authenticate", () => Results.StatusCode(StatusCodes.Status403Forbidden));
            app.MapPost("/Users/ForgotPassword/Pin", () => Results.NotFound());
            app.MapPost("/Users/ForgotPassword", () => Results.Json(new { Action = "InNetworkRequired" }));
            app.MapGet("/web/main.js", () =>
            {
                Interlocked.Increment(ref _webAssetHits);
                return Results.Text("console.log('x');".PadRight(4000, ' '), "application/javascript");
            });
            app.MapPost("/upload", async (HttpContext ctx) =>
            {
                Interlocked.Increment(ref _uploads);
                using var sink = new MemoryStream();
                await ctx.Request.Body.CopyToAsync(sink).ConfigureAwait(false);
                return Results.Text(sink.Length.ToString(System.Globalization.CultureInfo.InvariantCulture));
            });
            app.Map("/{**rest}", (HttpContext ctx) =>
            {
                ctx.Response.Headers[ProxyPolicyMiddleware.ResponseTimeHeader] = "1.5";
                return Results.Json(Echo(ctx, "jellyfin"));
            });
        }).ConfigureAwait(false);
    }

    public async Task DisposeAsync()
    {
        if (_jellyfin is not null)
        {
            await _jellyfin.DisposeAsync().ConfigureAwait(false);
        }

        try
        {
            Directory.Delete(_dir, true);
        }
        catch (IOException)
        {
            // A file still held open is left for the system's temporary-file cleanup.
        }
    }

    [Fact]
    public async Task Wan_Https_ForwardsWithOurOwnForwardingHeaders()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{Host}:{proxy.HttpsPort}/Items?x=1");
        request.Headers.TryAddWithoutValidation("X-Forwarded-For", "10.9.9.9");
        request.Headers.TryAddWithoutValidation("X-Real-IP", "10.9.9.9");
        request.Headers.TryAddWithoutValidation("Forwarded", "for=10.9.9.9");
        request.Headers.TryAddWithoutValidation(ProxyPolicyMiddleware.RouteHeader, "req");

        using var response = await client.SendAsync(request);
        var echo = await ReadEcho(response);

        Assert.Equal("jellyfin", echo["backend"]);
        Assert.Equal("127.0.0.1", echo["x-forwarded-for"]);
        Assert.Equal("127.0.0.1", echo["x-real-ip"]);
        Assert.Equal("https", echo["x-forwarded-proto"]);
        Assert.Equal($"{Host}:{proxy.HttpsPort}", echo["host"]);
        Assert.Equal(string.Empty, echo["forwarded"]);
        Assert.Equal(string.Empty, echo["route-header"]);
        Assert.False(response.Headers.Contains("Server"));
        Assert.False(response.Headers.Contains(ProxyPolicyMiddleware.ResponseTimeHeader));
        Assert.Equal("nosniff", response.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.StartsWith("max-age=", response.Headers.GetValues("Strict-Transport-Security").Single(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Wan_UnknownSni_GetsNoCertificate()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);
        await Assert.ThrowsAsync<HttpRequestException>(() => client.GetAsync(new Uri($"https://unknown.example.org:{proxy.HttpsPort}/")));
    }

    [Fact]
    public async Task Tls12_OlderCbcCiphersAreRefused_ModernOnesAccepted()
    {
        // Windows has no per-connection cipher list, so the system's applies there.
        if (TlsCiphers.Policy is null)
        {
            return;
        }

        Assert.DoesNotContain(TlsCiphers.Suites, s => s.ToString().Contains("CBC", StringComparison.Ordinal));
        await using var proxy = await StartProxyAsync();

        async Task HandshakeAsync(System.Net.Security.TlsCipherSuite suite)
        {
            using var tcp = new System.Net.Sockets.TcpClient();
            await tcp.ConnectAsync(IPAddress.Loopback, proxy.HttpsPort);
            await using var tls = new System.Net.Security.SslStream(tcp.GetStream());
            await tls.AuthenticateAsClientAsync(new System.Net.Security.SslClientAuthenticationOptions
            {
                TargetHost = Host,
                EnabledSslProtocols = System.Security.Authentication.SslProtocols.Tls12,
#pragma warning disable CA1416 // Only reached where the proxy has a policy, which is never Windows.
                CipherSuitesPolicy = new System.Net.Security.CipherSuitesPolicy(new[] { suite }),
#pragma warning restore CA1416
                RemoteCertificateValidationCallback = (_, _, _, _) => true
            });
        }

        await HandshakeAsync(System.Net.Security.TlsCipherSuite.TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384);
        await Assert.ThrowsAnyAsync<Exception>(() => HandshakeAsync(System.Net.Security.TlsCipherSuite.TLS_ECDHE_ECDSA_WITH_AES_256_CBC_SHA384));
    }

    [Fact]
    public async Task Wan_KnownSniUnknownHost_IsDropped()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{Host}:{proxy.HttpsPort}/");
        request.Headers.Host = "other.example.org";
        await Assert.ThrowsAsync<HttpRequestException>(() => client.SendAsync(request));
    }

    [Fact]
    public async Task Wan_PlainHttp_RedirectsAConfiguredNameAndDropsTheRest()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpPort, followRedirects: false);
        using var redirect = await client.GetAsync(new Uri($"http://{Host}:{proxy.HttpPort}/web/index.html"));
        Assert.Equal(HttpStatusCode.PermanentRedirect, redirect.StatusCode);
        Assert.Equal(new Uri($"https://{Host}/web/index.html"), redirect.Headers.Location);

        // A name the proxy does not serve gets no answer at all.
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri($"http://{Host}:{proxy.HttpPort}/"));
        request.Headers.Host = "other.example.org";
        await Assert.ThrowsAsync<HttpRequestException>(() => client.SendAsync(request));
    }

    [Fact]
    public async Task Block_CutsOffAClientOnItsOpenConnection()
    {
        // The connection is allowed when it opens; the client is blocked afterwards, as a ban or a Dashboard
        // block would. Its next request on the same kept-alive connection must not reach Jellyfin.
        var gate = new SwitchFilter();
        await using var proxy = await StartProxyAsync(filter: gate);
        using var client = Client(proxy.HttpsPort);
        var uri = new Uri($"https://{Host}:{proxy.HttpsPort}/System/Info/Public");
        await client.GetStringAsync(uri);

        gate.Refuse = true;
        await Assert.ThrowsAsync<HttpRequestException>(() => client.GetStringAsync(uri));
    }

    [Fact]
    public async Task PlainHttpOnHttpsPort_LocalGetsRedirect()
    {
        await using var proxy = await StartProxyAsync(loopbackIsLocal: true);
        using var client = Client(proxy.HttpsPort, followRedirects: false);
        using var response = await client.GetAsync(new Uri($"http://localhost:{proxy.HttpsPort}/web/index.html?x=1"));

        Assert.Equal(HttpStatusCode.PermanentRedirect, response.StatusCode);
        Assert.Equal(new Uri($"https://localhost:{proxy.HttpsPort}/web/index.html?x=1"), response.Headers.Location);

        // Following it lands on the real page over HTTPS.
        using var follow = Client(proxy.HttpsPort);
        using var landed = await follow.GetAsync(new Uri($"http://localhost:{proxy.HttpsPort}/System/Info/Public"));
        Assert.Equal(HttpStatusCode.OK, landed.StatusCode);
        Assert.Equal(Uri.UriSchemeHttps, landed.RequestMessage!.RequestUri!.Scheme);
    }

    [Fact]
    public async Task PlainHttpOnHttpsPort_InternetIsDropped()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort, followRedirects: false);
        await Assert.ThrowsAsync<HttpRequestException>(() => client.GetAsync(new Uri($"http://{Host}:{proxy.HttpsPort}/")));
    }

    [Fact]
    public async Task Wan_UserListPassesThrough_StartupForbidden()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);

        var users = await client.GetStringAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Users/Public"));
        Assert.Contains("alice", users, StringComparison.Ordinal);

        using var startup = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Startup/Configuration"));
        Assert.Equal(HttpStatusCode.Forbidden, startup.StatusCode);

        using var docs = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/api-docs/openapi.json"));
        Assert.Equal(HttpStatusCode.Forbidden, docs.StatusCode);
    }

    /// <summary>
    /// A relay's visitors reach Jellyfin as the stand-in internet address, whatever they claim, and meet the
    /// internet's path rules, even from an address that is otherwise local.
    /// True: Jellyfin applies its remote access and remote bitrate rules to everyone behind a tunnel.
    /// False: a tunnel on this machine makes every stranger look like they sit at home.
    /// </summary>
    [Fact]
    public async Task Relay_ForwardsTheStandInAddressAndTheInternetsRules()
    {
        await using var proxy = await StartProxyAsync(s => s.Advanced.RelayAddresses = new List<string> { "127.0.0.1" }, loopbackIsLocal: true);
        using var client = Client(proxy.HttpsPort);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{Host}:{proxy.HttpsPort}/Items");
        request.Headers.TryAddWithoutValidation("X-Forwarded-For", "192.168.1.5");

        using var response = await client.SendAsync(request);
        var echo = await ReadEcho(response);
        Assert.Equal("203.0.113.1", echo["x-forwarded-for"]);
        Assert.Equal("203.0.113.1", echo["x-real-ip"]);

        using var startup = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Startup/User"));
        Assert.Equal(HttpStatusCode.Forbidden, startup.StatusCode);
    }

    /// <summary>
    /// While Jellyfin's setup is not finished, every internet request to it is refused with the reason, and the
    /// local network still reaches it.
    /// True: no stranger reaches a half set up server through any of its paths.
    /// False: the internet reaches setup endpoints beyond /Startup.
    /// </summary>
    [Fact]
    public async Task Setup_RefusesTheInternetWithItsReason()
    {
        await using (var proxy = await StartProxyAsync(setupComplete: false))
        {
            using var client = Client(proxy.HttpsPort);
            using var refused = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/System/Info/Public"));
            Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
            Assert.Contains("setup is not finished", await refused.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        }

        await using var lan = await StartProxyAsync(loopbackIsLocal: true, setupComplete: false);
        using var lanClient = Client(lan.HttpPort);
        var info = await lanClient.GetStringAsync(new Uri($"http://127.0.0.1:{lan.HttpPort}/System/Info/Public"));
        Assert.Contains("abc", info, StringComparison.Ordinal);
    }

    /// <summary>
    /// Many visitors at once, past how many are remembered, never break the recorder.
    /// True: a busy hour is recorded like a quiet one.
    /// False: a request would fail while the oldest visitors are let go.
    /// </summary>
    [Fact]
    public void RecordRequest_ManyClientsAtOnce_NeverThrows()
    {
        var recorder = new AccessRecorder();

        Parallel.For(0, 40_000, i => recorder.RecordRequest(new IPAddress(new[] { (byte)11, (byte)(i >> 16), (byte)(i >> 8), (byte)i }), "/web/" + i, "agent", false));

        recorder.RecordRequest(IPAddress.Parse("12.0.0.1"), "/web/last", "agent", false);
        Assert.Contains("/web/last", recorder.UrlFor("12.0.0.1"), StringComparison.Ordinal);
    }

    /// <summary>
    /// Every internet sign-in answer that is not a success is counted, such as 403 from the older sign-in and 404
    /// from the reset PIN, and a successful password reset start is not.
    /// True: guessing through answers other than 401 still leads to a ban.
    /// False: a disabled account or a reset PIN can be guessed at without limit.
    /// </summary>
    [Fact]
    public async Task SignIn_EveryInternetFailureIsCounted()
    {
        var recorder = new AccessRecorder();
        await using var proxy = await StartProxyAsync(recorder: recorder);
        using var client = Client(proxy.HttpsPort);

        using var forbiddenBody = new StringContent("{}");
        using var forbidden = await client.PostAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Users/0123456789abcdef/Authenticate"), forbiddenBody);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        using var pinBody = new StringContent("{\"Pin\":\"1234\"}");
        using var pin = await client.PostAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Users/ForgotPassword/Pin"), pinBody);
        Assert.Equal(HttpStatusCode.NotFound, pin.StatusCode);
        using var resetBody = new StringContent("{\"EnteredUsername\":\"alice\"}");
        using var reset = await client.PostAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Users/ForgotPassword"), resetBody);
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);

        Assert.Equal(2, recorder.TakeUnclaimed(TimeSpan.Zero).Count());
    }

    /// <summary>
    /// Five Quick Connect starts from one address go through in ten minutes, and the sixth is refused with 429 and
    /// when to try again.
    /// True: nobody fills Jellyfin with Quick Connect codes.
    /// False: Quick Connect can be started without limit.
    /// </summary>
    [Fact]
    public async Task QuickConnect_StartsAreKeptToAHumanPace()
    {
        await using var proxy = await StartProxyAsync(time: new ManualClock(DateTimeOffset.UtcNow));
        using var client = Client(proxy.HttpsPort);
        var url = new Uri($"https://{Host}:{proxy.HttpsPort}/QuickConnect/Initiate");
        for (var i = 0; i < 5; i++)
        {
            using var empty = new StringContent(string.Empty);
            using var ok = await client.PostAsync(url, empty);
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        }

        using var last = new StringContent(string.Empty);
        using var refused = await client.PostAsync(url, last);
        Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
        Assert.Equal(TimeSpan.FromMinutes(2), refused.Headers.RetryAfter?.Delta);
    }

    [Fact]
    public async Task Lan_SeesUserListOverPlainHttp()
    {
        await using var proxy = await StartProxyAsync(loopbackIsLocal: true);
        using var client = Client(proxy.HttpPort);
        var users = await client.GetStringAsync(new Uri($"http://127.0.0.1:{proxy.HttpPort}/Users/Public"));
        Assert.Contains("alice", users, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Recorder_GetsTheAddressUsedAndRefusedSignIns()
    {
        var recorder = new AccessRecorder();
        await using var proxy = await StartProxyAsync(recorder: recorder);
        using var client = Client(proxy.HttpsPort);

        await client.GetStringAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/System/Info/Public"));
        Assert.Equal($"https://{Host}:{proxy.HttpsPort}", recorder.UrlFor("127.0.0.1"));

        // Loopback counts as the internet in this test, so the visit is buffered for the history.
        Assert.Equal("127.0.0.1", Assert.Single(recorder.DrainSeen()).Ip);

        using var signInBody = new StringContent("{\"Username\":\"admin\",\"Pw\":\"hunter2\"}");
        using var signIn = await client.PostAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Users/AuthenticateByName"), signInBody);
        Assert.Equal(HttpStatusCode.Unauthorized, signIn.StatusCode);

        // The name tried is kept with the failure, and the backend still got the whole body.
        var failure = Assert.Single(recorder.TakeUnclaimed(TimeSpan.Zero));
        Assert.Equal("127.0.0.1", failure.Ip);
        Assert.Equal("admin", failure.Username);
        Assert.Equal("{\"Username\":\"admin\",\"Pw\":\"hunter2\"}", _lastSignInBody);
    }

    [Fact]
    public async Task Recorder_GetsTheNameALocalClientTried()
    {
        var recorder = new AccessRecorder();
        await using var proxy = await StartProxyAsync(loopbackIsLocal: true, recorder: recorder);
        using var client = Client(proxy.HttpPort);

        using var body = new StringContent("{\"Username\":\"root\",\"Pw\":\"x\"}");
        using var signIn = await client.PostAsync(new Uri($"http://127.0.0.1:{proxy.HttpPort}/Users/AuthenticateByName"), body);
        Assert.Equal(HttpStatusCode.Unauthorized, signIn.StatusCode);
        Assert.Equal("root", Assert.Single(recorder.TakeUnclaimed(TimeSpan.Zero)).Username);
        Assert.Equal("{\"Username\":\"root\",\"Pw\":\"x\"}", _lastSignInBody);
    }

    [Fact]
    public async Task SignIn_LargeOrSlowBody_RefusedBeforeTakingASlot()
    {
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);
        var url = new Uri($"https://{Host}:{proxy.HttpsPort}/Users/AuthenticateByName");

        // A sign-in body is a few hundred bytes; one declared far larger is refused at once.
        using var largeBody = new StringContent(new string('x', 20_000));
        using var large = await client.PostAsync(url, largeBody);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, large.StatusCode);

        // A normal one still reaches Jellyfin, and the slots are free again afterwards.
        for (var i = 0; i < 3; i++)
        {
            using var normalBody = new StringContent("{}");
            using var normal = await client.PostAsync(url, normalBody);
            Assert.Equal(HttpStatusCode.Unauthorized, normal.StatusCode);
        }
    }

    [Fact]
    public async Task ConnectionFilter_RefusesBeforeTls_LocalNeverFiltered()
    {
        var refuseAll = new RefuseAll();
        await using (var proxy = await StartProxyAsync(filter: refuseAll))
        {
            using var client = Client(proxy.HttpsPort);
            await Assert.ThrowsAsync<HttpRequestException>(() => client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/System/Info/Public")));
            Assert.True(refuseAll.Calls > 0);
        }

        // The same filter never sees a local client.
        var local = new RefuseAll();
        await using var lan = await StartProxyAsync(loopbackIsLocal: true, filter: local);
        using var lanClient = Client(lan.HttpPort);
        await lanClient.GetStringAsync(new Uri($"http://127.0.0.1:{lan.HttpPort}/System/Info/Public"));
        Assert.Equal(0, local.Calls);
    }

    [Fact]
    public async Task NoCaching_JellyfinAnswersEveryRequest()
    {
        // Jellyfin keeps resized images on disk and tells clients to cache them, so the proxy keeps no copy.
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort);
        var uri = new Uri($"https://{Host}:{proxy.HttpsPort}/web/main.js");
        await client.GetStringAsync(uri);
        await client.GetStringAsync(uri);
        Assert.Equal(2, _webAssetHits);
    }

    [Fact]
    public async Task Compression_LeavesJellyfinsResponsesToJellyfin()
    {
        // Jellyfin compresses its own replies, so the proxy passes them on as they come, here uncompressed.
        await using var proxy = await StartProxyAsync();
        using var client = Client(proxy.HttpsPort, decompress: false);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{Host}:{proxy.HttpsPort}/web/main.js");
        request.Headers.TryAddWithoutValidation("Accept-Encoding", "gzip");
        using var response = await client.SendAsync(request);
        Assert.Empty(response.Content.Headers.ContentEncoding);
    }

    [Fact]
    public async Task Advanced_UploadLimitAndHsts()
    {
        await using var proxy = await StartProxyAsync(edit: s =>
        {
            s.Advanced.MaxRequestBodyMbWan = 1;
            s.Advanced.HstsEnabled = false;
        });
        using var client = Client(proxy.HttpsPort);
        var upload = new Uri($"https://{Host}:{proxy.HttpsPort}/upload");

        using var smallBody = new ByteArrayContent(new byte[512 * 1024]);
        using var small = await client.PostAsync(upload, smallBody);
        Assert.Equal(HttpStatusCode.OK, small.StatusCode);
        Assert.False(small.Headers.Contains("Strict-Transport-Security"));

        // Refused either as a 413, or by the connection closing while the client is still sending; which one
        // the client sees is a race. Either way the upload must never reach Jellyfin.
        var uploadsBefore = _uploads;
        try
        {
            using var largeBody = new ByteArrayContent(new byte[2 * 1024 * 1024]);
            using var large = await client.PostAsync(upload, largeBody);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, large.StatusCode);
        }
        catch (HttpRequestException)
        {
            // The other way the refusal can show: the connection closed mid-upload.
        }

        Assert.Equal(uploadsBefore, _uploads);
    }

    [Fact]
    public async Task OtherService_SettingsShapeWhatIsForwarded()
    {
        await using var proxy = await StartProxyAsync(edit: s =>
        {
            var route = s.Routes[0];
            route.Upstream = _jellyfinUri.ToString().TrimEnd('/');
            route.Options = new RouteOptions
            {
                PreserveHost = false,
                PathPrefix = "/app",
                RequestHeaders = { new HeaderEntry { Name = "X-Example", Value = "on" } },
                ResponseHeaders = { new HeaderEntry { Name = "X-Frame-Options", Value = "SAMEORIGIN" } }
            };
        });
        using var client = Client(proxy.HttpsPort);

        using var response = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Items"));
        var echo = await ReadEcho(response);

        Assert.Equal("/app/Items", echo["path"]);
        Assert.Equal(_jellyfinUri.Authority, echo["host"]);
        Assert.Equal("on", echo["x-example"]);
        Assert.Equal("https", echo["x-forwarded-proto"]);
        Assert.Equal("SAMEORIGIN", response.Headers.GetValues("X-Frame-Options").Single());
    }

    [Fact]
    public async Task OtherService_KeepsTheVisitorsHostByDefault()
    {
        await using var proxy = await StartProxyAsync(edit: s => s.Routes[0].Upstream = _jellyfinUri.ToString().TrimEnd('/'));
        using var client = Client(proxy.HttpsPort);

        using var response = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Items"));
        var echo = await ReadEcho(response);

        Assert.Equal($"{Host}:{proxy.HttpsPort}", echo["host"]);
        Assert.Equal("/Items", echo["path"]);
    }

    [Fact]
    public async Task OtherService_OwnUploadLimitBeatsSettings()
    {
        await using var proxy = await StartProxyAsync(edit: s =>
        {
            s.Advanced.MaxRequestBodyMbWan = 100;
            s.Routes[0].Upstream = _jellyfinUri.ToString().TrimEnd('/');
            s.Routes[0].Options = new RouteOptions { MaxBodyMb = 1 };
        });
        using var client = Client(proxy.HttpsPort);
        var upload = new Uri($"https://{Host}:{proxy.HttpsPort}/upload");

        using var small = await client.PostAsync(upload, new ByteArrayContent(new byte[512 * 1024]));
        Assert.Equal(HttpStatusCode.OK, small.StatusCode);
        var uploadsBefore = _uploads;
        try
        {
            using var large = await client.PostAsync(upload, new ByteArrayContent(new byte[2 * 1024 * 1024]));
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, large.StatusCode);
        }
        catch (HttpRequestException)
        {
            // The connection may close mid-upload instead.
        }

        Assert.Equal(uploadsBefore, _uploads);
    }

    [Theory]
    [InlineData(false, HttpStatusCode.Forbidden)]
    [InlineData(true, HttpStatusCode.OK)]
    public async Task OtherService_WebSocketsFollowTheSetting(bool allowed, HttpStatusCode expected)
    {
        await using var proxy = await StartProxyAsync(edit: s =>
        {
            s.Routes[0].Upstream = _jellyfinUri.ToString().TrimEnd('/');
            s.Routes[0].Options = new RouteOptions { WebSockets = allowed };
        });
        using var client = Client(proxy.HttpsPort);
        using var request = new HttpRequestMessage(HttpMethod.Get, $"https://{Host}:{proxy.HttpsPort}/socket");
        request.Headers.TryAddWithoutValidation("Connection", "Upgrade");
        request.Headers.TryAddWithoutValidation("Upgrade", "websocket");
        request.Headers.TryAddWithoutValidation("Sec-WebSocket-Version", "13");
        request.Headers.TryAddWithoutValidation("Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ==");

        using var response = await client.SendAsync(request);

        // The echo backend answers the upgrade as a plain request, so a passed one comes back 200.
        Assert.Equal(expected, response.StatusCode);
    }

    [Fact]
    public async Task Logs_NeverContainTokens()
    {
        await using var proxy = await StartProxyAsync(backend: new Uri("http://127.0.0.1:" + FreePort()));
        using var client = Client(proxy.HttpsPort);

        // A Jellyfin that is down makes YARP log a forwarding error for a URL carrying a token.
        using var response = await client.GetAsync(new Uri($"https://{Host}:{proxy.HttpsPort}/Videos/1/stream?api_key=SUPERSECRET"));
        Assert.Equal(HttpStatusCode.BadGateway, response.StatusCode);
        Assert.DoesNotContain(_logs.Messages, m => m.Contains("SUPERSECRET", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ConnectionGate_CapsConnectionsPerAddress()
    {
        using var gate = new ConnectionGate(new ProxyRuntimeHolder(Runtime(Settings(s => s.Advanced.MaxConnectionsPerIp = 2), loopbackIsLocal: false)), Array.Empty<IConnectionFilter>());
        var hold = new TaskCompletionSource();
        Task Open() => gate.OnConnectionAsync(
            new Microsoft.AspNetCore.Connections.DefaultConnectionContext { RemoteEndPoint = new IPEndPoint(IPAddress.Parse("203.0.113.7"), 1) },
            _ => hold.Task);

        var first = Open();
        var second = Open();
        Assert.True(Open().IsCompleted);
        Assert.False(first.IsCompleted || second.IsCompleted);

        hold.SetResult();
        await Task.WhenAll(first, second);
        Assert.Equal(0, gate.TrackedAddresses);
        Assert.True(Open().IsCompleted);
    }

    private static Dictionary<string, string> Echo(HttpContext ctx, string backend) => new()
    {
        ["backend"] = backend,
        ["path"] = ctx.Request.Path.Value ?? string.Empty,
        ["host"] = ctx.Request.Host.Value ?? string.Empty,
        ["x-forwarded-for"] = ctx.Request.Headers["X-Forwarded-For"].ToString(),
        ["x-forwarded-proto"] = ctx.Request.Headers["X-Forwarded-Proto"].ToString(),
        ["x-real-ip"] = ctx.Request.Headers["X-Real-IP"].ToString(),
        ["forwarded"] = ctx.Request.Headers["Forwarded"].ToString(),
        ["route-header"] = ctx.Request.Headers[ProxyPolicyMiddleware.RouteHeader].ToString(),
        ["x-example"] = ctx.Request.Headers["X-Example"].ToString()
    };

    private static async Task<Dictionary<string, string>> ReadEcho(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
        return JsonSerializer.Deserialize<Dictionary<string, string>>(body)!;
    }

    private static async Task<(WebApplication App, Uri Uri)> StartBackendAsync(Action<WebApplication> map)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0));
        var app = builder.Build();
        map(app);
        await app.StartAsync().ConfigureAwait(false);
        var address = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        return (app, new Uri(address));
    }

    private static int FreePort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static ProxySettings Settings(Action<ProxySettings>? edit = null)
    {
        var s = new ProxySettings { Enabled = true, Routes = TestRoutes.Of(Host) };
        edit?.Invoke(s);
        ProxySettingsValidator.Normalize(s);
        return s;
    }

    private ProxyRuntime Runtime(ProxySettings settings, bool loopbackIsLocal, Uri? backend = null, bool setupComplete = true)
    {
        var view = new JellyfinNetworkView(backend ?? _jellyfinUri ?? new Uri("http://127.0.0.1:1/"), string.Empty, true, 8097, 0);
        var runtime = ProxyRuntimeFactory.Build(settings, view, _ => false, httpsAvailable: true, setupComplete: setupComplete);
        var listener = runtime.Listener with { HttpPort = 0, HttpsPort = 0, LoopbackOnly = true };
        return new ProxyRuntime
        {
            Listener = listener,
            Routes = runtime.Routes,
            JellyfinBackend = runtime.JellyfinBackend,
            BaseUrl = runtime.BaseUrl,
            JellyfinTrustsForwarding = runtime.JellyfinTrustsForwarding,
            SetupComplete = runtime.SetupComplete,
            Options = runtime.Options,
            Classifier = new NetworkClassifier(_ => false, Array.Empty<IPNetwork>(), loopbackIsLocal, NetworkClassifier.ParseNetworks(runtime.Options.RelayAddresses))
        };
    }

    private async Task<RunningProxy> StartProxyAsync(Action<ProxySettings>? edit = null, bool loopbackIsLocal = false, IAccessRecorder? recorder = null, IConnectionFilter? filter = null, Uri? backend = null, bool setupComplete = true, TimeProvider? time = null)
    {
        var settings = Settings(edit);
        foreach (var route in settings.Routes)
        {
            route.Certificate.Mode = CertificateMode.SelfSigned;
        }

        var runtime = Runtime(settings, loopbackIsLocal, backend, setupComplete);
        var certificates = new CertificateSet(new ProxyPaths(_dir), new SecretProtector("test", NullLogger.Instance), NullLoggerFactory.Instance);
        certificates.Configure(settings.Routes, r => new[] { r.Host });
        var host = await ProxyHost.StartAsync(
            new ProxyHostOptions
            {
                Holder = new ProxyRuntimeHolder(runtime),
                Certificates = certificates,
                Challenges = new Http01ChallengeStore(),
                LoggerFactory = _logs,
                AccessRecorder = recorder,
                ConnectionFilters = filter is null ? Array.Empty<IConnectionFilter>() : new[] { filter },
                ContentRoot = _dir,
                Time = time ?? TimeProvider.System
            },
            CancellationToken.None).ConfigureAwait(false);
        return new RunningProxy(host, certificates);
    }

    private static HttpClient Client(int port, bool decompress = true, bool followRedirects = true)
    {
        // Every name resolves to loopback, so requests carry real hostnames for SNI and Host.
        var handler = new SocketsHttpHandler
        {
            UseProxy = false,
            AllowAutoRedirect = followRedirects,
            AutomaticDecompression = decompress ? DecompressionMethods.All : DecompressionMethods.None,
            ConnectCallback = async (context, token) =>
            {
                var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                await socket.ConnectAsync(new IPEndPoint(IPAddress.Loopback, context.DnsEndPoint.Port), token).ConfigureAwait(false);
                return new NetworkStream(socket, ownsSocket: true);
            }
        };
        handler.SslOptions.RemoteCertificateValidationCallback = (_, _, _, _) => true;
        return new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(15) };
    }

    private sealed class SwitchFilter : IConnectionFilter
    {
        public bool Refuse { get; set; }

        public bool Allow(IPAddress address, ProxyRuntime runtime, bool countries = true, bool record = true) => !Refuse;
    }

    private sealed class RefuseAll : IConnectionFilter
    {
        private int _calls;

        public int Calls => _calls;

        public bool Allow(IPAddress address, ProxyRuntime runtime, bool countries = true, bool record = true)
        {
            Interlocked.Increment(ref _calls);
            return false;
        }
    }

    private sealed class RunningProxy : IAsyncDisposable
    {
        private readonly CertificateSet _certificates;

        public RunningProxy(ProxyHost host, CertificateSet certificates)
        {
            Host = host;
            _certificates = certificates;
        }

        public ProxyHost Host { get; }

        public int HttpPort => Port(Uri.UriSchemeHttp);

        public int HttpsPort => Port(Uri.UriSchemeHttps);

        public async ValueTask DisposeAsync()
        {
            await Host.StopAsync(CancellationToken.None).ConfigureAwait(false);
            await Host.DisposeAsync().ConfigureAwait(false);
            _certificates.Dispose();
        }

        private int Port(string scheme) => new Uri(Host.Addresses.First(a => a.StartsWith(scheme + "://", StringComparison.Ordinal))).Port;
    }

    private sealed class CapturingLoggerFactory : ILoggerFactory
    {
        private readonly List<string> _messages = new();

        public IReadOnlyList<string> Messages
        {
            get
            {
                lock (_messages)
                {
                    return _messages.ToList();
                }
            }
        }

        public ILogger CreateLogger(string categoryName) => new Capture(this);

        public void AddProvider(ILoggerProvider provider)
        {
        }

        public void Dispose()
        {
        }

        private sealed class Capture : ILogger
        {
            private readonly CapturingLoggerFactory _owner;

            public Capture(CapturingLoggerFactory owner) => _owner = owner;

            public IDisposable? BeginScope<TState>(TState state)
                where TState : notnull => null;

            public bool IsEnabled(LogLevel logLevel) => true;

            public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            {
                lock (_owner._messages)
                {
                    _owner._messages.Add(formatter(state, exception) + (exception?.ToString() ?? string.Empty));
                }
            }
        }
    }
}
