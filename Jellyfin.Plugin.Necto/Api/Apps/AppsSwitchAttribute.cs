using System;
using Jellyfin.Plugin.Necto.Configuration;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// Shows Jellyfin's not found screen for an app, and answers 404 at every other route, while Apps is off.
/// </summary>
[AttributeUsage(AttributeTargets.Class)]
public sealed class AppsSwitchAttribute : ActionFilterAttribute
{
    /// <inheritdoc />
    public override void OnActionExecuting(ActionExecutingContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!ToolSwitches.IsOn(ToolSwitches.Apps))
        {
            context.Result = context.Controller is AppsController apps && context.ActionDescriptor is ControllerActionDescriptor { ActionName: nameof(AppsController.Page) }
                ? StatusPage.ServeWebClient(apps, "necto", StatusPageScreen.NotFound)
                : new NotFoundResult();
        }
    }
}
