using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Data;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Api.CustomPages;
using Jellyfin.Plugin.Necto.Configuration.CustomPages;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Mvc;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Jellyfin.Plugin.Necto.Tests.Fakes.CustomPages;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.CustomPages;

/// <summary>
/// Tests for the server side route endpoint on <see cref="CustomPagesController"/>: who may call a
/// route, what reaches the target, and what of the target's answer reaches the caller.
/// </summary>
public class RouteEndpointTests
{
    private static readonly Guid Alice = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid Bob = Guid.Parse("22222222-2222-2222-2222-222222222222");

    public enum Caller
    {
        None,
        User,
        Admin,
        ApiKey,
        Invalid
    }

    // Records every request the target saw and answers with whatever the test configured.
    private sealed class Target : HttpMessageHandler
    {
        public Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> Answer { get; set; }
            = (_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("from target") });

        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            return Answer(request, cancellationToken);
        }
    }

    private const string PageId = "p1";

    private static (CustomPagesController Controller, Target Target) Create(
        CustomPage page, Caller caller, Guid? userId = null, TimeSpan? timeout = null, User? user = null, PageCallLimiter? limiter = null)
    {
        var pages = new StubPageService();
        pages.Pages[page.Slug] = page;

        user ??= caller is Caller.User or Caller.Admin ? TestController.User(userId ?? Alice, caller == Caller.Admin) : null;
        var authorization = caller == Caller.Invalid
            ? TestController.Authorization(null, failure: new SecurityException("bad token"))
            : TestController.Authorization(user, caller == Caller.ApiKey);

        var target = new Target();
        var factory = new StubHttpClientFactory(() =>
        {
            var client = new HttpClient(target, disposeHandler: false);
            if (timeout is not null)
            {
                client.Timeout = timeout.Value;
            }

            return client;
        });

        // Alice's group gives the page, and Bob is in no group.
        var config = TestGroups.Config(TestGroups.Make("Family", p => p.CustomPages.PageIds.Add(PageId), Alice));
        var controller = TestController.Create(pages: pages, authorization: authorization, http: factory, config: config, limiter: limiter);
        controller.Request.Method = "GET";

        return (controller, target);
    }

    private static CustomPage Page(PageVisibility visibility)
        => new CustomPage
        {
            Id = PageId,
            Slug = "p",
            Visibility = visibility,
            Enabled = true,
            ApiRoutes = new List<PageApiRoute> { new PageApiRoute { Name = "backend", Url = "http://backend.test/rpc" } }
        };

    private static int StatusOf(CustomPagesController controller, IActionResult result) => result switch
    {
        StatusCodeResult status => status.StatusCode,
        ObjectResult obj => obj.StatusCode ?? 200,
        EmptyResult => controller.Response.StatusCode,
        _ => -1
    };

    private static Task<IActionResult> Call(CustomPagesController controller)
        => controller.ApiRoute("p", "backend", CancellationToken.None);

    // MARK: Who may call a route

    [Theory]
    [InlineData(PageVisibility.Anonymous, Caller.None, 200)]
    [InlineData(PageVisibility.Anonymous, Caller.User, 200)]
    [InlineData(PageVisibility.Anonymous, Caller.Admin, 200)]
    [InlineData(PageVisibility.User, Caller.None, 401)]
    [InlineData(PageVisibility.User, Caller.ApiKey, 401)]
    [InlineData(PageVisibility.User, Caller.User, 200)]
    [InlineData(PageVisibility.User, Caller.Admin, 200)]
    [InlineData(PageVisibility.Admin, Caller.None, 401)]
    [InlineData(PageVisibility.Admin, Caller.ApiKey, 401)]
    [InlineData(PageVisibility.Admin, Caller.User, 403)]
    [InlineData(PageVisibility.Admin, Caller.Admin, 200)]
    [InlineData(PageVisibility.User, Caller.Invalid, 401)]
    [InlineData(PageVisibility.Admin, Caller.Invalid, 401)]
    public async Task ApiRoute_ReachesExactlyThePageAudience(PageVisibility tier, Caller caller, int expected)
    {
        var (controller, target) = Create(Page(tier), caller);

        var status = StatusOf(controller, await Call(controller));

        Assert.Equal(expected, status);
        Assert.Equal(expected == 200 ? 1 : 0, target.Calls);
    }

    /// <summary>
    /// A route to the cloud metadata address answers 502 with a reason, and nothing is sent, even from an Anyone page.
    /// True: no visitor reads the server's cloud credentials through a page route.
    /// False: an unsigned caller could reach the metadata service through the route.
    /// </summary>
    [Fact]
    public async Task ApiRoute_MetadataAddress_Answers502WithAReason()
    {
        var page = Page(PageVisibility.Anonymous);
        page.ApiRoutes[0].Url = "http://169.254.169.254/latest/meta-data/";
        var (controller, target) = Create(page, Caller.None);

        var result = Assert.IsType<ObjectResult>(await Call(controller));

        Assert.Equal(502, result.StatusCode);
        Assert.Equal("Routes cannot reach link local or cloud metadata addresses.", Assert.IsType<Jellyfin.Plugin.Necto.Api.ApiError>(result.Value).Error);
        Assert.Equal(0, target.Calls);
    }

    [Theory]
    [InlineData(Caller.User, "11111111-1111-1111-1111-111111111111", 200)]
    [InlineData(Caller.User, "22222222-2222-2222-2222-222222222222", 403)]
    [InlineData(Caller.Admin, "22222222-2222-2222-2222-222222222222", 200)]
    public async Task ApiRoute_HonoursTheGroups(Caller caller, string callerId, int expected)
    {
        var (controller, target) = Create(Page(PageVisibility.User), caller, Guid.Parse(callerId));

        Assert.Equal(expected, StatusOf(controller, await Call(controller)));
        Assert.Equal(expected == 200 ? 1 : 0, target.Calls);
    }

    [Fact]
    public async Task ApiRoute_UnknownRoute_IsNotFound()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);

        var result = await controller.ApiRoute("p", "nope", CancellationToken.None);

        Assert.IsType<NotFoundResult>(result);
        Assert.Equal(0, target.Calls);
    }

    // MARK: What of the target's answer reaches the caller

    [Fact]
    public async Task ApiRoute_DropsTargetHeadersThatWouldActOnTheJellyfinOrigin()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        target.Answer = (_, _) =>
        {
            var response = new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent("{}", Encoding.UTF8, "application/json") };
            response.Headers.TryAddWithoutValidation("Set-Cookie", "jellyfin=stolen; Path=/");
            response.Headers.TryAddWithoutValidation("Cache-Control", "public, max-age=31536000");
            response.Headers.TryAddWithoutValidation("Access-Control-Allow-Origin", "*");
            response.Headers.TryAddWithoutValidation("Content-Security-Policy", "default-src *");
            response.Headers.TryAddWithoutValidation("X-Frame-Options", "ALLOWALL");
            response.Headers.TryAddWithoutValidation("X-Content-Type-Options", "none");
            response.Headers.TryAddWithoutValidation("X-Session-Token", "SID-3");
            response.Headers.TryAddWithoutValidation("Location", "/rpc/5");
            return Task.FromResult(response);
        };

        var result = await Call(controller);
        var headers = controller.Response.Headers;

        Assert.Equal(201, StatusOf(controller, result));
        Assert.False(headers.ContainsKey("Set-Cookie"));
        Assert.False(headers.ContainsKey("Access-Control-Allow-Origin"));
        Assert.False(headers.ContainsKey("X-Frame-Options"));
        Assert.Equal("no-store", headers["Cache-Control"]);
        Assert.Equal("nosniff", headers["X-Content-Type-Options"]);
        Assert.Equal("SID-3", headers["X-Session-Token"]);
        Assert.Equal("/rpc/5", headers["Location"]);

        // The target's own policy never makes it through. JSON is not rendered as a document, so no
        // sandbox is added in its place either.
        Assert.False(headers.ContainsKey("Content-Security-Policy"));
    }

    [Fact]
    public async Task ApiRoute_SandboxesTheResponseEvenWithoutATargetPolicy()
    {
        // A target answering HTML must not run script on the Jellyfin origin if the route is opened
        // directly, so the sandbox applies to every relayed response.
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        target.Answer = (_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("<script>alert(1)</script>", Encoding.UTF8, "text/html")
        });

        await Call(controller);

        Assert.Equal("sandbox", controller.Response.Headers["Content-Security-Policy"]);
    }

    [Theory]
    [InlineData("text/html; charset=utf-8", true)]
    [InlineData("image/svg+xml", true)]
    [InlineData("application/xml", true)]
    [InlineData(null, true)]
    [InlineData("application/pdf", false)]
    [InlineData("image/png", false)]
    public async Task ApiRoute_SandboxesOnlyDocumentTypes(string? contentType, bool sandboxed)
    {
        // A sandboxed PDF cannot open in the browser's own viewer, so only types a browser renders as a
        // scriptable document, or that it might sniff as one, are sandboxed.
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        target.Answer = (_, _) =>
        {
            var content = new ByteArrayContent(new byte[] { 1, 2, 3 });
            if (contentType is not null)
            {
                content.Headers.TryAddWithoutValidation("Content-Type", contentType);
            }

            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        };

        await Call(controller);

        Assert.Equal(sandboxed, controller.Response.Headers.ContainsKey("Content-Security-Policy"));
        Assert.Equal("no-store", controller.Response.Headers["Cache-Control"]);
    }

    [Fact]
    public async Task ApiRoute_UnreachableTarget_IsBadGateway()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        target.Answer = (_, _) => throw new HttpRequestException("connection refused");

        Assert.Equal(502, StatusOf(controller, await Call(controller)));
        Assert.Equal("no-store", controller.Response.Headers["Cache-Control"]);
    }

    [Fact]
    public async Task ApiRoute_SlowTarget_IsGatewayTimeout()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None, timeout: TimeSpan.FromMilliseconds(200));
        target.Answer = async (_, token) =>
        {
            await Task.Delay(Timeout.Infinite, token);
            return new HttpResponseMessage(HttpStatusCode.OK);
        };

        Assert.Equal(504, StatusOf(controller, await Call(controller)));
    }

    [Fact]
    public async Task ApiRoute_OversizedResponse_IsBadGateway()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        target.Answer = (_, _) =>
        {
            var content = new ByteArrayContent(Array.Empty<byte>());
            content.Headers.ContentLength = RouteProxy.MaxResponseBytes + 1L;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = content });
        };

        Assert.Equal(502, StatusOf(controller, await Call(controller)));
    }

    // MARK: Request body

    [Fact]
    public async Task ApiRoute_OversizedRequestBody_IsRefusedBeforeForwarding()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        controller.Request.Method = "POST";
        controller.Request.Body = new MemoryStream(new byte[RouteProxy.MaxRequestBytes + 1]);

        Assert.Equal(413, StatusOf(controller, await Call(controller)));
        Assert.Equal(0, target.Calls);
    }

    [Fact]
    public async Task ApiRoute_DeclaredOversizedRequestBody_IsRefusedUnread()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        controller.Request.Method = "POST";
        controller.Request.ContentLength = RouteProxy.MaxRequestBytes + 1L;
        controller.Request.Body = new MemoryStream(Array.Empty<byte>());

        Assert.Equal(413, StatusOf(controller, await Call(controller)));
        Assert.Equal(0, target.Calls);
    }

    [Fact]
    public async Task ApiRoute_BodyWithinTheCap_IsForwarded()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        string? seen = null;
        target.Answer = async (request, token) =>
        {
            seen = await request.Content!.ReadAsStringAsync(token);
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("ok") };
        };
        controller.Request.Method = "POST";
        controller.Request.ContentType = "application/json";
        controller.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes("{\"method\":\"session-get\"}"));

        Assert.Equal(200, StatusOf(controller, await Call(controller)));
        Assert.Equal("{\"method\":\"session-get\"}", seen);
    }

    // MARK: Who counts as signed in

    /// <summary>
    /// A disabled member's token does not open a Signed in page's route.
    /// True: disabling an account takes away its routes at once.
    /// False: a disabled member keeps reaching the route's target with an old token.
    /// </summary>
    [Fact]
    public async Task ApiRoute_DisabledMember_IsAskedToSignIn()
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.IsDisabled, true);
        var (controller, target) = Create(Page(PageVisibility.User), Caller.User, user: user);

        Assert.Equal(401, StatusOf(controller, await Call(controller)));
        Assert.Equal(0, target.Calls);
    }

    // MARK: Limits for callers who are not signed in

    /// <summary>
    /// An address that is not signed in is refused with 429 and a reason once it passes its route budget.
    /// True: one visitor cannot hammer a route's target through an Anyone page.
    /// False: the server forwards an unlimited stream of calls for anyone.
    /// </summary>
    [Fact]
    public async Task ApiRoute_AnonymousPastTheBudget_IsTooManyRequests()
    {
        var limiter = new PageCallLimiter();
        for (var i = 0; i < PageCallLimiter.MaxRouteCalls; i++)
        {
            limiter.TryAcquire(PageCallKind.Route, null);
        }

        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None, limiter: limiter);

        var result = await Call(controller);

        Assert.Equal(429, StatusOf(controller, result));
        Assert.Equal("Too many route calls came from this address. Try again later.", Assert.IsType<ApiError>(((ObjectResult)result).Value).Error);
        Assert.Equal(0, target.Calls);
    }

    /// <summary>
    /// Route calls from callers who are not signed in share a fixed number of slots, and a call past them answers 503.
    /// True: visitors cannot tie up every connection the server has to route targets.
    /// False: many addresses at once hold the server's outbound connections open.
    /// </summary>
    [Fact]
    public async Task ApiRoute_AnonymousWithEverySlotTaken_IsServiceUnavailable()
    {
        using var limiter = new PageCallLimiter(TimeProvider.System, routeSlots: 1);
        Assert.True(limiter.TryEnterRoute());
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None, limiter: limiter);

        var result = await Call(controller);

        Assert.Equal(503, StatusOf(controller, result));
        Assert.Equal("The server is busy with other route calls. Try again in a few seconds.", Assert.IsType<ApiError>(((ObjectResult)result).Value).Error);
        Assert.Equal(0, target.Calls);
    }

    /// <summary>
    /// A finished call gives its slot back, so the next one runs.
    /// True: the slots only cap calls that run at once.
    /// False: the routes stop answering visitors after a fixed number of calls.
    /// </summary>
    [Fact]
    public async Task ApiRoute_AnonymousCall_GivesItsSlotBack()
    {
        using var limiter = new PageCallLimiter(TimeProvider.System, routeSlots: 1);
        var (controller, _) = Create(Page(PageVisibility.Anonymous), Caller.None, limiter: limiter);

        await Call(controller);

        Assert.True(limiter.TryEnterRoute());
    }

    /// <summary>
    /// A signed in caller is not held to the address budget or the slots.
    /// True: members are never throttled with visitors.
    /// False: a crowd of visitors locks members out of their own routes.
    /// </summary>
    [Fact]
    public async Task ApiRoute_SignedInCaller_IsNotHeldToTheVisitorLimits()
    {
        using var limiter = new PageCallLimiter(TimeProvider.System, routeSlots: 1);
        Assert.True(limiter.TryEnterRoute());
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.User, limiter: limiter);

        Assert.Equal(200, StatusOf(controller, await Call(controller)));
        Assert.Equal(1, target.Calls);
    }

    // MARK: Streaming the answer

    /// <summary>
    /// The target's body is copied to the response as it arrives.
    /// True: the page reads the target's answer unchanged.
    /// False: the route answers with an empty or different body.
    /// </summary>
    [Fact]
    public async Task ApiRoute_CopiesTheTargetBodyToTheResponse()
    {
        var (controller, _) = Create(Page(PageVisibility.Anonymous), Caller.None);
        var body = new MemoryStream();
        controller.Response.Body = body;

        await Call(controller);

        Assert.Equal("from target", Encoding.UTF8.GetString(body.ToArray()));
        Assert.StartsWith("text/plain", controller.Response.ContentType, StringComparison.Ordinal);
    }

    /// <summary>
    /// A target that sends more than the cap without declaring it has its answer cut at the cap and the connection
    /// closed.
    /// True: an endless answer costs the server at most the cap, and the page sees a failure, not a cut off answer.
    /// False: the route streams without end, or passes a truncated body off as whole.
    /// </summary>
    [Fact]
    public async Task ApiRoute_UndeclaredOversizedResponse_IsCutAndTheConnectionClosed()
    {
        var (controller, target) = Create(Page(PageVisibility.Anonymous), Caller.None);
        controller.ControllerContext.HttpContext.Features.Set<Microsoft.AspNetCore.Http.Features.IHttpRequestLifetimeFeature>(new AbortRecorder());
        var body = new MemoryStream();
        controller.Response.Body = body;
        target.Answer = (_, _) => Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StreamContent(new Unsized(new MemoryStream(new byte[RouteProxy.MaxResponseBytes + 1])))
        });

        await Call(controller);

        Assert.True(body.Length <= RouteProxy.MaxResponseBytes);
        Assert.True(((AbortRecorder)controller.HttpContext.Features.Get<Microsoft.AspNetCore.Http.Features.IHttpRequestLifetimeFeature>()!).Aborted);
    }

    // Hides a stream's length, as a target that does not declare one.
    private sealed class Unsized : Stream
    {
        private readonly Stream _inner;

        public Unsized(Stream inner) => _inner = inner;

        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

        public override void Flush()
        {
        }

        public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, count);

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    }

    // Records the request abort the endpoint asks for.
    private sealed class AbortRecorder : Microsoft.AspNetCore.Http.Features.IHttpRequestLifetimeFeature
    {
        public bool Aborted { get; private set; }

        public CancellationToken RequestAborted { get; set; }

        public void Abort() => Aborted = true;
    }
}
