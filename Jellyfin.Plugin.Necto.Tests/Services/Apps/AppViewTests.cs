using System;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// Tests for <see cref="AppView"/>.
/// </summary>
public class AppViewTests
{
    /// <summary>
    /// What: Draws an app for a member and for an administrator.
    /// True: The member gets no administrator block or button, and can run only the calls they see.
    /// False: A hidden button can still be run by its id.
    /// </summary>
    [Fact]
    public void AMemberGetsAndRunsOnlyWhatTheySee()
    {
        var (list, remove, secret, unused) = (Call(), Call(), Call(), Call());
        var app = AppRulesTests.App("a",
            new AppBlock { Type = BlockType.Rows, CallId = list.Id, Actions = [new AppAction { CallId = remove.Id, Audience = AppAudience.Administrators }] },
            new AppBlock { Type = BlockType.Values, Audience = AppAudience.Administrators, Tiles = [new AppTile { CallId = secret.Id }] }) with
        { Services = [new AppService { Name = "S", Calls = [list, remove, secret, unused] }] };
        Assert.Empty(Assert.Single(AppView.Screens(app, false)[0].Blocks).Actions);
        Assert.Equal(2, AppView.Screens(app, true)[0].Blocks.Count);
        Assert.Equal((true, false, false, false), (Runs(list, false), Runs(remove, false), Runs(secret, false), Runs(unused, false)));
        Assert.Equal((true, true, true, false), (Runs(list, true), Runs(remove, true), Runs(secret, true), Runs(unused, true)));

        static AppCall Call() => new() { Id = Guid.NewGuid(), Name = "C" };
        bool Runs(AppCall call, bool admin) => AppView.Find(app, call.Id, admin) is not null;
    }

    /// <summary>
    /// What: Reads the components of an app for a member and for an administrator.
    /// True: Each gets only the components their own screens show.
    /// False: A member can read what a component for administrators says, or one that no screen shows.
    /// </summary>
    [Fact]
    public void AViewerGetsOnlyTheComponentsTheirScreensShow()
    {
        var (shown, secret, unused) = (Component(), Component(), Component());
        var app = AppRulesTests.App("a", Block(shown), Block(shown), Block(secret) with { Audience = AppAudience.Administrators }, new AppBlock { Type = BlockType.Text, ComponentId = unused.Id }) with { Components = [shown, secret, unused] };
        Assert.Equal([shown.Id], AppView.Components(app, false).Select(c => c.Id));
        Assert.Equal([shown.Id, secret.Id], AppView.Components(app, true).Select(c => c.Id));

        static AppComponent Component() => new() { Id = Guid.NewGuid(), Name = "C" };
        static AppBlock Block(AppComponent component) => new() { Type = BlockType.Component, ComponentId = component.Id };
    }
}
