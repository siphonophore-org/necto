using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.CustomPages;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Invites;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.CustomPages;

/// <summary>
/// Serves the custom pages at their own addresses under <c>/pages</c>, with their images, server side routes, and
/// stores. A Signed in page opens for administrators and the groups that give it.
/// </summary>
[ApiController]
[Route("pages")]
public class CustomPagesController : ControllerBase, IActionFilter
{
    private const string AdminPolicy = "RequiresElevation";

    private const string HtmlContentType = "text/html; charset=utf-8";

    // ONE policy for author content on every path. The anonymous path and the loading screen must not
    // diverge: a srcdoc frame inherits its embedder's policy, so whatever is withheld here is withheld from
    // author content, and two policies would make the same page behave differently depending on its tier.
    //
    // The boundary that actually protects the viewer is the sandboxed, opaque-origin iframe in
    // PageService.Render, not this header. Content that escaped that sandbox could exfiltrate by simply
    // navigating, which no CSP directive governs, so tightening the fetch directives buys almost no
    // security while silently breaking ordinary pages (CDN scripts, web fonts, embeds, form posts).
    // The fetch directives are therefore permissive, and the directives that protect the framing
    // document itself stay locked down:
    //   object-src 'none'    - no legacy plugin content.
    //   base-uri 'none'      - a <base> tag cannot repoint the wrapper's relative URLs, which is what
    //                          keeps author `asset/{name}` references resolving to /pages/asset/{name}.
    //   frame-ancestors 'self' - embeddable by the Jellyfin origin (a dashboard or another page), not
    //                          by third-party sites.
    // form-action is unset, so pages may post forms. It is omitted rather than set to a value, so both
    // paths agree by construction.
    private const string PageCsp =
        "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; "
        + "object-src 'none'; base-uri 'none'; frame-ancestors 'self'";

    // The page policy less base-uri, for the web client screens, whose frame sets its own base address. The page the
    // loading screen writes in brings base-uri 'none' and object-src 'none' in its own meta policy, which the document
    // keeps, so author content runs under the same policy on both paths.
    private const string ScreenCsp =
        "default-src * data: blob: 'unsafe-inline' 'unsafe-eval'; "
        + "object-src 'none'; frame-ancestors 'self'";

    // The largest store request body. The record cap governs the payload, and the rest of the allowance
    // covers the envelope around it.
    private const int StoreBodyLimit = StoreService.MaxRecordBytes + 4096;

    private readonly IPageService _pages;
    private readonly IStoreService _stores;
    private readonly IAuthorizationContext _authorization;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IServerApplicationPaths _paths;
    private readonly PermissionService _permissions;
    private readonly SecretProtector _secrets;
    private readonly INetworkManager _network;
    private readonly PageCallLimiter _limiter;

    /// <summary>
    /// Initializes a new instance of the <see cref="CustomPagesController"/> class.
    /// </summary>
    /// <param name="pages">Finds and renders the pages.</param>
    /// <param name="stores">Holds the store records.</param>
    /// <param name="authorization">Finds the calling user.</param>
    /// <param name="httpClientFactory">Forwards the server side routes.</param>
    /// <param name="paths">Locates the web client's favicon.</param>
    /// <param name="permissions">Gives what the calling user's groups allow.</param>
    /// <param name="secrets">Reads route passwords back.</param>
    /// <param name="network">Tells whether a caller is on the local network, for the remote access check.</param>
    /// <param name="limiter">Throttles callers who are not signed in.</param>
    public CustomPagesController(
        IPageService pages,
        IStoreService stores,
        IAuthorizationContext authorization,
        IHttpClientFactory httpClientFactory,
        IServerApplicationPaths paths,
        PermissionService permissions,
        SecretProtector secrets,
        INetworkManager network,
        PageCallLimiter limiter)
    {
        _pages = pages ?? throw new ArgumentNullException(nameof(pages));
        _stores = stores ?? throw new ArgumentNullException(nameof(stores));
        _authorization = authorization ?? throw new ArgumentNullException(nameof(authorization));
        _httpClientFactory = httpClientFactory ?? throw new ArgumentNullException(nameof(httpClientFactory));
        _paths = paths;
        _permissions = permissions ?? throw new ArgumentNullException(nameof(permissions));
        _secrets = secrets ?? throw new ArgumentNullException(nameof(secrets));
        _network = network ?? throw new ArgumentNullException(nameof(network));
        _limiter = limiter ?? throw new ArgumentNullException(nameof(limiter));
    }

    /// <summary>
    /// Gets the guard that checks a route's target addresses after its name resolves.
    /// </summary>
    internal SsrfGuard RouteGuard { get; init; } = SsrfGuard.PrivateNetworkAllowed;

    /// <summary>Shows the not found screen for a page, and answers 404 at every other /pages route, while Pages is off.</summary>
    /// <param name="context">The action about to run.</param>
    [NonAction]
    public void OnActionExecuting(ActionExecutingContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!ToolSwitches.IsOn(ToolSwitches.Pages))
        {
            // A page itself is the not found screen, which goes back to Jellyfin. Every other route answers 404.
            var isPage = context.ActionDescriptor is Microsoft.AspNetCore.Mvc.Controllers.ControllerActionDescriptor action && action.ActionName == nameof(Get);
            context.Result = isPage ? HardenScreen(StatusPage.ServeWebClient(this, "necto", StatusPageScreen.NotFound)) : NotFound();
        }
    }

    /// <inheritdoc />
    [NonAction]
    public void OnActionExecuted(ActionExecutedContext context)
    {
    }

    /// <summary>
    /// Entry point for a page. An Anyone page renders directly. A page that needs a signed in viewer starts on the web
    /// client's loading screen, whose script asks for the content with the viewer's sign-in. A missing page gets the web
    /// client's not found screen.
    /// </summary>
    /// <param name="slug">The page slug.</param>
    /// <returns>The page, its loading screen, or the not found screen.</returns>
    [HttpGet("{slug}")]
    [AllowAnonymous]
    [Produces("text/html")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ContentResult Get(string slug)
    {
        var page = _pages.Find(slug);
        if (page is null)
        {
            return HardenScreen(StatusPage.ServeWebClient(this, "necto", StatusPageScreen.NotFound));
        }

        if (!page.Visibility.RequiresAuth())
        {
            Harden();
            return Content(_pages.Render(page, WebClientContentStyle.Style(this, PagePath(page.Slug))), HtmlContentType);
        }

        var loader = LoaderMarkup(_pages.LoaderValues(page.Slug, page.Visibility, StolonTranslations.RequestLanguage(Request)));
        return HardenScreen(StatusPage.ServeWebClient(this, "necto", StatusPageScreen.Loading, content: loader, title: string.IsNullOrWhiteSpace(page.Title) ? null : page.Title));
    }

    /// <summary>
    /// Writes what the web client's loading screen carries for a page that needs a signed in viewer: the page's slug,
    /// tier, and denied sentence, and the script that asks for the page with the viewer's sign-in.
    /// </summary>
    /// <param name="values">The loader's values, each HTML encoded here.</param>
    /// <returns>The markup placed after the screen's spinner.</returns>
    internal static string LoaderMarkup(IReadOnlyDictionary<string, string> values)
    {
        ArgumentNullException.ThrowIfNull(values);
        return TemplateLoader.Fill("necto_pages_loader", values.ToDictionary(v => v.Key, v => System.Net.WebUtility.HtmlEncode(v.Value), StringComparer.Ordinal));
    }

    /// <summary>
    /// Gives the address a page shows at, without the server's base path, which its fonts resolve against.
    /// </summary>
    /// <param name="slug">The page's slug.</param>
    /// <returns>The path, such as <c>/pages/family</c>.</returns>
    internal static string PagePath(string slug) => "/pages/" + slug;

    /// <summary>
    /// Serves the web client's favicon so pages can reuse the server's real icon at a stable path.
    /// </summary>
    /// <returns>The favicon bytes, or 404 when none could be located.</returns>
    [HttpGet("favicon.ico")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult Favicon() => PublicPage.Favicon(_paths, Response);

    /// <summary>
    /// Serves a hosted anonymous image asset by name. Referenced from pages as <c>asset/{name}</c>.
    /// </summary>
    /// <param name="name">The asset name.</param>
    /// <returns>The asset bytes, or 404 when no anonymous asset matches.</returns>
    [HttpGet("asset/{name}")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult Asset(string name)
    {
        // Browsers fetch images without the viewer's token, so this endpoint can only ever serve
        // anonymous assets. Gated assets are embedded into their pages as data: URIs on render and
        // return 404 here so the public endpoint does not disclose which gated names exist.
        var asset = _pages.FindAsset(name);
        if (asset is null || asset.Visibility.RequiresAuth())
        {
            return NotFound();
        }

        var bytes = _pages.GetAssetBytes(asset);
        if (bytes is null)
        {
            return NotFound();
        }

        var contentType = asset.ContentType is not null
            && asset.ContentType.StartsWith("image/", StringComparison.OrdinalIgnoreCase)
                ? asset.ContentType
                : "application/octet-stream";

        // Assets render fine as <img>/CSS backgrounds, but a script-bearing format (e.g. SVG) opened as a
        // top-level document would otherwise run same-origin. The sandbox CSP neutralizes that without
        // affecting embedded image rendering.
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; sandbox";
        Response.Headers["X-Content-Type-Options"] = "nosniff";

        // Public assets are cached by browsers and by any shared cache in front of the server. Raising an
        // asset's tier therefore does not retract copies already handed out: expect it to stay fetchable
        // for up to this window. Anything that must be retracted immediately should be deleted, not
        // re-tiered.
        Response.Headers["Cache-Control"] = "public, max-age=300";
        return File(bytes, contentType);
    }

    /// <summary>
    /// Returns the rendered content of a user-tier page to any signed-in user.
    /// </summary>
    /// <param name="slug">The page slug.</param>
    /// <returns>The page HTML.</returns>
    [HttpGet("{slug}/user")]
    [Authorize]
    [Produces("text/html")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult> UserContent(string slug)
    {
        var page = _pages.Find(slug);
        if (page is null || page.Visibility != PageVisibility.User)
        {
            return NotFound();
        }

        if (!await AllowsCallerAsync(page).ConfigureAwait(false))
        {
            return StatusCode(StatusCodes.Status403Forbidden);
        }

        Harden();
        return Content(_pages.Render(page, WebClientContentStyle.Style(this, PagePath(page.Slug))), HtmlContentType);
    }

    /// <summary>
    /// Returns the rendered content of an admin-tier page to administrators.
    /// </summary>
    /// <param name="slug">The page slug.</param>
    /// <returns>The page HTML.</returns>
    [HttpGet("{slug}/admin")]
    [Authorize(Policy = AdminPolicy)]
    [Produces("text/html")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult> AdminContent(string slug)
    {
        var page = _pages.Find(slug);
        if (page is null || page.Visibility != PageVisibility.Admin)
        {
            return NotFound();
        }

        Harden();
        return Content(_pages.Render(page, WebClientContentStyle.Style(this, PagePath(page.Slug))), HtmlContentType);
    }

    /// <summary>
    /// Finds the calling user and asks whether their groups give a Signed in page.
    /// </summary>
    /// <remarks>
    /// Both the tier and this run before <see cref="IPageService.Render"/>, so a refused viewer is never sent the
    /// page. A caller that does not count as signed in counts as no user. An API key carries no user and is in no
    /// group, so it is refused too.
    /// </remarks>
    /// <param name="page">The page asked for.</param>
    /// <returns><c>true</c> when the caller may open the page.</returns>
    private async Task<bool> AllowsCallerAsync(CustomPage page)
        => PageAccess.MayOpen(page, CallerPermissions(await SignedInAsync().ConfigureAwait(false)));

    /// <summary>
    /// Finds the caller behind the request when it counts as signed in, by <see cref="SignedInCaller"/>.
    /// </summary>
    /// <returns>The caller's authorization, or <c>null</c> for a caller who is not signed in.</returns>
    private Task<AuthorizationInfo?> SignedInAsync() => SignedInCaller.ResolveAsync(_authorization, _network, Request);

    /// <summary>
    /// Works out what a caller's groups allow, or nothing for a caller with no user, such as an API key.
    /// </summary>
    /// <param name="info">The caller's authorization, or <c>null</c> for a caller who is not signed in.</param>
    /// <returns>The caller's permissions, or <c>null</c>.</returns>
    private EffectivePermissions? CallerPermissions(AuthorizationInfo? info)
        => info is null || info.IsApiKey || info.User is null || info.UserId == Guid.Empty ? null : _permissions.For(info.User);

    /// <summary>
    /// Forwards a page's named server side route to its configured target. The page calls this through the
    /// injected <c>serverFetch</c> helper, so a browser never faces the target directly and the target's
    /// credentials stay on the server.
    /// </summary>
    /// <remarks>
    /// The route target is fixed in configuration and never comes from the caller, so this is not an open
    /// proxy: a page can only reach the resources an administrator wired up for it. Access is gated to
    /// exactly the audience of the page the route belongs to, checked before anything is forwarded.
    /// </remarks>
    /// <param name="slug">The page slug.</param>
    /// <param name="name">The route name.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The target's response, 401/403/404 when the caller or route is not permitted, 413 for an
    /// oversized body, 429 or 503 when a caller who is not signed in is over its share, or 502/504 when the target
    /// could not answer.</returns>
    [HttpGet("{slug}/api/{name}")]
    [HttpPost("{slug}/api/{name}")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status502BadGateway)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    [ProducesResponseType(StatusCodes.Status504GatewayTimeout)]
    public async Task<IActionResult> ApiRoute(string slug, string name, CancellationToken cancellationToken)
    {
        var page = _pages.Find(slug);
        var route = page?.ApiRoutes?.FirstOrDefault(r =>
            string.Equals(r.Name, name, StringComparison.OrdinalIgnoreCase));
        if (page is null || route is null)
        {
            return NotFound();
        }

        var caller = await SignedInAsync().ConfigureAwait(false);
        var access = PageAccessStatus(page, caller);
        if (access != StatusCodes.Status200OK)
        {
            return StatusCode(access);
        }

        // A caller who is not signed in is held to an address budget and a share of the route slots.
        var client = ClientAddress.Key(HttpContext.Connection.RemoteIpAddress);
        if (caller is null)
        {
            if (!_limiter.TryAcquire(PageCallKind.Route, client))
            {
                return TooManyCalls(PageCallKind.Route, client, null, TranslationKeys.PagesErrorTooManyRouteCalls);
            }

            if (!_limiter.TryEnterRoute())
            {
                Response.Headers.RetryAfter = "5";
                return StatusCode(StatusCodes.Status503ServiceUnavailable, new ApiError(Text(TranslationKeys.PagesErrorRoutesBusy)));
            }
        }

        try
        {
            return await ForwardRouteAsync(route, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            if (caller is null)
            {
                _limiter.ReleaseRouteSlot();
            }
        }
    }

    /// <summary>
    /// Forwards a route call the caller may make and copies the target's answer to the response as it arrives.
    /// </summary>
    /// <param name="route">The route.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The status refusing the call, or an empty result once the answer is written.</returns>
    private async Task<IActionResult> ForwardRouteAsync(PageApiRoute route, CancellationToken cancellationToken)
    {
        byte[]? body = null;
        if (Request.ContentLength is > 0 || HttpMethods.IsPost(Request.Method))
        {
            // A route on an Anyone page is reachable without signing in, so the body is capped as it is
            // read rather than buffered whole and measured afterwards.
            var (read, tooLarge) = await ReadBodyAsync(RouteProxy.MaxRequestBytes, cancellationToken).ConfigureAwait(false);
            if (tooLarge)
            {
                return StatusCode(StatusCodes.Status413PayloadTooLarge);
            }

            body = read;
        }

        var requestHeaders = Request.Headers
            .Select(h => new KeyValuePair<string, string>(h.Key, h.Value.ToString()));

        var forwarded = await RouteProxy.ForwardAsync(
            _httpClientFactory,
            route,
            Request.Method,
            body,
            Request.ContentType,
            requestHeaders,
            _secrets.Unprotect(route.Password),
            cancellationToken,
            RouteGuard).ConfigureAwait(false);

        if (forwarded is null)
        {
            return StatusCode(StatusCodes.Status502BadGateway);
        }

        await using (forwarded.ConfigureAwait(false))
        {
            // A target that could not answer becomes a gateway status rather than an unhandled exception.
            if (forwarded.Error != ForwardError.None)
            {
                Response.Headers["Cache-Control"] = "no-store";
                return forwarded.Error == ForwardError.AddressRefused
                    ? StatusCode(forwarded.StatusCode, new ApiError(Text(TranslationKeys.PagesErrorRouteAddressRefused)))
                    : StatusCode(forwarded.StatusCode);
            }

            // The relay is an allow list, so the target cannot set cookies, CORS, or framing policy on the
            // Jellyfin origin. The headers this endpoint sets itself are applied after it regardless, so they
            // win even if the allow list ever grows to include one of them.
            foreach (var header in forwarded.Headers)
            {
                Response.Headers[header.Key] = header.Value;
            }

            Response.Headers["Cache-Control"] = "no-store";
            Response.Headers["X-Content-Type-Options"] = "nosniff";

            // The response is served from the Jellyfin origin, so a target answering with HTML would run
            // script there if somebody navigated to the route directly. The sandbox directive puts such a
            // document on an opaque origin with scripts off. It is applied only to types a browser renders
            // as a scriptable document, since a sandboxed PDF cannot open in the browser's viewer. A page
            // reading the route through fetch is unaffected either way, since a response's policy only
            // applies when it is rendered as a document.
            if (RouteProxy.NeedsSandbox(forwarded.ContentType))
            {
                Response.Headers["Content-Security-Policy"] = "sandbox";
            }

            Response.StatusCode = forwarded.StatusCode;
            Response.ContentType = forwarded.ContentType ?? "application/octet-stream";

            // The status is already sent, so a body that runs past the cap or the deadline ends the connection,
            // and the caller never takes a cut off answer for a whole one.
            if (await forwarded.CopyToAsync(Response.Body, cancellationToken).ConfigureAwait(false) != ForwardError.None)
            {
                HttpContext.Abort();
            }

            return new EmptyResult();
        }
    }

    /// <summary>
    /// Returns the records in a store the caller is allowed to see, newest first.
    /// </summary>
    /// <remarks>
    /// Stores are addressed by name rather than through a page, so which page is calling has no bearing
    /// on what comes back. The store's own read tier and read scope decide everything, which is what
    /// lets a page that collects submissions and a page that reports on them work against the same
    /// records without one of them silently widening the other's audience.
    /// </remarks>
    /// <param name="name">The store name.</param>
    /// <param name="id">An optional single record ID to fetch instead of the whole store.</param>
    /// <returns>The records, or the status refusing the caller.</returns>
    [HttpGet("store/{name}/read")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> StoreRead(string name, [FromQuery] string? id)
    {
        var store = _stores.Find(name);
        if (store is null)
        {
            return NotFound();
        }

        var caller = await ResolveStoreCallerAsync(store).ConfigureAwait(false);
        var level = StoreAccess.ResolveRead(store, caller);
        if (level == StoreAccessLevel.None)
        {
            return Refuse(caller);
        }

        var owner = StoreAccess.OwnerFilter(level, caller);
        PageJson.NoStore(Response);

        if (!string.IsNullOrEmpty(id))
        {
            var single = _stores.ReadOne(store, id, owner);
            return single is null ? NotFound() : PageJson.Content(single);
        }

        var records = _stores.Read(store, owner);
        return PageJson.Content(new StoreReadResponse
        {
            Records = records,
            Count = records.Count,
            Limit = StoreService.EffectiveMaxRecords(store),
            Scope = level == StoreAccessLevel.All ? "all" : "own"
        });
    }

    /// <summary>
    /// Creates a record, or replaces the payload of one the caller may modify.
    /// </summary>
    /// <remarks>
    /// A body carrying no <c>id</c> creates a record and the server assigns its ID, timestamps, and
    /// owner. A body carrying an <c>id</c> replaces that record's payload and leaves the rest alone, so
    /// an administrator writing a status onto a submission never takes ownership of it away from the
    /// person who submitted it.
    /// </remarks>
    /// <param name="name">The store name.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The stored record, or the status refusing the write.</returns>
    [HttpPost("store/{name}/write")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    [ProducesResponseType(StatusCodes.Status507InsufficientStorage)]
    public async Task<IActionResult> StoreWrite(string name, CancellationToken cancellationToken)
    {
        var store = _stores.Find(name);
        if (store is null)
        {
            return NotFound();
        }

        var caller = await ResolveStoreCallerAsync(store).ConfigureAwait(false);
        if (!StoreAccess.CanCreate(store, caller))
        {
            return Refuse(caller);
        }

        var client = ClientAddress.Key(HttpContext.Connection.RemoteIpAddress);
        if (IsNotSignedIn(caller) && !_limiter.TryAcquire(PageCallKind.StoreWrite, client))
        {
            return TooManyCalls(PageCallKind.StoreWrite, client, null, TranslationKeys.PagesErrorTooManyStoreWrites);
        }

        var (body, tooLarge) = await ReadBodyAsync(StoreBodyLimit, cancellationToken).ConfigureAwait(false);
        if (tooLarge)
        {
            return StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        JsonNode? envelope;
        try
        {
            envelope = body.Length == 0 ? null : JsonNode.Parse(body);
        }
        catch (JsonException)
        {
            return BadRequest();
        }

        var recordId = ReadStringProperty(envelope, "id");
        var data = ReadProperty(envelope, "data");

        // The record's primary element. It only ever names the record in the activity log, so it is
        // never interpreted and the store caps and flattens it before it reaches an administrator.
        var label = ReadStringProperty(envelope, "label");

        PageJson.NoStore(Response);

        if (string.IsNullOrEmpty(recordId))
        {
            // A caller who is not signed in owns no record, so the records it may add are counted by its address.
            if (IsNotSignedIn(caller) && !_limiter.TryAcquire(PageCallKind.StoreRecord, client, store.Name.ToLowerInvariant()))
            {
                return TooManyCalls(PageCallKind.StoreRecord, client, store.Name.ToLowerInvariant(), TranslationKeys.PagesErrorTooManyStoreRecords);
            }

            var created = _stores.Create(store, data, label, caller.UserId);
            return StoreResult(created);
        }

        // Updating an existing record is a different grant from creating one, so it is resolved
        // separately rather than inferred from the caller having got this far.
        var modify = StoreAccess.ResolveModify(store, caller);
        if (modify == StoreAccessLevel.None)
        {
            return Refuse(caller);
        }

        var updated = _stores.Update(store, recordId, data, label, StoreAccess.OwnerFilter(modify, caller));
        return StoreResult(updated);
    }

    /// <summary>
    /// Deletes one record the caller may modify.
    /// </summary>
    /// <param name="name">The store name.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>204 when a record was deleted, otherwise the refusing status.</returns>
    [HttpPost("store/{name}/delete")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> StoreDelete(string name, CancellationToken cancellationToken)
    {
        var store = _stores.Find(name);
        if (store is null)
        {
            return NotFound();
        }

        var caller = await ResolveStoreCallerAsync(store).ConfigureAwait(false);
        var modify = StoreAccess.ResolveModify(store, caller);
        if (modify == StoreAccessLevel.None)
        {
            return Refuse(caller);
        }

        var client = ClientAddress.Key(HttpContext.Connection.RemoteIpAddress);
        if (IsNotSignedIn(caller) && !_limiter.TryAcquire(PageCallKind.StoreWrite, client))
        {
            return TooManyCalls(PageCallKind.StoreWrite, client, null, TranslationKeys.PagesErrorTooManyStoreWrites);
        }

        var (body, tooLarge) = await ReadBodyAsync(StoreBodyLimit, cancellationToken).ConfigureAwait(false);
        if (tooLarge)
        {
            return StatusCode(StatusCodes.Status413PayloadTooLarge);
        }

        JsonNode? envelope;
        try
        {
            envelope = body.Length == 0 ? null : JsonNode.Parse(body);
        }
        catch (JsonException)
        {
            return BadRequest();
        }

        var recordId = ReadStringProperty(envelope, "id");
        if (string.IsNullOrEmpty(recordId))
        {
            return BadRequest();
        }

        PageJson.NoStore(Response);
        return _stores.Delete(store, recordId, StoreAccess.OwnerFilter(modify, caller))
            ? NoContent()
            : NotFound();
    }

    /// <summary>
    /// Resolves the identity behind a store request.
    /// </summary>
    /// <remarks>
    /// An API key is treated as the administrator tier with no user identity, which is deliberately
    /// different from how the page endpoints treat one. A Jellyfin API key is issued by an
    /// administrator and already carries administrator reach, and a store's whole point is that
    /// something outside the browser can pick work up and write results back. Carrying no user means it
    /// can never own a record, so the Own read scope and the edit-own grant never apply to it. An API
    /// key therefore sees a store exactly as an administrator does, and nothing narrower is silently
    /// widened for it.
    ///
    /// A member who is not an administrator clears the Signed in tier only through a page they may open that calls
    /// the store, so the groups that gate the pages gate their stores too. Otherwise they are held to the Anyone tier,
    /// and keep their identity for the records they own there.
    /// </remarks>
    /// <param name="store">The store asked for.</param>
    /// <returns>The resolved caller.</returns>
    private async Task<StoreCaller> ResolveStoreCallerAsync(PageStore store)
    {
        // A token that does not count as signed in is not a credential, so the caller falls back to the anonymous
        // tier rather than failing the request outright. An anonymous store still answers it.
        var info = await SignedInAsync().ConfigureAwait(false);
        if (info is null)
        {
            return StoreCaller.Anonymous;
        }

        if (info.IsApiKey)
        {
            return new StoreCaller(PageVisibility.Admin, Guid.Empty);
        }

        if (info.User is null || info.UserId == Guid.Empty)
        {
            return StoreCaller.Anonymous;
        }

        if (info.User.HasPermission(PermissionKind.IsAdministrator))
        {
            return new StoreCaller(PageVisibility.Admin, info.UserId);
        }

        var permissions = _permissions.For(info.User);
        var opensAPage = _pages.UsingStore(store.Name).Any(page => PageAccess.MayOpen(page, permissions));
        return StoreAccess.ForMember(info.UserId, opensAPage);
    }

    /// <summary>
    /// Reads the request body, refusing anything past <paramref name="limit"/> so an oversized payload is
    /// turned away before it is parsed or forwarded rather than after.
    /// </summary>
    /// <param name="limit">The largest body accepted, in bytes.</param>
    /// <param name="cancellationToken">The cancellation token.</param>
    /// <returns>The body bytes, and whether the limit was exceeded.</returns>
    private async Task<(byte[] Body, bool TooLarge)> ReadBodyAsync(long limit, CancellationToken cancellationToken)
    {
        // An honest client declares its length, so an oversized body is refused without reading any of it.
        if (Request.ContentLength > limit)
        {
            return (Array.Empty<byte>(), true);
        }

        var body = await StreamLimits.ReadCappedAsync(Request.Body, limit, cancellationToken).ConfigureAwait(false);
        return body is null ? (Array.Empty<byte>(), true) : (body, false);
    }

    /// <summary>
    /// Maps a store write outcome onto the response the caller sees.
    /// </summary>
    /// <param name="outcome">The store's outcome.</param>
    /// <returns>The response.</returns>
    private IActionResult StoreResult((StoreWriteResult Result, StoreRecord? Record) outcome) => outcome.Result switch
    {
        StoreWriteResult.Ok when outcome.Record is not null => PageJson.Content(outcome.Record),
        StoreWriteResult.NotFound => NotFound(),
        StoreWriteResult.Full => StatusCode(StatusCodes.Status409Conflict),
        StoreWriteResult.TooLarge => StatusCode(StatusCodes.Status413PayloadTooLarge),
        StoreWriteResult.OverBudget => StatusCode(StatusCodes.Status507InsufficientStorage),
        _ => StatusCode(StatusCodes.Status500InternalServerError)
    };

    /// <summary>
    /// Returns the status for a refused store request. A caller with no credentials is told to sign in,
    /// and one that is signed in and still short of the tier is refused outright.
    /// </summary>
    /// <param name="caller">The resolved caller.</param>
    /// <returns>401 or 403.</returns>
    private StatusCodeResult Refuse(StoreCaller caller) => StatusCode(
        IsNotSignedIn(caller)
            ? StatusCodes.Status401Unauthorized
            : StatusCodes.Status403Forbidden);

    /// <summary>
    /// Works out whether a store caller came with no credentials that count, rather than as a member held to the
    /// Anyone tier.
    /// </summary>
    /// <param name="caller">The resolved caller.</param>
    /// <returns><c>true</c> for a caller who is not signed in.</returns>
    private static bool IsNotSignedIn(StoreCaller caller) => caller.Tier == PageVisibility.Anonymous && !caller.HasIdentity;

    /// <summary>
    /// Answers 429 for a caller past its share, with the seconds to wait and a reason in the visitor's language.
    /// </summary>
    /// <param name="kind">What was refused.</param>
    /// <param name="client">The caller's address key.</param>
    /// <param name="scope">What the count is kept for, or <c>null</c>.</param>
    /// <param name="reason">The reason's translation key.</param>
    /// <returns>The refusal.</returns>
    private ObjectResult TooManyCalls(PageCallKind kind, string? client, string? scope, string reason)
    {
        Response.Headers.RetryAfter = _limiter.RetryAfterSeconds(kind, client, scope).ToString(CultureInfo.InvariantCulture);
        return StatusCode(StatusCodes.Status429TooManyRequests, new ApiError(Text(reason)));
    }

    /// <summary>
    /// Gives a string in the visitor's language.
    /// </summary>
    /// <param name="key">The translation key.</param>
    /// <returns>The string.</returns>
    private string Text(string key) => StolonTranslations.Get(key, StolonTranslations.RequestLanguage(Request));

    private static JsonNode? ReadProperty(JsonNode? envelope, string name)
    {
        if (envelope is not JsonObject obj)
        {
            return null;
        }

        foreach (var property in obj)
        {
            if (string.Equals(property.Key, name, StringComparison.OrdinalIgnoreCase))
            {
                return property.Value;
            }
        }

        return null;
    }

    private static string? ReadStringProperty(JsonNode? envelope, string name)
        => ReadProperty(envelope, name) is JsonValue value && value.TryGetValue<string>(out var text)
            ? text
            : null;

    /// <summary>
    /// Works out whether a caller may reach a page's audience, by the same rule the content routes use.
    /// </summary>
    /// <param name="page">The page whose audience gates the route.</param>
    /// <param name="caller">The caller, or <c>null</c> for one who is not signed in.</param>
    /// <returns>200 when allowed, 401 when a signed in user is needed, or 403 when refused.</returns>
    private int PageAccessStatus(CustomPage page, AuthorizationInfo? caller)
    {
        if (!page.Visibility.RequiresAuth())
        {
            return StatusCodes.Status200OK;
        }

        var permissions = CallerPermissions(caller);
        if (permissions is null)
        {
            return StatusCodes.Status401Unauthorized;
        }

        return PageAccess.MayOpen(page, permissions)
            ? StatusCodes.Status200OK
            : StatusCodes.Status403Forbidden;
    }

    /// <summary>
    /// Applies the page headers to a web client screen. Its frame sets its base address, so base-uri stays open here, and
    /// the page it writes in carries base-uri 'none' itself, so author content gets the one page policy either way.
    /// </summary>
    /// <param name="screen">The screen.</param>
    /// <returns>The same screen.</returns>
    private ContentResult HardenScreen(ContentResult screen)
    {
        Harden();
        Response.Headers["Content-Security-Policy"] = ScreenCsp;
        return screen;
    }

    /// <summary>
    /// Applies the response headers that keep served pages out of caches, indexes, and third-party frames.
    /// </summary>
    private void Harden()
    {
        // Referrer-Policy, Cache-Control: no-store, and X-Robots-Tag come from the shared standalone page set.
        PublicPage.ApplyHardeningHeaders(Response);
        Response.Headers["Content-Security-Policy"] = PageCsp;
        Response.Headers["X-Content-Type-Options"] = "nosniff";

        // Older browsers read this in place of frame-ancestors 'self', and browsers that honor both prefer the CSP.
        Response.Headers["X-Frame-Options"] = "SAMEORIGIN";
    }
}
