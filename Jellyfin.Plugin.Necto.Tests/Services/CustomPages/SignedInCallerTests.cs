using System;
using System.Net;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Jellyfin.Plugin.Necto.Tests.Fakes.CustomPages;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Net;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.CustomPages;

/// <summary>
/// <see cref="SignedInCaller"/> must count a request as signed in only when Jellyfin's own sign-in would.
/// </summary>
public class SignedInCallerTests
{
    private static readonly Guid Alice = Guid.Parse("11111111-1111-1111-1111-111111111111");

    private static AuthorizationInfo Info(User? user, bool authenticated = true, bool apiKey = false)
        => new() { User = user, IsAuthenticated = authenticated, IsApiKey = apiKey };

    /// <summary>
    /// An enabled user with a valid token on the local network counts as signed in.
    /// True: members reach the pages and stores their groups give.
    /// False: every member is treated as a visitor.
    /// </summary>
    [Fact]
    public void Admits_EnabledUserOnTheLocalNetwork_IsSignedIn()
    {
        Assert.True(SignedInCaller.Admits(Info(TestController.User(Alice)), fromLocalNetwork: true));
    }

    /// <summary>
    /// A token Jellyfin did not find counts as no credential.
    /// True: a revoked or made up token opens nothing.
    /// False: an old token keeps working after its session is gone.
    /// </summary>
    [Fact]
    public void Admits_UnauthenticatedToken_IsNotSignedIn()
    {
        Assert.False(SignedInCaller.Admits(Info(TestController.User(Alice), authenticated: false), fromLocalNetwork: true));
    }

    /// <summary>
    /// A disabled user counts as not signed in.
    /// True: disabling an account closes the pages and stores at once.
    /// False: a disabled member keeps using a saved token.
    /// </summary>
    [Fact]
    public void Admits_DisabledUser_IsNotSignedIn()
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.IsDisabled, true);

        Assert.False(SignedInCaller.Admits(Info(user), fromLocalNetwork: true));
    }

    /// <summary>
    /// A user without remote access counts as signed in only from the local network.
    /// True: Allow remote connections holds on the pages.
    /// False: a member kept to the local network reaches the pages from anywhere.
    /// </summary>
    [Theory]
    [InlineData(true, true)]
    [InlineData(false, false)]
    public void Admits_UserWithoutRemoteAccess_IsSignedInOnlyLocally(bool local, bool expected)
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.EnableRemoteAccess, false);

        Assert.Equal(expected, SignedInCaller.Admits(Info(user), local));
    }

    /// <summary>
    /// A user outside their access schedule counts as not signed in, and an administrator is left out of it as Jellyfin
    /// leaves them out.
    /// True: the parental schedule holds on the pages exactly as in the web client.
    /// False: a child reaches the pages at hours their schedule forbids.
    /// </summary>
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public void Admits_UserOutsideTheirSchedule_FollowsJellyfin(bool admin, bool expected)
    {
        var user = TestController.User(Alice, admin);
        user.AccessSchedules.Add(new AccessSchedule(DynamicDayOfWeek.Everyday, 25, 25, Alice));

        Assert.Equal(expected, SignedInCaller.Admits(Info(user), fromLocalNetwork: true));
    }

    /// <summary>
    /// An API key counts as signed in wherever it calls from.
    /// True: tools outside the browser keep reaching stores.
    /// False: an administrator's API key is refused like a visitor.
    /// </summary>
    [Fact]
    public void Admits_ApiKey_IsSignedIn()
    {
        Assert.True(SignedInCaller.Admits(Info(null, apiKey: true), fromLocalNetwork: false));
    }

    /// <summary>
    /// Resolving a request that Jellyfin cannot read gives no caller rather than an exception.
    /// True: a malformed token makes the caller a visitor.
    /// False: a bad header fails the request with a server error.
    /// </summary>
    [Fact]
    public async Task ResolveAsync_TokenThatFails_GivesNoCaller()
    {
        var authorization = TestController.Authorization(null, failure: new SecurityException("bad token"));
        var context = new DefaultHttpContext();

        Assert.Null(await SignedInCaller.ResolveAsync(authorization, TestController.Network(true), context.Request));
    }

    /// <summary>
    /// Resolving checks the request's remote address against the local network.
    /// True: the remote access rule sees where the request comes from.
    /// False: every caller looks local and the remote rule never applies.
    /// </summary>
    [Fact]
    public async Task ResolveAsync_AsksAboutTheRemoteAddress()
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.EnableRemoteAccess, false);
        var asked = (IPAddress?)null;
        var network = InterfaceStub.Of<INetworkManager>(("IsInLocalNetwork", args =>
        {
            asked = args[0] as IPAddress;
            return false;
        }));
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Parse("203.0.113.7");

        var info = await SignedInCaller.ResolveAsync(TestController.Authorization(user), network, context.Request);

        Assert.Null(info);
        Assert.Equal(IPAddress.Parse("203.0.113.7"), asked);
    }
}
