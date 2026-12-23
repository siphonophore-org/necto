using System;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Api.Security;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Infrastructure;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.AspNetCore.Routing;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Security;

/// <summary>
/// Covers what the security page and the Security tool are given, and who may change what.
/// </summary>
public sealed class SecurityControllerTests : IDisposable
{
    private readonly SecurityHarness _h = new();
    private readonly QuickConnectCodes _codes;

    public SecurityControllerTests()
    {
        _codes = new QuickConnectCodes(_h.Time);
        _h.QuickConnectStub.Answer("get_IsEnabled", _ => true);
    }

    public void Dispose() => _h.Dispose();

    private SecurityController As(User user, string device = "browser")
    {
        var claims = new[] { new Claim(Caller.UserIdClaim, user.Id.ToString()), new Claim("Jellyfin-DeviceId", device) };
        return new SecurityController(_h.Approvals, _h.Keeper, _codes, _h.QuickConnect, _h.Users.Manager)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(claims, "test")) } }
        };
    }

    private static T Value<T>(ActionResult<T> answer)
        where T : class
        => Assert.IsAssignableFrom<T>(Assert.IsType<OkObjectResult>(answer.Result).Value);

    private Task<ApprovalOutcome> SignInAsync(User user, string device = "phone")
        => _h.Approvals.SignInAsync(user, SecurityHarness.Phone(device), CancellationToken.None);

    /// <summary>
    /// A member sees and decides their own requests, and no one else's.
    /// True: a request can only be approved by its owner or an administrator.
    /// False: any signed in user could let a device in to another account.
    /// </summary>
    [Fact]
    public async Task Member_DecidesOnlyTheirOwn()
    {
        var owner = _h.Users.Add("owner");
        var other = _h.Users.Add("other");
        _h.Approve(ApprovalMode.User);
        await SignInAsync(owner);

        var request = Assert.Single(Value(As(owner).Mine()).Requests);
        Assert.True(request.MayDecide);
        Assert.Empty(Value(As(other).Mine()).Requests);

        Assert.IsType<NotFoundResult>(await As(other).Approve(request.Id));
        Assert.IsType<NoContentResult>(await As(owner).Approve(request.Id));
        Assert.Equal(ApprovalOutcome.Allowed, await SignInAsync(owner));
    }

    /// <summary>
    /// In a group where administrators approve, the member is not shown the request and cannot decide it.
    /// True: the page lists only what its viewer can act on.
    /// False: the member could approve what only an administrator may.
    /// </summary>
    [Fact]
    public async Task AdminMode_OnlyAnAdministratorSeesAndDecides()
    {
        var user = _h.Users.Add("viewer");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(ApprovalMode.Admin);
        await SignInAsync(user);

        Assert.Empty(Value(As(user).Mine()).Requests);
        var request = Assert.Single(Value(As(admin).Mine()).Requests);
        Assert.IsType<NotFoundResult>(await As(user).Approve(request.Id));

        var mine = Value(As(admin).Mine());
        Assert.True(mine.IsAdministrator);
        Assert.False(mine.IsCovered);
        Assert.False(mine.CanEnterCode);
        Assert.Empty(mine.Devices);
        Assert.Empty(mine.Blocked);
        Assert.True(Assert.Single(mine.Requests).MayDecide);
        Assert.IsType<NoContentResult>(await As(admin).Deny(request.Id));
    }

    /// <summary>
    /// The page lists the viewer's approved devices with the one they are on first, and removes one of their own.
    /// True: a user signs out a device they lost.
    /// False: a blocked device would be listed, or another user's removed.
    /// </summary>
    [Fact]
    public async Task Devices_AreTheViewersOwn()
    {
        var user = _h.Users.Add("viewer");
        var other = _h.Users.Add("other");
        _h.Approve(ApprovalMode.User);
        foreach (var id in new[] { "browser", "phone" })
        {
            await SignInAsync(user, id);
            await As(user).Approve(Value(As(user).Mine()).Requests[0].Id);
        }

        await SignInAsync(user, "stranger");
        await As(user).Deny(Value(As(user).Mine()).Requests[0].Id);

        var devices = Value(As(user).Mine()).Devices;
        Assert.Equal(new[] { "browser", "phone" }, devices.Select(d => d.Id));
        Assert.True(devices[0].IsCurrent);

        Assert.IsType<NotFoundResult>(await As(other).RemoveMine(new DeviceBody("phone"), CancellationToken.None));
        Assert.IsType<NotFoundResult>(await As(user).RemoveMine(new DeviceBody("stranger"), CancellationToken.None));
        Assert.IsType<NoContentResult>(await As(user).RemoveMine(new DeviceBody("phone"), CancellationToken.None));
        Assert.Equal(new[] { "browser" }, Value(As(user).Mine()).Devices.Select(d => d.Id));
    }

    /// <summary>
    /// A member sees their denied devices, and unblocks one only where they approve their own.
    /// True: a device denied by mistake comes back without an administrator, unless one has to decide.
    /// False: a member could undo what an administrator denied, or never learn a device is blocked.
    /// </summary>
    /// <param name="mode">Who approves in the member's group.</param>
    [Theory]
    [InlineData(ApprovalMode.User)]
    [InlineData(ApprovalMode.Admin)]
    public async Task Blocked_IsUnblockedOnlyByWhoApproves(ApprovalMode mode)
    {
        var user = _h.Users.Add("viewer");
        var other = _h.Users.Add("other");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(mode);
        await SignInAsync(user, "stranger");
        await As(admin).Deny(_h.Approvals.Requests().Single().Id);

        var mine = Value(As(user).Mine());
        Assert.Equal("stranger", Assert.Single(mine.Blocked).Id);
        Assert.Empty(mine.Devices);
        Assert.Equal(mode == ApprovalMode.User, mine.CanUnblock);
        Assert.IsNotType<NoContentResult>(await As(other).UnblockMine(new DeviceBody("stranger"), CancellationToken.None));

        var answer = await As(user).UnblockMine(new DeviceBody("stranger"), CancellationToken.None);
        if (mode == ApprovalMode.User)
        {
            Assert.IsType<NoContentResult>(answer);
            Assert.Empty(Value(As(user).Mine()).Blocked);
        }
        else
        {
            Assert.IsType<ForbidResult>(answer);
            Assert.Single(Value(As(user).Mine()).Blocked);
        }
    }

    /// <summary>
    /// A code shows its device before it is let in, and approving it authorizes the code.
    /// True: the owner sees what they let in, and the device signs in.
    /// False: a code would be approved blind.
    /// </summary>
    [Fact]
    public async Task Code_ShowsItsDeviceThenLetsItIn()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User, ApprovalMode.User);
        _codes.Remember("123456", SecurityHarness.Phone("tv"));

        Assert.IsType<NotFoundResult>(As(user).FindCode(new CodeBody("000000")).Result);
        Assert.Equal("Pixel", Value(As(user).FindCode(new CodeBody(" 123456 "))).Name);
        Assert.DoesNotContain(_h.QuickConnectStub.Calls, c => c.Name == "AuthorizeRequest");

        Assert.IsType<NoContentResult>(await As(user).ApproveCode(new CodeBody("123456"), CancellationToken.None));
        Assert.Contains(_h.QuickConnectStub.Calls, c => c.Name == "AuthorizeRequest");
        Assert.Contains("tv", _h.DevicesOf(user));
    }

    /// <summary>
    /// Where administrators approve codes, entering one on the page asks them and lets nothing in.
    /// True: the member's own yes is not enough.
    /// False: the page would be a way round the group's rule.
    /// </summary>
    [Fact]
    public async Task Code_AdminMode_StillAsksAnAdministrator()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User, ApprovalMode.Admin);
        _codes.Remember("123456", SecurityHarness.Phone("tv"));

        var answer = Assert.IsAssignableFrom<IStatusCodeActionResult>(await As(user).ApproveCode(new CodeBody("123456"), CancellationToken.None));

        Assert.Equal(StatusCodes.Status202Accepted, answer.StatusCode);
        Assert.Empty(Value(As(user).Mine()).Requests);
        Assert.Single(_h.Approvals.Requests());
        Assert.DoesNotContain(_h.QuickConnectStub.Calls, c => c.Name == "AuthorizeRequest");
    }

    /// <summary>
    /// The tool lists every member's devices by state, counts them, and unblocks one. Administrators are not listed.
    /// True: a device denied by mistake can ask again.
    /// False: it would stay blocked for good.
    /// </summary>
    [Fact]
    public async Task Administrator_UnblocksADevice()
    {
        var user = _h.Users.Add("viewer");
        var admin = _h.Users.Add("admin", admin: true);
        _h.Approve(ApprovalMode.User);
        await SignInAsync(user);
        await As(admin).Deny(Value(As(admin).Requests())[0].Id);

        Assert.Equal(1, Value(As(admin).Stats())["Denied"]);
        var row = Assert.Single(Value(As(admin).Devices(new PagedQuery { Filter = "Denied" }, null)).Items);
        Assert.Equal("viewer", row.UserName);
        Assert.Empty(Value(As(admin).Devices(new PagedQuery { Filter = "Approved" }, null)).Items);

        Assert.IsType<NoContentResult>(await As(admin).Forget(new DeviceBody("phone", user.Id), CancellationToken.None));
        Assert.IsType<NotFoundResult>(await As(admin).Forget(new DeviceBody("phone", user.Id), CancellationToken.None));
        Assert.Equal(DeviceVerdict.Unknown, _h.Keeper.VerdictOn(user.Id, "phone"));
    }

    /// <summary>
    /// While Security is off every route answers not found.
    /// True: a tool that is off shows no page and answers nothing.
    /// False: the page would work with nothing behind it.
    /// </summary>
    [Fact]
    public void Off_NothingIsFound()
    {
        var user = _h.Users.Add("viewer");
        var controller = As(user);
        var context = new ActionExecutingContext(
            new ActionContext(controller.HttpContext, new RouteData(), new ActionDescriptor { AttributeRouteInfo = new AttributeRouteInfo { Template = "Security/Mine" } }),
            Array.Empty<IFilterMetadata>(),
            new System.Collections.Generic.Dictionary<string, object?>(),
            controller);

        controller.OnActionExecuting(context);
        Assert.Null(context.Result);

        _h.Config.Configuration.Security.Enabled = false;
        controller.OnActionExecuting(context);
        Assert.IsType<NotFoundResult>(context.Result);
    }
}
