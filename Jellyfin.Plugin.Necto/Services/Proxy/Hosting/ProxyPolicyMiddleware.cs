using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.AspNetCore.Server.Kestrel.Core.Features;
using Microsoft.Net.Http.Headers;
using Yarp.ReverseProxy.Forwarder;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Hosting;

/// <summary>
/// The first stop for every request: classifies the client, applies <see cref="RequestPolicy"/>, sets
/// per-request limits, tags the request with its YARP route, and adds security headers to the response.
/// </summary>
public sealed class ProxyPolicyMiddleware
{
    /// <summary>
    /// The internal header that tells YARP which Jellyfin route, media or not, a request belongs to. Any copy
    /// sent by a client is removed first, and the transforms remove it again before forwarding.
    /// </summary>
    public const string RouteHeader = "X-Ddns-Proxy-Route";

    /// <summary>The header Jellyfin adds to every response with how long the request took. Never passed on.</summary>
    public const string ResponseTimeHeader = "X-Response-Time-Ms";

    /// <summary>How many Quick Connect requests one address group may start in <see cref="QuickConnectPeriod"/>.</summary>
    public const int QuickConnectStarts = 5;

    /// <summary>How many Quick Connect polls one address group may send in <see cref="QuickConnectPollPeriod"/>, about one a second.</summary>
    public const int QuickConnectPolls = 5;

    /// <summary>The seconds a client refused for want of a request slot is asked to wait before it tries again.</summary>
    public const int RetryAfterSeconds = 5;

    /// <summary>The period <see cref="QuickConnectStarts"/> counts over.</summary>
    public static readonly TimeSpan QuickConnectPeriod = TimeSpan.FromMinutes(10);

    /// <summary>The period <see cref="QuickConnectPolls"/> counts over.</summary>
    public static readonly TimeSpan QuickConnectPollPeriod = TimeSpan.FromSeconds(5);

    // The most a sign-in request may send, and how long it may take to send it.
    private const int SignInBodyLimit = 16 * 1024;
    private static readonly TimeSpan _signInReadLimit = TimeSpan.FromSeconds(10);

    // How much more an IPv6 /56 and /48 may do than one address group, as for sign-ins in flight.
    private static readonly int[] _tierFactors = { 1, 2, 4 };

    private readonly RequestDelegate _next;
    private readonly ProxyRuntimeHolder _holder;
    private readonly Http01ChallengeStore _challenges;
    private readonly IAccessRecorder _recorder;
    private readonly IFailureTracker _failures;
    private readonly ConnectionGate _gate;
    private readonly LocalTrafficWatch _localTraffic;
    private readonly TimeProvider _time;
    private readonly RequestRateLimiter _rates;

    /// <summary>
    /// Initializes a new instance of the <see cref="ProxyPolicyMiddleware"/> class.
    /// </summary>
    /// <param name="next">The next middleware.</param>
    /// <param name="holder">The runtime holder.</param>
    /// <param name="challenges">Pending HTTP-01 challenges.</param>
    /// <param name="recorder">Where the address each client used is reported.</param>
    /// <param name="failures">Where failed sign-ins from the internet are reported, for bans.</param>
    /// <param name="gate">The connection gate, whose block list, ban and country filters every request passes.</param>
    /// <param name="localTraffic">Notices when every visitor looks local.</param>
    /// <param name="time">The clock for Quick Connect's limits and stalled writes.</param>
    public ProxyPolicyMiddleware(RequestDelegate next, ProxyRuntimeHolder holder, Http01ChallengeStore challenges, IAccessRecorder recorder, IFailureTracker failures, ConnectionGate gate, LocalTrafficWatch localTraffic, TimeProvider time)
    {
        _localTraffic = localTraffic;
        _gate = gate;
        _failures = failures;
        _next = next;
        _holder = holder;
        _challenges = challenges;
        _recorder = recorder;
        _time = time;
        _rates = new RequestRateLimiter(_time);
    }

    /// <summary>
    /// The address a request used, like <c>https://media.example.com:8920</c>, for the history.
    /// </summary>
    /// <param name="request">The request.</param>
    /// <returns>The scheme, host and port, lower-cased.</returns>
    public static string AccessUrl(HttpRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        // Rebuilt from the parsed name and port rather than the raw header, which a client can pad to tens of
        // kilobytes. This string is kept in memory and in history.
        var name = request.Host.Host;
        if (name.Length > 253)
        {
            name = name[..253];
        }

        var port = request.Host.Port is { } p and > 0 and <= 65535 ? ":" + p.ToString(CultureInfo.InvariantCulture) : string.Empty;
        return (request.Scheme + "://" + name + port).ToLowerInvariant();
    }

    /// <summary>
    /// Whether Jellyfin's answer to a sign-in is a failed one. From the internet every answer that is not a success
    /// counts, such as 403 for a disabled user. From the local network a wrong password's 401 or 403 does, and 404
    /// where a wrong code or PIN answers with it. An answer the proxy gave itself, such as 502 while Jellyfin is
    /// down, never counts.
    /// </summary>
    /// <param name="status">The response status.</param>
    /// <param name="path">The base-relative path.</param>
    /// <param name="internet">Whether the client is on the internet.</param>
    /// <param name="proxyAnswered">Whether the proxy gave the answer rather than Jellyfin.</param>
    /// <returns>True for a failed sign-in.</returns>
    public static bool IsFailedSignIn(int status, PathString path, bool internet, bool proxyAnswered = false)
    {
        if (proxyAnswered)
        {
            return false;
        }

        if (internet)
        {
            return status is < 200 or >= 300;
        }

        return status is StatusCodes.Status401Unauthorized or StatusCodes.Status403Forbidden
            || (status == StatusCodes.Status404NotFound && PathRules.FailsAsNotFound(path));
    }

    /// <summary>
    /// The buckets a Quick Connect request from the internet is counted in, per address group and, for IPv6, per /56
    /// and /48, or none for any other path.
    /// </summary>
    /// <param name="path">The base-relative path.</param>
    /// <param name="address">The normalized client address.</param>
    /// <returns>The buckets, empty when the path is not limited.</returns>
    public static IReadOnlyList<RateLimit> QuickConnectLimits(PathString path, IPAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);
        var (kind, capacity, period) = PathRules.IsQuickConnectInitiate(path)
            ? ("qc-start:", QuickConnectStarts, QuickConnectPeriod)
            : PathRules.IsQuickConnectPoll(path)
                ? ("qc-poll:", QuickConnectPolls, QuickConnectPollPeriod)
                : (string.Empty, 0, TimeSpan.Zero);
        if (capacity == 0)
        {
            return Array.Empty<RateLimit>();
        }

        return NetworkClassifier.TierKeys(address).Select((key, i) => new RateLimit(kind + key, capacity * _tierFactors[i], period)).ToList();
    }

    /// <summary>
    /// Runs the middleware.
    /// </summary>
    /// <param name="context">The request.</param>
    /// <returns>A task.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        var runtime = _holder.Current;
        var request = context.Request;
        var client = context.Connection.RemoteIpAddress;
        var clientAddress = client is null ? null : NetworkClassifier.Normalize(client);
        var local = runtime.Classifier.IsLocal(client);
        var host = HostnameMatcher.Normalize(request.Host.Host);
        var publicName = HostnameMatcher.IsPublicName(host) && runtime.IsConfiguredHost(host);
        _localTraffic.Observe(local, publicName, clientAddress, DateTime.UtcNow);
        var facts = new RequestFacts(local, request.IsHttps, request.Host.Host, request.Method, request.Path, request.QueryString, request.Headers.UserAgent.ToString());
        var decision = RequestPolicy.Decide(runtime, facts, _challenges);

        // The connection was checked when it opened, but a client blocked or banned since then must not keep
        // using it, and plain HTTP is only checked here. Certificate checks always get through.
        if (!local && clientAddress is { } address && decision.Action != RequestAction.Challenge
            && !_gate.Filters.All(f => f.Allow(address, runtime)))
        {
            context.Abort();
            return;
        }

        switch (decision.Action)
        {
            case RequestAction.Drop:
                context.Abort();
                return;
            case RequestAction.Forbidden:
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                if (decision.Value.Length > 0)
                {
                    context.Response.ContentType = "text/plain; charset=utf-8";
                    await context.Response.WriteAsync(decision.Value, context.RequestAborted).ConfigureAwait(false);
                }

                return;
            case RequestAction.Redirect:
                context.Response.StatusCode = StatusCodes.Status308PermanentRedirect;
                context.Response.Headers.Location = decision.Value;
                return;
            case RequestAction.Challenge:
                context.Response.StatusCode = StatusCodes.Status200OK;
                context.Response.ContentType = "text/plain";
                await context.Response.WriteAsync(decision.Value, context.RequestAborted).ConfigureAwait(false);
                return;
            case RequestAction.Robots:
                context.Response.StatusCode = StatusCodes.Status200OK;
                context.Response.ContentType = "text/plain; charset=utf-8";
                context.Response.Headers[SearchEngines.HeaderName] = SearchEngines.NoIndex;
                await context.Response.WriteAsync(SearchEngines.RobotsTxt, context.RequestAborted).ConfigureAwait(false);
                return;
            case RequestAction.Crawler:
                if (clientAddress is not null)
                {
                    foreach (var filter in _gate.Filters)
                    {
                        filter.RecordCrawler(clientAddress);
                    }
                }

                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.Headers[SearchEngines.HeaderName] = SearchEngines.NoIndex;
                return;
        }

        var route = decision.Route!;
        var path = route.IsJellyfin ? PathRules.StripBase(request.Path, runtime.BaseUrl) : request.Path;
        var cluster = route.IsJellyfin && PathRules.IsMedia(path) ? route.Id + ProxyRuntime.MediaSuffix : route.Id;
        request.Headers.Remove(RouteHeader);
        request.Headers[RouteHeader] = cluster;

        // An upload that declares a size over the limit is refused before the backend hears about it. Without
        // a declared size the limit still stops the body mid-stream.
        var limitMb = route.Options?.MaxBodyMb ?? EffectiveSettings.MaxRequestBodyMb(runtime, local);
        if (limitMb > 0 && request.ContentLength > limitMb * 1024L * 1024L)
        {
            context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
            return;
        }

        // A route to another service may refuse WebSockets, for an app that should never hold one open.
        var webSocket = IsWebSocket(context);
        if (route.Options is { WebSockets: false } && webSocket)
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }

        // Quick Connect hands out a code anyone signed in may approve, so starting and polling are kept to a human pace.
        if (!local && clientAddress is not null && route.IsJellyfin
            && QuickConnectLimits(path, clientAddress) is { Count: > 0 } quickConnect
            && _rates.TryTake(quickConnect) is var wait && wait > TimeSpan.Zero)
        {
            Refuse(context, StatusCodes.Status429TooManyRequests, (int)Math.Ceiling(wait.TotalSeconds));
            return;
        }

        ApplyLimits(context, runtime, local, limitMb, webSocket);
        context.Response.OnStarting(() =>
        {
            ApplySecurityHeaders(context, runtime);
            if (route.HideFromSearch)
            {
                context.Response.Headers[SearchEngines.HeaderName] = SearchEngines.NoIndex;
            }

            return Task.CompletedTask;
        });

        if (clientAddress is not null)
        {
            _recorder.RecordRequest(clientAddress, AccessUrl(request), request.Headers.UserAgent.ToString(), local);
        }

        // HTTP/2 lets one connection carry many requests, and each is a connection to the backend, so internet
        // clients are capped on requests in flight per address group, and in all for each service so the local
        // network keeps a quarter of its connections. Local clients are never capped.
        ConnectionGate.RequestSlot? slot = null;
        if (!local && clientAddress is not null)
        {
            var limits = ConnectionGate.RequestLimits(runtime.Options, cluster, ProxyConfigProvider.ConnectionsOf(route), runtime.Classifier.IsRelay(clientAddress));
            try
            {
                slot = await _gate.EnterRequestAsync(clientAddress, context.Features.Get<ConnectionGate.ClientKeys>(), limits, context.RequestAborted).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
            {
                // The client went away while it waited. Nothing is left to answer.
                return;
            }

            if (slot is null)
            {
                Refuse(context, StatusCodes.Status503ServiceUnavailable, RetryAfterSeconds);
                return;
            }
        }

        try
        {
            await ForwardAsync(context, runtime, route, path, clientAddress, local).ConfigureAwait(false);
        }
        finally
        {
            if (slot is not null)
            {
                _gate.ExitRequest(slot);
            }
        }
    }

    // A refusal the proxy answers itself, with when to try again.
    private static void Refuse(HttpContext context, int status, int retryAfterSeconds)
    {
        context.Response.StatusCode = status;
        context.Response.Headers.RetryAfter = Math.Max(1, retryAfterSeconds).ToString(CultureInfo.InvariantCulture);
    }

    private async Task ForwardAsync(HttpContext context, ProxyRuntime runtime, RuntimeRoute route, PathString path, IPAddress? clientAddress, bool local)
    {
        var request = context.Request;

        // Only Jellyfin's sign-in is read for failures. Another service's paths mean nothing to the ban list.
        var signIn = clientAddress is not null && route.IsJellyfin && PathRules.IsSignIn(path);
        var internetSignIn = signIn && !local;

        // The username is read now, while the body is still here to read, and only used if the sign-in fails.
        var username = string.Empty;
        if (signIn)
        {
            (var proceed, username) = await ReadSignInBodyAsync(context, internetSignIn).ConfigureAwait(false);
            if (!proceed)
            {
                return;
            }
        }

        if (internetSignIn && !_gate.TryEnterSignIn(clientAddress!))
        {
            Refuse(context, StatusCodes.Status429TooManyRequests, 1);
            return;
        }

        try
        {
            await _next(context).ConfigureAwait(false);
        }
        finally
        {
            if (internetSignIn)
            {
                _gate.ExitSignIn(clientAddress!);
            }
        }

        // YARP marks an answer it gave itself, such as 502 while Jellyfin restarts, or a client that went away.
        var proxyAnswered = context.Features.Get<IForwarderErrorFeature>() is not null;
        if (signIn && IsFailedSignIn(context.Response.StatusCode, path, internetSignIn, proxyAnswered))
        {
            _recorder.RecordSignInFailure(clientAddress!, AccessUrl(request), username);

            // The ban takes effect at once: every connection from the address is closed, streams included.
            if (!local && _failures.RecordFailure(clientAddress!, runtime.Options))
            {
                context.Abort();
                _gate.Recheck();
            }
        }
    }

    // A sign-in is a few hundred bytes. From the internet it is read in full, quickly, before it takes a sign-in
    // slot, so a client trickling a large body cannot hold the slots every other user behind the same address
    // needs. Either way the username in it is returned, for the history should the sign-in fail. A local client
    // is never limited: its body is only read when it says up front that it is small.
    private static async Task<(bool Proceed, string Username)> ReadSignInBodyAsync(HttpContext context, bool limited)
    {
        var request = context.Request;
        if (!limited && request.ContentLength is not (> 0 and <= SignInBodyLimit))
        {
            return (true, string.Empty);
        }

        if (request.ContentLength > SignInBodyLimit)
        {
            context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
            return (false, string.Empty);
        }

        var size = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (limited && size is { IsReadOnly: false })
        {
            size.MaxRequestBodySize = SignInBodyLimit;
        }

        request.EnableBuffering(SignInBodyLimit, SignInBodyLimit);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
        if (limited)
        {
            deadline.CancelAfter(_signInReadLimit);
        }

        try
        {
            using var body = new MemoryStream();
            await request.Body.CopyToAsync(body, deadline.Token).ConfigureAwait(false);
            request.Body.Position = 0;
            return (true, SignInBody.Username(body.GetBuffer().AsSpan(0, (int)body.Length)));
        }
        catch (OperationCanceledException) when (!context.RequestAborted.IsCancellationRequested)
        {
            context.Response.StatusCode = StatusCodes.Status408RequestTimeout;
            return (false, string.Empty);
        }
        catch (OperationCanceledException)
        {
            // The client went away mid-body. Nothing is left to answer, and it is not an error.
            return (false, string.Empty);
        }
        catch (Exception ex) when (ex is Microsoft.AspNetCore.Http.BadHttpRequestException or IOException)
        {
            context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
            return (false, string.Empty);
        }
    }

    // A WebSocket opens as an HTTP/1.1 upgrade, or on HTTP/2 as an extended CONNECT for the websocket protocol.
    private static bool IsWebSocket(HttpContext context)
    {
        if (context.Features.Get<IHttpUpgradeFeature>() is { IsUpgradableRequest: true }
            && context.Request.Headers.Upgrade.ToString().Contains("websocket", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        return context.Features.Get<IHttpExtendedConnectFeature>() is { IsExtendedConnect: true, Protocol: var protocol }
            && string.Equals(protocol, "websocket", StringComparison.OrdinalIgnoreCase);
    }

    private void ApplyLimits(HttpContext context, ProxyRuntime runtime, bool local, int mb, bool webSocket)
    {
        var bodyFeature = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (bodyFeature is { IsReadOnly: false })
        {
            bodyFeature.MaxRequestBodySize = mb <= 0 ? null : mb * 1024L * 1024L;
        }

        var rate = EffectiveSettings.MinResponseBytesPerSecond(runtime, context.Request.Path);

        // A slow reader from the internet holds a connection to the service, and HTTP/2 has no minimum send rate, so
        // a response whose writes stall is given up on. Media is left alone, since a paused player stops reading,
        // and a WebSocket writes past the response body.
        if (!local && rate is not null && !webSocket)
        {
            var guard = new StallGuardStream(context.Response.Body, StallGuardStream.Limit, _time, context.Abort);
            context.Response.Body = guard;
            context.Response.RegisterForDisposeAsync(guard);
        }

        // Kestrel only lets HTTP/1.1 requests set a response rate. HTTP/2 would take one server-wide value for every
        // stream, media included, so HTTP/2 relies on the guard above.
        if (!HttpProtocol.IsHttp11(context.Request.Protocol))
        {
            return;
        }

        var rateFeature = context.Features.Get<IHttpMinResponseDataRateFeature>();
        if (rateFeature is not null)
        {
            rateFeature.MinDataRate = rate is { } bytes ? new MinDataRate(bytes, TimeSpan.FromSeconds(5)) : null;
        }
    }

    private static void ApplySecurityHeaders(HttpContext context, ProxyRuntime runtime)
    {
        var headers = context.Response.Headers;
        headers.Remove(HeaderNames.Server);
        headers.Remove("X-Powered-By");

        // Jellyfin times every request and says how long it took, which helps a client measure what it should not.
        headers.Remove(ResponseTimeHeader);

        if (!headers.ContainsKey(HeaderNames.XContentTypeOptions))
        {
            headers.XContentTypeOptions = "nosniff";
        }

        if (!headers.ContainsKey("Referrer-Policy"))
        {
            headers["Referrer-Policy"] = "same-origin";
        }

        if (EffectiveSettings.SameOriginFramesOnly(runtime)
            && !headers.ContainsKey(HeaderNames.XFrameOptions)
            && !headers.ContentSecurityPolicy.ToString().Contains("frame-ancestors", StringComparison.OrdinalIgnoreCase))
        {
            headers.XFrameOptions = "SAMEORIGIN";
        }

        // HSTS only on HTTPS and only for configured names: sending it for a bare IP or a LAN name would pin
        // HTTPS onto names that have no valid certificate.
        if (EffectiveSettings.HstsMaxAgeDays(runtime) is { } days
            && context.Request.IsHttps
            && runtime.IsConfiguredHost(context.Request.Host.Host)
            && !headers.ContainsKey(HeaderNames.StrictTransportSecurity))
        {
            var seconds = days * 86400L;
            headers.StrictTransportSecurity = "max-age=" + seconds.ToString(CultureInfo.InvariantCulture);
        }
    }
}
