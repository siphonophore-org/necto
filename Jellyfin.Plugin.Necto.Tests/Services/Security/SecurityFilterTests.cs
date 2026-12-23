using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Configuration.Security;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Events;
using MediaBrowser.Controller.Net;
using MediaBrowser.Model.QuickConnect;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers what the filter does to Jellyfin's own sign in routes.
/// </summary>
public sealed class SecurityFilterTests : IDisposable
{
    private const string ByName = "Users/AuthenticateByName";

    private readonly SecurityHarness _h = new();
    private readonly QuickConnectCodes _codes;
    private readonly SecurityFilter _filter;
    private int _reached;

    public SecurityFilterTests()
    {
        _codes = new QuickConnectCodes(_h.Time);
        _h.Users.Stub.Answer("AuthenticateUser", args => Task.FromResult((string)args[1]! == "right" ? _h.Users.Users.Values.FirstOrDefault(u => u.Username == (string)args[0]!) : null));
        var authorization = InterfaceStub.Of<IAuthorizationContext>(("GetAuthorizationInfo", _ => Task.FromResult(new AuthorizationInfo { DeviceId = "phone", Device = "Pixel", Client = "Jellyfin Android", Version = "1" })));
        var events = InterfaceStub.Of<IEventManager>(("PublishAsync", _ => Task.CompletedTask));
        _filter = new SecurityFilter(_h.Approvals, _codes, _h.Users.Manager, authorization, events, NullLogger<SecurityFilter>.Instance);
    }

    public void Dispose() => _h.Dispose();

    private int PasswordChecks => _h.Users.Stub.Calls.Count(c => c.Name == "AuthenticateUser");

    private async Task<IActionResult?> CallAsync(string route, Dictionary<string, object?> arguments, IActionResult? answer = null, ClaimsPrincipal? caller = null)
    {
        var action = new ActionContext(new DefaultHttpContext { User = caller ?? new ClaimsPrincipal() }, new RouteData(), new ActionDescriptor { AttributeRouteInfo = new AttributeRouteInfo { Template = route } });
        var context = new ActionExecutingContext(action, new List<IFilterMetadata>(), arguments, new object());
        await _filter.OnActionExecutionAsync(context, () =>
        {
            _reached++;
            return Task.FromResult(new ActionExecutedContext(action, new List<IFilterMetadata>(), new object()) { Result = answer });
        });
        return context.Result;
    }

    private Task<IActionResult?> SignInAsync(User user, string password)
        => CallAsync(ByName, new() { ["request"] = new AuthenticateUserByName { Username = user.Username, Pw = password } });

    /// <summary>
    /// A wrong password fails before anyone is asked.
    /// True: a stranger guessing passwords never makes a phone ring.
    /// False: anyone who knows a name could flood its owner.
    /// </summary>
    [Fact]
    public async Task WrongPassword_AsksNoOne()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User);

        await Assert.ThrowsAsync<AuthenticationException>(() => SignInAsync(user, "wrong"));

        Assert.Equal(0, _reached);
        Assert.Empty(_h.Waiting.List());
        Assert.Empty(_h.Notifier.Keys);
    }

    /// <summary>
    /// A right password on a new device is refused until it is approved, and then reaches Jellyfin.
    /// True: the password alone is not enough.
    /// False: a new device would get in, or an approved one would not.
    /// </summary>
    [Fact]
    public async Task RightPassword_WaitsForApproval()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.User);

        await Assert.ThrowsAsync<AuthenticationException>(() => SignInAsync(user, "right"));
        Assert.Equal(0, _reached);

        Assert.True(await _h.Approvals.DecideAsync(Assert.Single(_h.Waiting.List()).Id, DeviceVerdict.Approved, user));
        await SignInAsync(user, "right");
        Assert.Equal(1, _reached);
    }

    /// <summary>
    /// Administrators, groups that ask no one, and a server with Security off go straight to Jellyfin.
    /// True: nothing about their sign in changes, not even a second password check.
    /// False: an administrator could be held.
    /// </summary>
    /// <param name="admin">Whether the user is an administrator.</param>
    /// <param name="mode">Who approves.</param>
    /// <param name="on">Whether Security is on.</param>
    [Theory]
    [InlineData(true, ApprovalMode.Admin, true)]
    [InlineData(false, ApprovalMode.None, true)]
    [InlineData(false, ApprovalMode.Admin, false)]
    public async Task NotCovered_GoesStraightThrough(bool admin, ApprovalMode mode, bool on)
    {
        var user = _h.Users.Add("viewer", admin);
        _h.Approve(mode, mode);
        _h.Config.Configuration.Security.Enabled = on;

        await SignInAsync(user, "right");

        Assert.Equal(1, _reached);
        Assert.Equal(0, PasswordChecks);
        Assert.Equal(0, _h.Writes);
    }

    /// <summary>
    /// Any other route passes untouched.
    /// True: only sign ins are held.
    /// False: every call to the server would pay for the filter.
    /// </summary>
    [Fact]
    public async Task OtherRoutes_AreLeftAlone()
    {
        _h.Approve(ApprovalMode.Admin);

        Assert.Null(await CallAsync("Items/{itemId}", new()));

        Assert.Equal(1, _reached);
    }

    /// <summary>
    /// Making a code remembers the device it is for.
    /// True: the page can show which device a code lets in.
    /// False: every code would be unknown.
    /// </summary>
    [Fact]
    public async Task CodeMade_RemembersItsDevice()
    {
        await CallAsync("QuickConnect/Initiate", new(), new OkObjectResult(new QuickConnectResult("secret", "123456", _h.Time.Now.UtcDateTime, "tv", "Living room", "Android TV", "1")));

        Assert.Equal("Living room", _codes.Find("123456")!.Value.Device.Name);
    }

    // Jellyfin's own body type is in its API assembly, and the filter reads it by this name.
    private sealed class AuthenticateUserByName
    {
        public string? Username { get; set; }

        public string? Pw { get; set; }
    }

    /// <summary>
    /// An API key that enters a code for a user counts as an administrator, and approves the device.
    /// True: a tool that signs devices in with a key works on.
    /// False: every such call would fail while Security is on.
    /// </summary>
    [Fact]
    public async Task CodeEntered_WithAnApiKey_ApprovesTheDevice()
    {
        var user = _h.Users.Add("viewer");
        _h.Approve(ApprovalMode.Admin, ApprovalMode.Admin);
        _h.Users.Stub.Answer("GetUserById", args => (Guid)args[0]! == Guid.Empty ? throw new ArgumentException("Guid can't be empty") : _h.Users.Users.GetValueOrDefault((Guid)args[0]!));
        _codes.Remember("123456", SecurityHarness.Phone("tv"));
        var key = new ClaimsPrincipal(new ClaimsIdentity(new[] { new Claim(ClaimTypes.Role, "Administrator"), new Claim("Jellyfin-UserId", Guid.Empty.ToString()) }, "key"));

        Assert.Null(await CallAsync("QuickConnect/Authorize", new() { ["code"] = "123456", ["userId"] = user.Id }, caller: key));

        Assert.Equal(1, _reached);
        Assert.Equal(new[] { "tv" }, _h.DevicesOf(user));
    }
}
