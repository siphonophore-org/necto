using System;
using System.IO;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Api.Apps;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Services.Apps;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Jellyfin.Plugin.Necto.Tests.Services.Apps;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Apps;

public sealed class AppsControllerTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName());
    private readonly AppStore _store;
    private readonly FakeUsers _users = new();
    private readonly FakeConfigurationStore _config = new();
    private readonly User _viewer;

    public AppsControllerTests()
    {
        _store = new AppStore(_folder, NullLogger<AppStore>.Instance, TimeProvider.System);
        _viewer = _users.Add("viewer");
    }

    public void Dispose()
    {
        if (Directory.Exists(_folder))
        {
            Directory.Delete(_folder, true);
        }
    }

    private AppsController Controller(string path = "/app/movies/", Guid? user = null)
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        context.User = new ClaimsPrincipal(new ClaimsIdentity(user is null ? [] : [new Claim("Jellyfin-UserId", user.Value.ToString("N"))]));
        return new AppsController(_store, new PermissionService(_config, _users.Manager), _config) { ControllerContext = new ControllerContext { HttpContext = context } };
    }

    [Fact]
    public void ThePageEscapesTheNameAndKeepsScreensPrivate()
    {
        _store.Save(AppRulesTests.App("movies", new AppBlock { Title = "Secret shelf" }) with { Name = "<b>\"Mine\"</b>{{ID}}" }, null, out _);
        var controller = Controller();
        var page = Assert.IsType<ContentResult>(controller.Page("movies")).Content!;
        Assert.Contains("&lt;b&gt;&quot;Mine&quot;&lt;/b&gt;{{ID}}", page, StringComparison.Ordinal);
        Assert.DoesNotContain("Secret shelf", page, StringComparison.Ordinal);
        Assert.Contains("data-version=\"" + typeof(Plugin).Assembly.GetName().Version + "\"", page, StringComparison.Ordinal);
        Assert.Empty(System.Text.RegularExpressions.Regex.Matches(page.Replace("{{ID}}", string.Empty, StringComparison.Ordinal), "{{[A-Z]+}}"));
        Assert.Contains("script-src 'self'", controller.Response.Headers.ContentSecurityPolicy.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public void AnAddressWithoutItsSlashIsSentToTheFolder()
    {
        _store.Save(AppRulesTests.App(), null, out _);
        Assert.Equal("/app/movies/", Assert.IsType<RedirectResult>(Controller("/app/movies").Page("movies")).Url);
        Assert.Equal(404, Assert.IsType<ContentResult>(Controller("/app/none/").Page("none")).StatusCode);
        Assert.IsType<ContentResult>(Controller("/app/preview/").Page("preview"));
    }

    [Fact]
    public void TheEarlierAddressLeadsToTheApp()
    {
        var moved = new AppsMovedController { ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() } };
        Assert.Equal("/app/movies/", Assert.IsType<RedirectResult>(moved.Moved("movies", null)).Url);
        moved.Request.QueryString = new QueryString("?v=1");
        Assert.Equal("/app/movies/icon.png?v=1", Assert.IsType<RedirectResult>(moved.Moved("movies", "icon.png")).Url);
        Assert.Contains("unregister", Assert.IsType<ContentResult>(moved.EndWorker()).Content!, StringComparison.Ordinal);
    }

    [Fact]
    public void TheManifestNamesTheApp()
    {
        _store.Save(AppRulesTests.App(), new AppIcons(AppStoreTests.Png()), out _);
        var manifest = JsonDocument.Parse(Assert.IsType<ContentResult>(Controller().Manifest("movies")).Content!).RootElement;
        Assert.Equal("Movies", manifest.GetProperty("name").GetString());
        Assert.StartsWith("icon.png?v=", manifest.GetProperty("icons")[0].GetProperty("src").GetString(), StringComparison.Ordinal);
        var icon = Assert.IsType<FileStreamResult>(Controller().Icon("movies"));
        icon.FileStream.Dispose();
        Assert.IsType<NotFoundResult>(Controller().Icon("none"));

        // An app without an icon of its own answers with Jellyfin's.
        using var fallback = Assert.IsType<FileStreamResult>(Controller().Icon("preview")).FileStream;
        Assert.True(fallback.Length > 0);
    }

    [Fact]
    public void TheLayoutIsOnlyForWhoMayOpenTheApp()
    {
        var app = AppRulesTests.App();
        _store.Save(app, null, out _);
        void Give(AppPermissions apps) => _config.Configuration.Everyone.Permissions.Apps = apps;
        Assert.IsType<ForbidResult>(Controller(user: _viewer.Id).Layout("movies").Result);

        Give(new AppPermissions { AllApps = true });
        Assert.IsType<OkObjectResult>(Controller(user: _viewer.Id).Layout("movies").Result);
        Assert.IsType<ForbidResult>(Controller().Layout("movies").Result);
        Assert.IsType<ForbidResult>(Controller(user: Guid.Empty).Layout("movies").Result);
        Assert.IsType<ForbidResult>(Controller(user: Guid.NewGuid()).Layout("movies").Result);

        Give(new AppPermissions { AppIds = [Guid.NewGuid().ToString()] });
        Assert.IsType<ForbidResult>(Controller(user: _viewer.Id).Layout("movies").Result);
        Give(new AppPermissions { AppIds = [app.Id.ToString()] });
        Assert.IsType<OkObjectResult>(Controller(user: _viewer.Id).Layout("movies").Result);

        // The group editor sends an id as Jellyfin writes it, without dashes.
        Give(new AppPermissions { AppIds = [app.Id.ToString("N")] });
        Assert.IsType<OkObjectResult>(Controller(user: _viewer.Id).Layout("movies").Result);
        Assert.IsType<NotFoundResult>(Controller(user: _viewer.Id).Layout("none").Result);
    }

    [Fact]
    public void TheLayoutCarriesTheStyle()
    {
        var app = AppRulesTests.App() with { OwnStyle = true, Style = new AppStyle { Theme = AppTheme.Light, TabBar = TabBar.Floating } };
        _store.Save(app, null, out _);
        _config.Configuration.Everyone.Permissions.Apps = new AppPermissions { AllApps = true };

        var layout = Assert.IsType<AppLayout>(Assert.IsType<OkObjectResult>(Controller(user: _viewer.Id).Layout("movies").Result).Value);
        Assert.Equal(app.Style, layout.Style);
        Assert.Contains("\"Theme\":\"Light\"", JsonSerializer.Serialize(layout), StringComparison.Ordinal);
    }

    [Fact]
    public void AnAppWithoutAStyleOfItsOwnTakesTheSharedOne()
    {
        _store.Save(AppRulesTests.App() with { Style = new AppStyle { Theme = AppTheme.Light } }, null, out _);
        _config.Configuration.Everyone.Permissions.Apps = new AppPermissions { AllApps = true };
        _config.Configuration.Apps.Style = new AppStyle { Theme = AppTheme.Black, CardCorners = 500 };
        AppStyle Shown() => Assert.IsType<AppLayout>(Assert.IsType<OkObjectResult>(Controller(user: _viewer.Id).Layout("movies").Result).Value).Style;

        Assert.Equal(new AppStyle { Theme = AppTheme.Black, CardCorners = 32 }, Shown());
        _config.Configuration.Apps.Style = null!;
        Assert.Equal(new AppStyle(), Shown());
    }

    [Fact]
    public void OnlyAnAdministratorReachesTheBuilder()
    {
        Assert.Equal("RequiresElevation", typeof(AppBuilderController).GetCustomAttributes(typeof(AuthorizeAttribute), true).Cast<AuthorizeAttribute>().Single().Policy);
        var open = typeof(AppBuilderController).GetMethods().Where(m => m.IsDefined(typeof(AllowAnonymousAttribute), false)).Select(m => m.Name);
        Assert.Empty(open);
        Assert.True(typeof(AppsController).GetMethod("Layout")!.IsDefined(typeof(AuthorizeAttribute), false));
    }
}
