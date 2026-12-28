using System;
using System.Collections.Generic;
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
    private readonly AppStore _apps;

    /// <summary>
    /// Initializes a new instance of the <see cref="AppBuilderController"/> class.
    /// </summary>
    /// <param name="apps">Holds the apps.</param>
    public AppBuilderController(AppStore apps)
    {
        _apps = apps;
    }

    /// <summary>Lists every app.</summary>
    /// <returns>The apps.</returns>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public ActionResult<IReadOnlyList<AppDefinition>> List() => Ok(_apps.List());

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

        return _apps.Save(request.App with { Id = id }, icon, out var problem) is { } kept ? Ok(kept) : Refused(problem!);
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
    public IActionResult Delete([FromRoute] Guid id) => _apps.Delete(id) ? NoContent() : NotFound();

    private BadRequestObjectResult Refused(string key) => BadRequest(new { error = StolonTranslations.Get(key, StolonTranslations.RequestLanguage(Request)) });
}
