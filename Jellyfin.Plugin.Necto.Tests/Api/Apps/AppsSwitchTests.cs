using System;
using System.Collections.Generic;
using System.IO;
using Jellyfin.Plugin.Necto.Api.Apps;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Apps;

/// <summary>
/// What the apps' addresses answer while the tool is on and off. It reads the loaded plugin's settings, so it runs on
/// its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public class AppsSwitchTests
{
    /// <summary>
    /// While Apps is off, an app's page shows the not found screen and every other route answers 404.
    /// True: turning the tool off takes every app down.
    /// False: an app would still open, or a page would show a bare error.
    /// </summary>
    /// <param name="action">The route's action.</param>
    /// <param name="on">Whether Apps is on.</param>
    /// <param name="answer">What it answers, or <c>null</c> when the route runs.</param>
    [Theory]
    [InlineData("Page", false, typeof(ContentResult))]
    [InlineData("Layout", false, typeof(NotFoundResult))]
    [InlineData("Worker", false, typeof(NotFoundResult))]
    [InlineData("Page", true, null)]
    [InlineData("Layout", true, null)]
    public void WhileAppsIsOff_NothingIsServed(string action, bool on, Type? answer)
    {
        TestPlugin.CreateWithSettings().MutateConfiguration(c => { c.Apps.Enabled = on; return false; });
        var store = new AppStore(Path.Combine(Path.GetTempPath(), Path.GetRandomFileName()), NullLogger<AppStore>.Instance, TimeProvider.System);
        var actionContext = new ActionContext(new DefaultHttpContext(), new RouteData(), new ControllerActionDescriptor { ActionName = action });
        var controller = new AppsController(store, new PermissionService(new FakeConfigurationStore(), new FakeUsers().Manager), new FakeConfigurationStore(), new AppCaller(InterfaceStub.Of<System.Net.Http.IHttpClientFactory>(), InterfaceStub.Of<Jellyfin.Plugin.Necto.Services.Apps.IStoreService>(), new Siphonophore.Stolon.SecretProtector("tests", NullLogger.Instance), new FakeUsers().Manager), new Jellyfin.Plugin.Necto.Services.Apps.AppCallLimiter()) { ControllerContext = new ControllerContext(actionContext) };
        var context = new ActionExecutingContext(actionContext, new List<IFilterMetadata>(), new Dictionary<string, object?>(), controller);

        new AppsSwitchAttribute().OnActionExecuting(context);

        Assert.Equal(answer, context.Result?.GetType());
        Assert.Equal(answer is null ? null : 404, context.Result switch { ContentResult page => page.StatusCode, NotFoundResult gone => gone.StatusCode, _ => null });
    }
}
