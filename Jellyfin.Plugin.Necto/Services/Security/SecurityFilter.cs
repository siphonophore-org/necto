using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Configuration.Security;
using MediaBrowser.Common.Extensions;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Events.Authentication;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.QuickConnect;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SecurityException = MediaBrowser.Controller.Net.SecurityException;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// Holds Jellyfin's own sign in routes until a new device is approved. It checks the password first, so only someone
/// who knows it can make the owner's phone ring, and it runs before Jellyfin's sign in, which holds the account's lock.
/// </summary>
[PluginService(ServiceLifetime.Singleton)]
public sealed class SecurityFilter : IAsyncActionFilter
{
    private const string ByName = "Users/AuthenticateByName";
    private const string ById = "Users/{userId}/Authenticate";
    private const string CodeMade = "QuickConnect/Initiate";
    private const string CodeEntered = "QuickConnect/Authorize";

    // The role Jellyfin gives administrators and API keys.
    private const string AdministratorRole = "Administrator";

    private readonly ApprovalService _approvals;
    private readonly QuickConnectCodes _codes;
    private readonly IUserManager _userManager;
    private readonly IAuthorizationContext _authorization;
    private readonly IEventManager _events;
    private readonly ILogger<SecurityFilter> _logger;

    /// <summary>
    /// Initializes a new instance of the <see cref="SecurityFilter"/> class.
    /// </summary>
    /// <param name="approvals">Decides on each device.</param>
    /// <param name="codes">Remembers the device of each Quick Connect code.</param>
    /// <param name="userManager">Finds the account and checks its password.</param>
    /// <param name="authorization">Reads the device an app says it is.</param>
    /// <param name="events">Tells Jellyfin about a wrong password, as its own sign in does.</param>
    /// <param name="logger">Writes the server log.</param>
    public SecurityFilter(ApprovalService approvals, QuickConnectCodes codes, IUserManager userManager, IAuthorizationContext authorization, IEventManager events, ILogger<SecurityFilter> logger)
    {
        _approvals = approvals ?? throw new ArgumentNullException(nameof(approvals));
        _codes = codes ?? throw new ArgumentNullException(nameof(codes));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
        _authorization = authorization ?? throw new ArgumentNullException(nameof(authorization));
        _events = events ?? throw new ArgumentNullException(nameof(events));
        _logger = logger ?? throw new ArgumentNullException(nameof(logger));
    }

    /// <inheritdoc />
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(next);
        var route = context.ActionDescriptor.AttributeRouteInfo?.Template ?? string.Empty;
        var isPassword = Is(route, ByName) || Is(route, ById);
        if ((!isPassword && !Is(route, CodeMade) && !Is(route, CodeEntered)) || !_approvals.IsOn)
        {
            await next().ConfigureAwait(false);
            return;
        }

        if (Is(route, CodeMade))
        {
            Remember(await next().ConfigureAwait(false));
            return;
        }

        try
        {
            context.Result = isPassword
                ? await PasswordAsync(context, Is(route, ByName)).ConfigureAwait(false)
                : await CodeAsync(context).ConfigureAwait(false);
        }
        catch (OperationCanceledException) when (context.HttpContext.RequestAborted.IsCancellationRequested)
        {
            _logger.LogDebug("An app hung up while its sign in waited");
            context.Result = new StatusCodeResult(StatusCodes.Status499ClientClosedRequest);
        }

        if (context.Result is null)
        {
            await next().ConfigureAwait(false);
        }
    }

    private static object? Argument(ActionExecutingContext context, string name) => context.ActionArguments.TryGetValue(name, out var value) ? value : null;

    private static bool Is(string route, string template) => string.Equals(route, template, StringComparison.OrdinalIgnoreCase);

    private async Task<IActionResult?> PasswordAsync(ActionExecutingContext context, bool byName)
    {
        var (user, name, password) = byName ? FromBody(context) : FromRoute(context);
        if (name is null)
        {
            // Jellyfin refuses what it cannot read either. Anything else would lock administrators out too.
            _logger.LogWarning("Could not read who a sign in is for, so it was left to Jellyfin");
            return null;
        }

        var auth = await _authorization.GetAuthorizationInfo(context.HttpContext.Request).ConfigureAwait(false);
        if (string.IsNullOrEmpty(auth.DeviceId) || (user is not null && _approvals.RulesFor(user).SignIn == ApprovalMode.None))
        {
            return null;
        }

        // An account that is not here yet may be made by the check itself, such as by LDAP.
        var address = context.HttpContext.GetNormalizedRemoteIP().ToString();
        user = await CheckPasswordAsync(name, password, address, auth).ConfigureAwait(false);
        var device = new AskingDevice(auth.DeviceId, auth.Device, auth.Client, address);
        var outcome = await _approvals.SignInAsync(user, device, context.HttpContext.RequestAborted).ConfigureAwait(false);

        // The same answer as a wrong password, so it gives nothing away.
        return outcome == ApprovalOutcome.Allowed ? null : throw new AuthenticationException("Invalid username or password entered.");
    }

    private async Task<IActionResult?> CodeAsync(ActionExecutingContext context)
    {
        var code = Argument(context, "code") as string;
        var callerId = Caller.UserId(context.HttpContext.User);
        var caller = callerId == Guid.Empty ? null : _userManager.GetUserById(callerId);
        var target = Argument(context, "userId") is Guid id && id != Guid.Empty ? _userManager.GetUserById(id) : caller;

        // An API key has no user, and may do what an administrator may.
        var byAdministrator = caller?.HasPermission(PermissionKind.IsAdministrator) ?? context.HttpContext.User.IsInRole(AdministratorRole);
        if (target is null || (target.Id != caller?.Id && !byAdministrator) || _approvals.RulesFor(target).SignIn == ApprovalMode.None)
        {
            return null;
        }

        // A code from before Security was on has no device to show, so it is entered again.
        if (_codes.Find(code) is not { } made)
        {
            return new StatusCodeResult(StatusCodes.Status403Forbidden);
        }

        var outcome = await _approvals.QuickConnectAsync(target, made.Device, code!, made.ExpiresUtc, byAdministrator, context.HttpContext.RequestAborted).ConfigureAwait(false);
        return outcome switch
        {
            ApprovalOutcome.Allowed => null,
            ApprovalOutcome.Authorized => new OkObjectResult(true),
            _ => new StatusCodeResult(StatusCodes.Status403Forbidden)
        };
    }

    /// <summary>Checks a password once, and answers a wrong one just as Jellyfin's own sign in does.</summary>
    private async Task<User> CheckPasswordAsync(string name, string password, string address, AuthorizationInfo auth)
    {
        User? user;
        try
        {
            user = await _userManager.AuthenticateUser(name, password, address, false).ConfigureAwait(false);
        }
        catch (SecurityException ex)
        {
            throw new SecurityException($"[{address}] {ex.Message}", ex);
        }

        if (user is not null)
        {
            return user;
        }

        await _events.PublishAsync(new AuthenticationRequestEventArgs(new AuthenticationRequest
        {
            App = auth.Client,
            AppVersion = auth.Version,
            DeviceId = auth.DeviceId,
            DeviceName = auth.Device,
            RemoteEndPoint = address,
            Username = name
        })).ConfigureAwait(false);
        throw new AuthenticationException("Invalid username or password entered.");
    }

    // Jellyfin's body type is in its API assembly, which a plugin does not build against, so it is read by name.
    private (User? User, string? Name, string Password) FromBody(ActionExecutingContext context)
    {
        var body = context.ActionArguments.Values.FirstOrDefault(v => v?.GetType().Name == "AuthenticateUserByName");
        var name = body?.GetType().GetProperty("Username")?.GetValue(body) as string;
        var password = body?.GetType().GetProperty("Pw")?.GetValue(body) as string;
        return string.IsNullOrWhiteSpace(name) ? (null, null, string.Empty) : (_userManager.GetUserByName(name), name, password ?? string.Empty);
    }

    private (User? User, string? Name, string Password) FromRoute(ActionExecutingContext context)
    {
        var user = Argument(context, "userId") is Guid id && id != Guid.Empty ? _userManager.GetUserById(id) : null;
        return (user, user?.Username, Argument(context, "pw") as string ?? string.Empty);
    }

    private void Remember(ActionExecutedContext done)
    {
        if ((done.Result as ObjectResult)?.Value is QuickConnectResult made)
        {
            _codes.Remember(made.Code, new AskingDevice(made.DeviceId, made.DeviceName, made.AppName, done.HttpContext.GetNormalizedRemoteIP().ToString()));
        }
    }
}
