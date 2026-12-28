using System;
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
}
