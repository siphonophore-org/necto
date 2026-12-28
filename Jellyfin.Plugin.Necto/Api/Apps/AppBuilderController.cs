using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Apps;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// The calls the Apps tool makes, for administrators only.
/// </summary>
[ApiController]
[AppsSwitch]
[Authorize(Policy = HostedPage.AdministratorPolicy)]
[Route("Necto/Apps")]
public sealed class AppBuilderController : ControllerBase
{
    private const string UserIdClaim = "Jellyfin-UserId";
    private readonly AppStore _apps;
    private readonly AppCaller _caller;
    private readonly SecretProtector _secrets;

    /// <summary>
    /// Initializes a new instance of the <see cref="AppBuilderController"/> class.
    /// </summary>
    /// <param name="apps">Holds the apps.</param>
    /// <param name="caller">Runs the calls of an app.</param>
    /// <param name="secrets">Reads and writes the logins of services.</param>
    public AppBuilderController(AppStore apps, AppCaller caller, SecretProtector secrets)
    {
        _apps = apps;
        _caller = caller;
        _secrets = secrets;
    }

    /// <summary>Lists every app.</summary>
    /// <returns>The apps.</returns>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyList<AppDefinition>> List() => Ok(_apps.List().Select(AppSecrets.Hide).ToList());

    /// <summary>Saves an app, new or changed.</summary>
    /// <param name="id">The app.</param>
    /// <param name="request">The app and its icon.</param>
    /// <returns>The app as it is kept, or the reason it was not.</returns>
    [HttpPut("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public ActionResult<AppDefinition> Save([FromRoute] Guid id, [FromBody] AppSaveRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        AppIcons? icon = null;
        if (request.Icon is not null)
        {
            if (!AppIcon.TryRead(request.Icon, out var main) || !TryReadOther(request.AppleIcon, out var apple) || !TryReadOther(request.MaskableIcon, out var maskable))
            {
                return Refused(TranslationKeys.AppsErrorIcon);
            }

            icon = new AppIcons(main, apple, maskable);
        }

        return _apps.Save(request.App with { Id = id }, icon, out var problem) is { } kept ? Ok(AppSecrets.Hide(kept)) : Refused(problem!);
    }

    private static bool TryReadOther(string? text, out byte[] icon)
    {
        icon = [];
        return text is null || AppIcon.TryRead(text, out icon);
    }

    /// <summary>Deletes an app.</summary>
    /// <param name="id">The app.</param>
    /// <returns>No content, or not found.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult Delete([FromRoute] Guid id)
    {
        var app = _apps.List().FirstOrDefault(a => a.Id == id);
        if (app is null || !_apps.Delete(id))
        {
            return NotFound();
        }

        _caller.Forget(app);
        return NoContent();
    }

    /// <summary>Runs a call of an app as it is in the builder, saved or not.</summary>
    /// <param name="request">The app, the call, and what goes with it.</param>
    /// <param name="cancellationToken">Stops it when the administrator leaves.</param>
    /// <returns>What came of it, or the reason it was not run.</returns>
    [HttpPost("Try")]
    [RequestSizeLimit(ServiceForwarder.MaxRequestBytes)]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AppCallAnswer>> Try([FromBody] AppTryRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        var app = AppSecrets.Restore(AppRules.Tidy(request.App), _apps.List().FirstOrDefault(a => a.Id == request.App.Id), _secrets, out var refused);
        if ((AppRules.Problem(app, []) ?? refused) is { } problem)
        {
            return Refused(problem);
        }

        if (AppView.Any(app, request.CallId) is not { } found)
        {
            return NotFound();
        }

        var viewer = new AppViewer(Guid.TryParse(User.FindFirstValue(UserIdClaim), out var id) ? id : Guid.Empty, User.Identity?.Name ?? string.Empty, true);
        return Ok(await _caller.RunAsync(app, found.Service, found.Call, new AppCallRequest(request.Row, request.Values), viewer, StolonTranslations.RequestLanguage(Request), cancellationToken).ConfigureAwait(false));
    }

    private BadRequestObjectResult Refused(string key) => BadRequest(new { error = StolonTranslations.Get(key, StolonTranslations.RequestLanguage(Request)) });
}
