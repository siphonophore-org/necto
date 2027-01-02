using System;
using System.Collections.Concurrent;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Claims;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// Serves each app at /app/{slug}/. The page and its assets carry only the app's name, color, and icon, and its screens need a sign-in.
/// Everything on a screen comes from Jellyfin's own API as the viewer, so nobody sees an item they could not already open.
/// </summary>
[ApiController]
[AppsSwitch]
[Route("app/{slug}")]
public sealed class AppsController : ControllerBase
{
    private const string UserIdClaim = "Jellyfin-UserId";

    // Only the page's own files run, with the unpacker of a comic as WebAssembly, and it only calls this server. A book's pages are frames made on the device, with styles and fonts of their own.
    private const string ContentPolicy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' blob:; font-src 'self' data: blob:; img-src 'self' data: blob:; "
        + "connect-src 'self'; frame-src 'self' blob:; media-src 'self' blob:; object-src 'none'; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'";

    private static readonly AppDefinition _preview = new() { Slug = AppRules.PreviewSlug, Name = "Necto" };
    private static readonly string _version = typeof(Plugin).Assembly.ManifestModule.ModuleVersionId.ToString("N")[..12];

    // Necto's own version, which Jellyfin lists with the app's sign-in.
    private static readonly string _release = typeof(Plugin).Assembly.GetName().Version?.ToString() ?? string.Empty;

    // The page's files as they are sent.
    private static readonly ConcurrentDictionary<string, string> _assets = new(StringComparer.Ordinal);
    private readonly AppStore _apps;
    private readonly PermissionService _permissions;
    private readonly IConfigurationStore _configuration;
    private readonly AppCaller _caller;
    private readonly AppCallLimiter _limiter;

    /// <summary>
    /// Initializes a new instance of the <see cref="AppsController"/> class.
    /// </summary>
    /// <param name="apps">Holds the apps.</param>
    /// <param name="permissions">Knows which apps the viewer's group opens.</param>
    /// <param name="configuration">Holds the style every app shares.</param>
    /// <param name="caller">Runs the calls of an app.</param>
    /// <param name="limiter">Holds back a viewer who calls too often.</param>
    public AppsController(AppStore apps, PermissionService permissions, IConfigurationStore configuration, AppCaller caller, AppCallLimiter limiter)
    {
        _apps = apps;
        _permissions = permissions;
        _configuration = configuration;
        _caller = caller;
        _limiter = limiter;
    }

    /// <summary>Serves an app's page, or the page the builder previews in.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The page, a redirect to its folder, which the installed app's scope is, or Jellyfin's not found screen.</returns>
    [HttpGet]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult Page([FromRoute] string slug)
    {
        if (Find(slug) is not { } app)
        {
            return StatusPage.ServeWebClient(this, "necto", StatusPageScreen.NotFound);
        }

        if (Request.Path.Value?.EndsWith('/') != true)
        {
            return Redirect(Request.PathBase + "/app/" + app.Slug + "/");
        }

        var language = StolonTranslations.RequestLanguage(Request);
        PublicPage.ApplyHardeningHeaders(Response);
        Response.Headers.CacheControl = "no-cache, private";
        Response.Headers.ContentSecurityPolicy = ContentPolicy;
        Response.Headers.XContentTypeOptions = "nosniff";
        return Content(
            Read("necto_app_page.html")
                .Replace("{{STRINGS}}", JsonSerializer.Serialize(AppPageStrings.For(language)), StringComparison.Ordinal)
                .Replace("{{VERSION}}", _version, StringComparison.Ordinal)
                .Replace("{{RELEASE}}", _release, StringComparison.Ordinal)
                .Replace("{{ICON}}", IconVersion(app), StringComparison.Ordinal)
                .Replace("{{LANGUAGE}}", WebUtility.HtmlEncode(language), StringComparison.Ordinal)
                .Replace("{{COLOR}}", WebUtility.HtmlEncode(app.Color), StringComparison.Ordinal)
                .Replace("{{ID}}", app.Id.ToString("N"), StringComparison.Ordinal)
                .Replace("{{NAME}}", WebUtility.HtmlEncode(app.Name), StringComparison.Ordinal),
            "text/html; charset=utf-8");
    }

    /// <summary>Serves one of the scripts or the stylesheet every app shares.</summary>
    /// <param name="slug">The app's address.</param>
    /// <param name="file">The file's name.</param>
    /// <returns>The file, or not found.</returns>
    [HttpGet("{file:regex(^[[a-z]]+\\.(css|js)$)}")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult Asset([FromRoute] string slug, [FromRoute] string file)
    {
        // Every script and stylesheet of the page is served. The worker has an address of its own.
        if (Find(slug) is null || file == "worker.js" || !Has("necto_app_" + file))
        {
            return NotFound();
        }

        KeepVersion();
        return Content(
            _assets.GetOrAdd(file, static name => Read("necto_app_" + name).Replace("{{VERSION}}", _version, StringComparison.Ordinal)),
            file.EndsWith(".css", StringComparison.Ordinal) ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8");
    }

    /// <summary>Serves the fonts and decoders some PDF files need, as one archive.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The archive, or not found.</returns>
    [HttpGet("pdfdata.zip")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult PdfData([FromRoute] string slug)
    {
        if (Find(slug) is null)
        {
            return NotFound();
        }

        KeepVersion();
        return File(Open("necto_app_pdfdata.zip"), "application/zip");
    }

    /// <summary>Serves the manifest that lets a phone install the app.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The manifest, or not found.</returns>
    [HttpGet("manifest.webmanifest")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult Manifest([FromRoute] string slug)
    {
        if (Find(slug) is not { } app)
        {
            return NotFound();
        }

        var version = ".png?v=" + IconVersion(app);
        var size = $"{AppIcon.Size}x{AppIcon.Size}";
        return WebClientApp.ServeManifest(Response, WebClientApp.Manifest(app.Name, app.Name, string.Empty, [new("icon" + version, size), new("icon-maskable" + version, size, "maskable")]));
    }

    /// <summary>Serves the service worker, which keeps the page for when the server is out of reach.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The script, or not found.</returns>
    [HttpGet("sw.js")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult Worker([FromRoute] string slug)
        => Find(slug) is { } app ? WebClientApp.ServeWorker(Response, Read("necto_app_worker.js").Replace("{{ID}}", app.Id.ToString("N"), StringComparison.Ordinal)) : NotFound();

    /// <summary>Serves the app's icon.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The icon, or not found.</returns>
    [HttpGet("icon.png")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult Icon([FromRoute] string slug) => ServeIcon(slug, IconKind.Main);

    /// <summary>Serves the icon an iPhone puts on its home screen.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The icon, or not found.</returns>
    [HttpGet("icon-apple.png")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult AppleIcon([FromRoute] string slug) => ServeIcon(slug, IconKind.Apple);

    /// <summary>Serves the icon Android cuts to its own shape.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The icon, or not found.</returns>
    [HttpGet("icon-maskable.png")]
    [AllowAnonymous]
    [ApiExplorerSettings(IgnoreApi = true)]
    public IActionResult MaskableIcon([FromRoute] string slug) => ServeIcon(slug, IconKind.Maskable);

    /// <summary>Reads the app's screens and blocks.</summary>
    /// <param name="slug">The app's address.</param>
    /// <returns>The layout, forbidden to a viewer whose group does not open the app, or not found.</returns>
    [HttpGet("layout")]
    [Authorize]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<AppLayout> Layout([FromRoute] string slug)
    {
        if (_apps.Find(slug) is not { } app)
        {
            return NotFound();
        }

        Response.Headers.CacheControl = "no-store";
        if (Viewer(app) is not { } viewer)
        {
            return Forbid();
        }

        var screens = AppView.Screens(app, viewer.IsAdministrator);
        var components = AppView.Components(app, viewer.IsAdministrator);
        return Ok(new AppLayout(
            app.Name,
            app.Color,
            screens,
            components,
            AppRules.Tidy(app.Buttons),
            app.PlayerArt,
            AppRules.Tidy(app.Player),
            AppRules.Tidy(app.OwnStyle ? app.Style : _configuration.Read(static c => c.Apps?.Style)),
            SymbolCatalog.For(app with { Screens = screens, Components = components })));
    }

    /// <summary>
    /// Runs a call of an app for the viewer.
    /// </summary>
    /// <param name="slug">The app's address.</param>
    /// <param name="id">The call.</param>
    /// <param name="request">The row and the form it was run with.</param>
    /// <param name="cancellationToken">Stops it when the viewer leaves.</param>
    /// <returns>What came of it.</returns>
    [HttpPost("call/{id:guid}")]
    [Authorize]
    [RequestSizeLimit(ServiceForwarder.MaxRequestBytes)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<AppCallAnswer>> Call([FromRoute] string slug, [FromRoute] Guid id, [FromBody] AppCallRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        if (_apps.Find(slug) is not { } app)
        {
            return NotFound();
        }

        if (Viewer(app) is not { } viewer)
        {
            return Forbid();
        }

        if (AppView.Find(app, id, viewer.IsAdministrator) is not { } found)
        {
            return NotFound();
        }

        if (!_limiter.TryAcquire(viewer.Id, id))
        {
            Response.Headers.RetryAfter = _limiter.RetryAfterSeconds(viewer.Id, id).ToString(CultureInfo.InvariantCulture);
            return StatusCode(StatusCodes.Status429TooManyRequests);
        }

        Response.Headers.CacheControl = "no-store";
        return Ok(await _caller.RunAsync(app, found.Service, found.Call, request, viewer, StolonTranslations.RequestLanguage(Request), cancellationToken).ConfigureAwait(false));
    }

    // An address with this version always holds the same file, so a phone keeps it.
    private void KeepVersion()
    {
        Response.Headers.CacheControl = Request.Query["v"] == _version ? "public, max-age=31536000, immutable" : "public, max-age=3600";
        Response.Headers.XContentTypeOptions = "nosniff";
    }

    private IActionResult ServeIcon(string slug, IconKind kind)
    {
        if (Find(slug) is not { } app)
        {
            return NotFound();
        }

        // An app saved without an icon gets Jellyfin's, so its sign-in and home screen never show a gap.
        var icon = _apps.OpenIcon(app.Id, kind) ?? Open("necto_app_default.png");

        Response.Headers.CacheControl = "public, max-age=86400";
        Response.Headers.XContentTypeOptions = "nosniff";
        return File(icon, "image/png");
    }

    // An API key belongs to no one, so it opens nothing.
    private AppViewer? Viewer(AppDefinition app)
        => Guid.TryParse(User.FindFirstValue(UserIdClaim), out var id) && id != Guid.Empty && _permissions.For(id).MayOpenApp(app.Id)
            ? new AppViewer(id, User.Identity?.Name ?? string.Empty, User.IsInRole("Administrator")) : null;

    private AppDefinition? Find(string slug) => slug == AppRules.PreviewSlug ? _preview : _apps.Find(slug);

    private static string IconVersion(AppDefinition app) => app.Updated.Ticks.ToString("x", System.Globalization.CultureInfo.InvariantCulture);

    private static string ResourceOf(string file) => typeof(Plugin).Namespace + ".Web." + file;

    private static bool Has(string file) => typeof(Plugin).Assembly.GetManifestResourceInfo(ResourceOf(file)) is not null;

    private static Stream Open(string file)
        => typeof(Plugin).Assembly.GetManifestResourceStream(ResourceOf(file))
            ?? throw new InvalidOperationException("The plugin was built without " + file + ".");

    private static string Read(string file)
    {
        using var stream = Open(file);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
