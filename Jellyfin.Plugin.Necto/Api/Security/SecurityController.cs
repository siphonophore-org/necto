using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Mime;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Services.Security;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.QuickConnect;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// Serves the security page at /security/ in Stolon's web client shell, where a member approves new devices and sees
/// their own, and the routes the Security tool uses. The page itself is served to anyone and signs its viewer in, and
/// every route it calls needs that sign in. While Security is off nothing here is found.
/// </summary>
[ApiController]
[Authorize]
[Route("security")]
[Produces(MediaTypeNames.Application.Json)]
public class SecurityController : ControllerBase, IActionFilter
{
    private const string AdminPolicy = "RequiresElevation";
    private const string DeviceIdClaim = "Jellyfin-DeviceId";

    /// <summary>The security page, in the web client's signed in shell.</summary>
    internal static readonly HostedPage SecurityPage = new("necto", HostedPageAccess.User, HostedPageContent.Resource(typeof(Plugin).Assembly, "Web.necto_security_page.html"))
    {
        Frame = HostedPageFrame.WebClient,
        Translations = "Necto/Translations",
        Title = "Security",
        Mark = "Security",
        MarkIcon = "lock",
        Manifest = "security/manifest.webmanifest",
        TouchIcon = UserPageApp.TouchIcon("security")
    };

    private readonly ApprovalService _approvals;
    private readonly DeviceKeeper _keeper;
    private readonly QuickConnectCodes _codes;
    private readonly IQuickConnect _quickConnect;
    private readonly IUserManager _userManager;

    /// <summary>
    /// Initializes a new instance of the <see cref="SecurityController"/> class.
    /// </summary>
    /// <param name="approvals">Decides on each device.</param>
    /// <param name="keeper">Keeps what was decided.</param>
    /// <param name="codes">Knows the device of each Quick Connect code.</param>
    /// <param name="quickConnect">Says whether Quick Connect is on.</param>
    /// <param name="userManager">Finds the users.</param>
    public SecurityController(ApprovalService approvals, DeviceKeeper keeper, QuickConnectCodes codes, IQuickConnect quickConnect, IUserManager userManager)
    {
        _approvals = approvals ?? throw new ArgumentNullException(nameof(approvals));
        _keeper = keeper ?? throw new ArgumentNullException(nameof(keeper));
        _codes = codes ?? throw new ArgumentNullException(nameof(codes));
        _quickConnect = quickConnect ?? throw new ArgumentNullException(nameof(quickConnect));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
    }

    // ------------------------------------------------------------------ page

    /// <summary>
    /// Serves the security page.
    /// </summary>
    /// <returns>The page, or a redirect to the address with a trailing slash, which its app's folder is.</returns>
    [HttpGet]
    [AllowAnonymous]
    [Produces("text/html")]
    [ApiExplorerSettings(IgnoreApi = true)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status302Found)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult Page()
        => Request.Path.Value?.EndsWith('/') != true
            ? Redirect(Request.PathBase + Request.Path + "/" + Request.QueryString)
            : UserPageGuard.Secure(this, SecurityPage.Serve(this));

    /// <summary>Serves the web app manifest that lets a browser install the page.</summary>
    /// <returns>The manifest.</returns>
    [HttpGet("manifest.webmanifest")]
    [AllowAnonymous]
    [Produces("application/manifest+json")]
    [ApiExplorerSettings(IgnoreApi = true)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public IActionResult WebManifest() => UserPageApp.Manifest(this, "security", "Jellyfin Security", "Security", "Approve new devices for Jellyfin");

    /// <summary>Serves the installed app's service worker.</summary>
    /// <returns>The script.</returns>
    [HttpGet("sw.js")]
    [AllowAnonymous]
    [Produces("text/javascript")]
    [ApiExplorerSettings(IgnoreApi = true)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public IActionResult ServiceWorker() => WebClientApp.ServeWorker(Response, WebClientApp.ServiceWorker("necto-security"));

    /// <summary>Serves Stolon's web push script, which the service worker loads to show notifications.</summary>
    /// <returns>The script.</returns>
    [HttpGet("push-worker.js")]
    [AllowAnonymous]
    [Produces("text/javascript")]
    [ApiExplorerSettings(IgnoreApi = true)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public IActionResult PushWorker() => UserPageApp.PushWorker(this);

    /// <summary>Serves one of the installed app's icons.</summary>
    /// <param name="name">The icon's file name.</param>
    /// <returns>The icon, or not found.</returns>
    [HttpGet("icons/{name}")]
    [AllowAnonymous]
    [Produces("image/png")]
    [ApiExplorerSettings(IgnoreApi = true)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult AppIcon([FromRoute] string name) => UserPageApp.Icon(this, "security", name);

    // ------------------------------------------------------------------ signed-in users

    /// <summary>
    /// Gives what the page shows: the requests the viewer may decide, and their own approved and denied devices.
    /// </summary>
    /// <returns>The viewer's requests and devices.</returns>
    [HttpGet("/Security/Mine")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<MySecurityView> Mine()
    {
        if (Viewer() is not { } viewer)
        {
            return Forbid();
        }

        var mode = _approvals.RulesFor(viewer).SignIn;
        var covered = mode != ApprovalMode.None;
        return Ok(new MySecurityView(
            IsAdministrator(viewer),
            covered,
            covered && _quickConnect.IsEnabled,
            mode == ApprovalMode.User,
            _approvals.RequestsFor(viewer).Select(r => View(r, viewer)).ToList(),
            covered ? OwnDevices(viewer, DeviceVerdict.Approved) : Array.Empty<DeviceView>(),
            covered ? OwnDevices(viewer, DeviceVerdict.Denied) : Array.Empty<DeviceView>()));
    }

    /// <summary>
    /// Approves a request, which lets its device in now and from then on.
    /// </summary>
    /// <param name="id">The request.</param>
    /// <returns>204, or 404 when it is gone or not the caller's to decide.</returns>
    [HttpPost("/Security/Requests/{id:guid}/Approve")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Approve([FromRoute] Guid id) => DecideAsync(id, DeviceVerdict.Approved);

    /// <summary>
    /// Denies a request, which blocks its device until it is unblocked.
    /// </summary>
    /// <param name="id">The request.</param>
    /// <returns>204, or 404 when it is gone or not the caller's to decide.</returns>
    [HttpPost("/Security/Requests/{id:guid}/Deny")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Deny([FromRoute] Guid id) => DecideAsync(id, DeviceVerdict.Denied);

    /// <summary>
    /// Ignores a request, which refuses its device for the hours in Settings.
    /// </summary>
    /// <param name="id">The request.</param>
    /// <returns>204, or 404 when it is gone or not the caller's to decide.</returns>
    [HttpPost("/Security/Requests/{id:guid}/Ignore")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Ignore([FromRoute] Guid id) => DecideAsync(id, DeviceVerdict.Ignored);

    /// <summary>
    /// Removes one of the caller's own approved devices, which signs it out and makes it ask again.
    /// </summary>
    /// <param name="body">The device.</param>
    /// <param name="cancellationToken">Stops the change.</param>
    /// <returns>204, or 404 when the caller has no such device.</returns>
    [HttpPost("/Security/Mine/Devices/Remove")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RemoveMine([FromBody] DeviceBody body, CancellationToken cancellationToken)
    {
        if (Viewer() is not { } viewer)
        {
            return Forbid();
        }

        return await _approvals.ForgetAsync(viewer, body?.DeviceId ?? string.Empty, DeviceVerdict.Approved, cancellationToken).ConfigureAwait(false) ? NoContent() : NotFound();
    }

    /// <summary>
    /// Unblocks one of the caller's own denied devices, so it may ask again. Where administrators approve, only they unblock.
    /// </summary>
    /// <param name="body">The device.</param>
    /// <param name="cancellationToken">Stops the change.</param>
    /// <returns>204, 403 where only an administrator may, or 404 when the caller has no such device.</returns>
    [HttpPost("/Security/Mine/Devices/Unblock")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UnblockMine([FromBody] DeviceBody body, CancellationToken cancellationToken)
    {
        if (Viewer() is not { } viewer || _approvals.RulesFor(viewer).SignIn != ApprovalMode.User)
        {
            return Forbid();
        }

        return await _approvals.ForgetAsync(viewer, body?.DeviceId ?? string.Empty, DeviceVerdict.Denied, cancellationToken).ConfigureAwait(false) ? NoContent() : NotFound();
    }

    /// <summary>
    /// Finds the device a Quick Connect code was made for, so its owner sees what they let in.
    /// </summary>
    /// <param name="body">The code.</param>
    /// <returns>The device, or 404 for a code that ended or was never made.</returns>
    [HttpPost("/Security/QuickConnect/Find")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<CodeDeviceView> FindCode([FromBody] CodeBody body)
    {
        if (Viewer() is not { } viewer)
        {
            return Forbid();
        }

        return _codes.Find(body?.Code?.Trim()) is { } made
            ? Ok(new CodeDeviceView(made.Device.Name, made.Device.App, made.Device.Address, _approvals.RulesFor(viewer).QuickConnect == ApprovalMode.Admin))
            : NotFound();
    }

    /// <summary>
    /// Lets the device behind a Quick Connect code in to the caller's own account.
    /// </summary>
    /// <param name="body">The code.</param>
    /// <param name="cancellationToken">Stops the wait for an administrator. The request stays.</param>
    /// <returns>204 once it is in, 202 while it waits for an administrator, 403 for a blocked device, or 404 for a code that ended.</returns>
    [HttpPost("/Security/QuickConnect/Approve")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ApproveCode([FromBody] CodeBody body, CancellationToken cancellationToken)
    {
        if (Viewer() is not { } viewer)
        {
            return Forbid();
        }

        var code = body?.Code?.Trim();
        if (_codes.Find(code) is not { } made)
        {
            return NotFound();
        }

        return await _approvals.EnterCodeAsync(viewer, made.Device, code!, made.ExpiresUtc, cancellationToken).ConfigureAwait(false) switch
        {
            ApprovalOutcome.Authorized => NoContent(),
            ApprovalOutcome.TimedOut => Accepted(),
            ApprovalOutcome.Allowed => NotFound(),
            _ => StatusCode(StatusCodes.Status403Forbidden)
        };
    }

    // ------------------------------------------------------------------ administrators

    /// <summary>
    /// Lists every request that waits, oldest first.
    /// </summary>
    /// <returns>The requests.</returns>
    [HttpGet("/Security/Requests")]
    [Authorize(Policy = AdminPolicy)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<IReadOnlyList<SignInRequestView>> Requests()
    {
        var viewer = Viewer();
        return Ok(_approvals.Requests().Select(r => View(r, viewer)).ToList());
    }

    /// <summary>
    /// Lists one page of every account's devices, the last decided first.
    /// </summary>
    /// <param name="query">The page, the search, and Approved, Denied, or Ignored in the filter, or All.</param>
    /// <param name="user">Only this user's devices, or empty for everyone's.</param>
    /// <returns>The page.</returns>
    [HttpGet("/Security/Devices")]
    [Authorize(Policy = AdminPolicy)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<PagedResult<DeviceView>> Devices([FromQuery] PagedQuery? query, [FromQuery] Guid? user)
        => Ok(TablePage.Of(Rows(user), query, d => d.State, d => new[] { d.UserName, d.Name, d.App }));

    /// <summary>
    /// Counts the requests that wait and the devices by what was decided.
    /// </summary>
    /// <returns>The counts by state.</returns>
    [HttpGet("/Security/Stats")]
    [Authorize(Policy = AdminPolicy)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult<IReadOnlyDictionary<string, int>> Stats()
    {
        var by = Rows(null).GroupBy(d => d.State).ToDictionary(g => g.Key, g => g.Count(), StringComparer.Ordinal);
        by["Waiting"] = _approvals.Requests().Count;
        return Ok(by);
    }

    /// <summary>
    /// Forgets what was decided about a device, so it asks again. This unblocks a denied device, and removes an approved one.
    /// </summary>
    /// <param name="body">The account and the device.</param>
    /// <param name="cancellationToken">Stops the change.</param>
    /// <returns>204, or 404 when nothing was decided about it.</returns>
    [HttpPost("/Security/Devices/Forget")]
    [Authorize(Policy = AdminPolicy)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Forget([FromBody] DeviceBody body, CancellationToken cancellationToken)
    {
        if (body?.UserId is not { } userId || body.DeviceId is not { Length: > 0 } deviceId || _userManager.GetUserById(userId) is not { } user)
        {
            return NotFound();
        }

        var verdict = _keeper.VerdictOn(userId, deviceId);
        return verdict != DeviceVerdict.Unknown && await _approvals.ForgetAsync(user, deviceId, verdict, cancellationToken).ConfigureAwait(false) ? NoContent() : NotFound();
    }

    /// <inheritdoc />
    [NonAction]
    public void OnActionExecuting(ActionExecutingContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!_approvals.IsOn)
        {
            context.Result = context.ActionDescriptor.AttributeRouteInfo?.Template == "security"
                ? StatusPage.ServeWebClient(this, "necto", StatusPageScreen.NotFound)
                : NotFound();
        }
    }

    /// <inheritdoc />
    [NonAction]
    public void OnActionExecuted(ActionExecutedContext context)
    {
    }

    private static bool IsAdministrator(User user) => user.HasPermission(PermissionKind.IsAdministrator);

    private SignInRequestView View(ApprovalRequest request, User? viewer)
        => new(request.Id, request.UserId, request.UserName, request.Device.Name, request.Device.App, request.Device.Address, request.Kind == ApprovalKind.QuickConnect, viewer is not null && _approvals.MayDecide(request, viewer), request.CreatedUtc, request.ExpiresUtc);

    private List<DeviceView> OwnDevices(User viewer, DeviceVerdict verdict)
        => _keeper.Devices(viewer.Id).Where(d => d.Device.Verdict == verdict).Select(d => View(viewer, d.Device))
            .OrderByDescending(d => d.IsCurrent).ThenByDescending(d => d.DecidedUtc).ToList();

    private DeviceView View(User user, KeptDevice device)
        => new(device.Id, user.Id, user.Username, device.Name, device.App, device.Verdict.ToString(), device.DecidedUtc, device.UntilUtc,
            Caller.UserId(User) == user.Id && string.Equals(User.FindFirst(DeviceIdClaim)?.Value, device.Id, StringComparison.OrdinalIgnoreCase));

    private User? Viewer() => Caller.UserId(User) is var id && id != Guid.Empty ? _userManager.GetUserById(id) : null;

    // An administrator's own devices are not listed, since nothing here applies to them.
    private List<DeviceView> Rows(Guid? only)
    {
        var users = _userManager.GetUsers().Where(u => !IsAdministrator(u)).ToDictionary(u => u.Id);
        return _keeper.Devices(only is { } id && id != Guid.Empty ? id : null)
            .Where(d => users.ContainsKey(d.UserId))
            .Select(d => View(users[d.UserId], d.Device))
            .OrderByDescending(d => d.DecidedUtc)
            .ThenBy(d => d.UserName, StringComparer.CurrentCultureIgnoreCase)
            .ToList();
    }

    private async Task<IActionResult> DecideAsync(Guid id, DeviceVerdict verdict)
        => Viewer() is { } viewer && await _approvals.DecideAsync(id, verdict, viewer).ConfigureAwait(false) ? NoContent() : NotFound();
}
