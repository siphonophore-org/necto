using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Claims;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Data;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Api.CustomPages;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Configuration.CustomPages;
using Jellyfin.Plugin.Necto.Services.CustomPages;
using MediaBrowser.Controller.Net;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.AspNetCore.Mvc;
using Jellyfin.Plugin.Necto.Tests.Fakes.CustomPages;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.CustomPages;

/// <summary>
/// Tests for the store endpoints on <see cref="CustomPagesController"/>. The store's tiers are resolved
/// here from the calling credentials, so this is where an anonymous caller, a user, an administrator,
/// and an API key are told apart.
/// </summary>
public class StoreEndpointTests
{
    private static readonly Guid Alice = Guid.Parse("11111111-1111-1111-1111-111111111111");

    private enum Credential
    {
        None,
        User,
        Admin,
        ApiKey,
        Invalid
    }

    private static (CustomPagesController Controller, RecordingStoreService Stores) Create(
        Credential credential,
        CustomPage? page = null,
        User? user = null,
        bool local = true,
        PageCallLimiter? limiter = null,
        PluginConfiguration? config = null)
    {
        var stores = new RecordingStoreService();
        user ??= credential is Credential.User or Credential.Admin ? TestController.User(Alice, credential == Credential.Admin) : null;
        var authorization = credential == Credential.Invalid
            ? TestController.Authorization(null, failure: new SecurityException("bad token"))
            : TestController.Authorization(user, credential == Credential.ApiKey);

        // By default an Anyone page calls the store, so a member reaches its Signed in tier through it.
        var pages = new StubPageService();
        page ??= new CustomPage { Id = "form", Slug = "form", Visibility = PageVisibility.Anonymous, Stores = new List<string> { "downloads" } };
        pages.Pages[page.Slug] = page;

        var controller = TestController.Create(
            pages: pages,
            stores: stores,
            authorization: authorization,
            network: TestController.Network(local),
            limiter: limiter,
            config: config);
        return (controller, stores);
    }

    private static PageStore Store(
        PageVisibility read = PageVisibility.Admin,
        PageVisibility write = PageVisibility.User,
        StoreScope scope = StoreScope.All,
        bool editOwn = false)
        => new PageStore
        {
            Name = "downloads",
            ReadAccess = read,
            ReadScope = scope,
            WriteAccess = write,
            AllowEditOwn = editOwn
        };

    private static void SetBody(CustomPagesController controller, string json)
    {
        controller.Response.Body = new MemoryStream();
        controller.Request.Body = new MemoryStream(Encoding.UTF8.GetBytes(json));
    }

    private static int StatusOf(IActionResult result) => result switch
    {
        StatusCodeResult status => status.StatusCode,
        ObjectResult obj => obj.StatusCode ?? 200,
        ContentResult => 200,
        _ => -1
    };

    // MARK: Unknown stores

    [Fact]
    public async Task Read_UnknownStore_NotFound()
    {
        var (controller, _) = Create(Credential.Admin);
        Assert.Equal(404, StatusOf(await controller.StoreRead("nope", null)));
    }

    // MARK: Read authorization

    [Fact]
    public async Task Read_AnonymousCallerOnGatedStore_AsksForSignIn()
    {
        // 401 rather than 403, so the page's own sign in prompt is the natural next step.
        var (controller, stores) = Create(Credential.None);
        stores.Stores["downloads"] = Store();

        Assert.Equal(401, StatusOf(await controller.StoreRead("downloads", null)));
    }

    [Fact]
    public async Task Read_SignedInButBelowTier_IsForbidden()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();

        Assert.Equal(403, StatusOf(await controller.StoreRead("downloads", null)));
    }

    [Fact]
    public async Task Read_OwnScope_IsNarrowedToTheirOwnRecords()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store(read: PageVisibility.User, scope: StoreScope.Own);

        await controller.StoreRead("downloads", null);

        Assert.Equal(new Guid?[] { Alice }, stores.Reads);
    }

    [Fact]
    public async Task Read_OwnScope_StillShowsAnAdministratorEverything()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store(read: PageVisibility.User, scope: StoreScope.Own);

        await controller.StoreRead("downloads", null);

        Assert.Equal(new Guid?[] { null }, stores.Reads);
    }

    [Fact]
    public async Task Read_Administrator_SeesEveryRecord()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();

        await controller.StoreRead("downloads", null);

        Assert.Equal(new Guid?[] { null }, stores.Reads);
    }

    [Fact]
    public async Task Read_ApiKey_SeesEveryRecord()
    {
        // A Jellyfin API key is administrator issued and already carries administrator reach, and a
        // store exists so something outside the browser can pick work up and write results back.
        var (controller, stores) = Create(Credential.ApiKey);
        stores.Stores["downloads"] = Store();

        await controller.StoreRead("downloads", null);

        Assert.Equal(new Guid?[] { null }, stores.Reads);
    }

    [Fact]
    public async Task Read_InvalidToken_FallsBackToAnonymous()
    {
        var (controller, stores) = Create(Credential.Invalid);
        stores.Stores["downloads"] = Store();

        Assert.Equal(401, StatusOf(await controller.StoreRead("downloads", null)));
    }

    [Fact]
    public async Task Read_SetsNoStoreHeaders()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();

        await controller.StoreRead("downloads", null);

        Assert.Equal("no-store", controller.Response.Headers["Cache-Control"]);
        Assert.Equal("nosniff", controller.Response.Headers["X-Content-Type-Options"]);
    }

    // MARK: Write authorization

    [Fact]
    public async Task Write_BelowWriteTier_IsRefused()
    {
        var (controller, stores) = Create(Credential.None);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(401, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
        await Task.CompletedTask;
        Assert.Empty(stores.Creates);
    }

    [Fact]
    public async Task Write_NoId_CreatesOwnedByCaller()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();
        stores.CreateResult = (StoreWriteResult.Ok, new StoreRecord { Id = "r1" });
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(200, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
        Assert.Equal(new[] { Alice }, stores.Creates);
    }

    [Fact]
    public async Task Write_AnonymousStore_AcceptsUnauthenticatedCreate()
    {
        var (controller, stores) = Create(Credential.None);
        stores.Stores["suggestions"] = Store(read: PageVisibility.Admin, write: PageVisibility.Anonymous);
        stores.CreateResult = (StoreWriteResult.Ok, new StoreRecord { Id = "r1" });
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(200, StatusOf(await controller.StoreWrite("suggestions", CancellationToken.None)));
        Assert.Equal(new[] { Guid.Empty }, stores.Creates);
    }

    [Fact]
    public async Task Write_WithId_ByASubmitterWithoutEditOwn_IsForbidden()
    {
        // The submitter may create a record and read it back, but the status an administrator writes
        // onto it is not theirs to rewrite.
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store(read: PageVisibility.User, scope: StoreScope.Own);
        SetBody(controller, "{\"id\":\"r1\",\"data\":{\"status\":\"done\"}}");

        Assert.Equal(403, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
        Assert.Empty(stores.Updates);
    }

    [Fact]
    public async Task Write_WithId_ByASubmitterWithEditOwn_IsNarrowedToTheirOwn()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store(read: PageVisibility.User, scope: StoreScope.Own, editOwn: true);
        stores.UpdateResult = (StoreWriteResult.Ok, new StoreRecord { Id = "r1" });
        SetBody(controller, "{\"id\":\"r1\",\"data\":{\"note\":\"typo\"}}");

        await controller.StoreWrite("downloads", CancellationToken.None);

        Assert.Equal(new[] { ("r1", (Guid?)Alice) }, stores.Updates);
    }

    [Fact]
    public async Task Write_WithId_ByAnAdministrator_ReachesEveryRecord()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        stores.UpdateResult = (StoreWriteResult.Ok, new StoreRecord { Id = "r1" });
        SetBody(controller, "{\"id\":\"r1\",\"data\":{\"status\":\"done\"}}");

        await controller.StoreWrite("downloads", CancellationToken.None);

        Assert.Equal(new[] { ("r1", (Guid?)null) }, stores.Updates);
    }

    [Fact]
    public async Task Write_IsCaseInsensitiveAboutTheEnvelope()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        stores.UpdateResult = (StoreWriteResult.Ok, new StoreRecord { Id = "r1" });
        SetBody(controller, "{\"Id\":\"r1\",\"Data\":{\"status\":\"done\"}}");

        await controller.StoreWrite("downloads", CancellationToken.None);

        Assert.Equal(new[] { ("r1", (Guid?)null) }, stores.Updates);
    }

    [Fact]
    public async Task Write_MalformedBody_IsBadRequest()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{ not json");

        Assert.Equal(400, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
    }

    [Fact]
    public async Task Write_OversizedBody_IsRefusedBeforeParsing()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{\"data\":\"" + new string('x', StoreService.MaxRecordBytes + 8192) + "\"}");

        Assert.Equal(413, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
        Assert.Empty(stores.Creates);
    }

    [Fact]
    public async Task Write_FullStore_IsConflict()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();
        stores.CreateResult = (StoreWriteResult.Full, (StoreRecord?)null);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(409, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
    }

    [Fact]
    public async Task Write_StoreOverItsSizeBudget_IsInsufficientStorage()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();
        stores.CreateResult = (StoreWriteResult.OverBudget, (StoreRecord?)null);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(507, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
    }

    [Fact]
    public async Task Write_DeclaredOversizedBody_IsRefusedUnread()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{}");
        controller.Request.ContentLength = StoreService.MaxRecordBytes + 8192;

        Assert.Equal(413, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
    }

    // MARK: Delete

    [Fact]
    public async Task Delete_WithoutModifyAccess_IsForbidden()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{\"id\":\"r1\"}");

        Assert.Equal(403, StatusOf(await controller.StoreDelete("downloads", CancellationToken.None)));
        Assert.Empty(stores.Deletes);
    }

    [Fact]
    public async Task Delete_WithoutAnId_IsBadRequest()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        SetBody(controller, "{}");

        Assert.Equal(400, StatusOf(await controller.StoreDelete("downloads", CancellationToken.None)));
    }

    [Fact]
    public async Task Delete_ByOwner_IsNarrowedToTheirOwn()
    {
        var (controller, stores) = Create(Credential.User);
        stores.Stores["downloads"] = Store(read: PageVisibility.User, scope: StoreScope.Own, editOwn: true);
        stores.DeleteResult = true;
        SetBody(controller, "{\"id\":\"r1\"}");

        Assert.Equal(204, StatusOf(await controller.StoreDelete("downloads", CancellationToken.None)));
        Assert.Equal(new[] { ("r1", (Guid?)Alice) }, stores.Deletes);
    }

    [Fact]
    public async Task Delete_MissingRecord_IsNotFound()
    {
        var (controller, stores) = Create(Credential.Admin);
        stores.Stores["downloads"] = Store();
        stores.DeleteResult = false;
        SetBody(controller, "{\"id\":\"r1\"}");

        Assert.Equal(404, StatusOf(await controller.StoreDelete("downloads", CancellationToken.None)));
    }

    // MARK: Clear

    [Fact]
    public void Clear_NamesTheAdministratorForTheActivityLog()
    {
        var stores = new RecordingStoreService();
        var controller = TestController.CreateAdmin(stores);
        var store = Store();
        stores.Stores["downloads"] = store;
        controller.ControllerContext.HttpContext.User = new ClaimsPrincipal(
            new ClaimsIdentity(new[] { new Claim(ClaimTypes.Name, "Johnny") }, "Test"));

        controller.StoreClear("downloads");

        Assert.Equal(new[] { (store, (string?)"Johnny") }, stores.Clears);
    }

    // MARK: Who counts as signed in

    /// <summary>
    /// A disabled user's token counts as no credential on a store, as it does everywhere else in Jellyfin.
    /// True: disabling an account takes away its stores at once.
    /// False: a disabled member keeps reading and writing Signed in stores with an old token.
    /// </summary>
    [Fact]
    public async Task Read_DisabledUser_CountsAsNotSignedIn()
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.IsDisabled, true);
        var (controller, stores) = Create(Credential.User, user: user);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(401, StatusOf(await controller.StoreRead("downloads", null)));
        Assert.Empty(stores.Reads);
    }

    /// <summary>
    /// A user without remote access who calls from outside the local network counts as not signed in.
    /// True: Allow remote connections holds for stores as for the rest of Jellyfin.
    /// False: a member kept to the local network reaches Signed in stores from anywhere.
    /// </summary>
    [Fact]
    public async Task Read_RemoteUserWithoutRemoteAccess_CountsAsNotSignedIn()
    {
        var user = TestController.User(Alice);
        user.SetPermission(PermissionKind.EnableRemoteAccess, false);
        var (controller, stores) = Create(Credential.User, user: user, local: false);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(401, StatusOf(await controller.StoreRead("downloads", null)));
    }

    /// <summary>
    /// A user outside their access schedule counts as not signed in.
    /// True: the parental schedule holds for stores as for the rest of Jellyfin.
    /// False: a child reaches Signed in stores at hours their schedule forbids.
    /// </summary>
    [Fact]
    public async Task Read_UserOutsideTheirSchedule_CountsAsNotSignedIn()
    {
        var user = TestController.User(Alice);
        user.AccessSchedules.Add(new AccessSchedule(DynamicDayOfWeek.Everyday, 25, 25, Alice));
        var (controller, stores) = Create(Credential.User, user: user);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(401, StatusOf(await controller.StoreRead("downloads", null)));
    }

    // MARK: Pages gate Signed in stores

    /// <summary>
    /// A member reaches a Signed in store only through a page that calls it and that they may open.
    /// True: the groups that gate the pages gate their stores too.
    /// False: any signed in user reads every Signed in store, whatever their groups give.
    /// </summary>
    [Fact]
    public async Task Read_MemberWithNoPageThatCallsTheStore_IsForbidden()
    {
        var page = new CustomPage { Id = "other", Slug = "other", Visibility = PageVisibility.Anonymous, Stores = new List<string> { "elsewhere" } };
        var (controller, stores) = Create(Credential.User, page: page);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(403, StatusOf(await controller.StoreRead("downloads", null)));
        Assert.Empty(stores.Reads);
    }

    /// <summary>
    /// A Signed in page that calls the store lets in only the members whose groups give the page.
    /// True: a member outside the page's groups cannot reach the page's records through the store.
    /// False: page groups are bypassed by calling the store address directly.
    /// </summary>
    [Theory]
    [InlineData(true, 200)]
    [InlineData(false, 403)]
    public async Task Read_MemberThroughASignedInPage_FollowsThePageGroups(bool inGroup, int expected)
    {
        var page = new CustomPage { Id = "p1", Slug = "p", Visibility = PageVisibility.User, Stores = new List<string> { "downloads" } };
        var config = TestGroups.Config(TestGroups.Make("Family", g => g.CustomPages.PageIds.Add("p1"), inGroup ? Alice : Guid.NewGuid()));
        var (controller, stores) = Create(Credential.User, page: page, config: config);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(expected, StatusOf(await controller.StoreRead("downloads", null)));
    }

    /// <summary>
    /// A member with no page that calls the store still reaches it at the Anyone tier, with their own identity.
    /// True: an Anyone store stays open to everyone.
    /// False: signing in would lock a member out of a store open to visitors.
    /// </summary>
    [Fact]
    public async Task Write_MemberWithNoPageOnAnAnyoneStore_IsAcceptedAsThemselves()
    {
        var page = new CustomPage { Id = "other", Slug = "other", Visibility = PageVisibility.Anonymous, Stores = new List<string>() };
        var (controller, stores) = Create(Credential.User, page: page);
        stores.Stores["downloads"] = Store(write: PageVisibility.Anonymous);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(200, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
        Assert.Equal(new[] { Alice }, stores.Creates);
    }

    /// <summary>
    /// Administrators reach a store whether or not a page calls it.
    /// True: an administrator's tools keep working on any store.
    /// False: an administrator would need a page for every store they manage.
    /// </summary>
    [Fact]
    public async Task Read_AdministratorWithNoPageThatCallsTheStore_IsAllowed()
    {
        var page = new CustomPage { Id = "other", Slug = "other", Visibility = PageVisibility.Anonymous, Stores = new List<string>() };
        var (controller, stores) = Create(Credential.Admin, page: page);
        stores.Stores["downloads"] = Store(read: PageVisibility.User);

        Assert.Equal(200, StatusOf(await controller.StoreRead("downloads", null)));
    }

    // MARK: Limits for callers who are not signed in

    /// <summary>
    /// An address that is not signed in is refused with 429, a reason, and Retry-After once it passes its write budget.
    /// True: one visitor cannot flood an Anyone store.
    /// False: a script fills the store and the disk with no limit but the record cap.
    /// </summary>
    [Fact]
    public async Task Write_AnonymousPastTheWriteBudget_IsTooManyRequests()
    {
        var limiter = new PageCallLimiter();
        for (var i = 0; i < PageCallLimiter.MaxStoreWrites; i++)
        {
            Assert.True(limiter.TryAcquire(PageCallKind.StoreWrite, "0.0.0.0"));
        }

        var (controller, stores) = Create(Credential.None, limiter: limiter);
        controller.HttpContext.Connection.RemoteIpAddress = System.Net.IPAddress.Any;
        stores.Stores["downloads"] = Store(write: PageVisibility.Anonymous);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        var result = await controller.StoreWrite("downloads", CancellationToken.None);

        Assert.Equal(429, StatusOf(result));
        Assert.Equal("Too many store writes came from this address. Try again later.", Assert.IsType<ApiError>(((ObjectResult)result).Value).Error);
        Assert.True(controller.Response.Headers.ContainsKey("Retry-After"));
        Assert.Empty(stores.Creates);
    }

    /// <summary>
    /// A delete counts against the same write budget as a write.
    /// True: an address cannot churn a store by deleting instead of writing.
    /// False: deletes are an unlimited way to load the store's file.
    /// </summary>
    [Fact]
    public async Task Delete_AnonymousPastTheWriteBudget_IsTooManyRequests()
    {
        var limiter = new PageCallLimiter();
        for (var i = 0; i < PageCallLimiter.MaxStoreWrites; i++)
        {
            limiter.TryAcquire(PageCallKind.StoreWrite, "0.0.0.0");
        }

        var (controller, stores) = Create(Credential.None, limiter: limiter);
        controller.HttpContext.Connection.RemoteIpAddress = System.Net.IPAddress.Any;
        stores.Stores["downloads"] = Store(read: PageVisibility.Anonymous, write: PageVisibility.Anonymous);
        SetBody(controller, "{\"id\":\"r1\"}");

        Assert.Equal(429, StatusOf(await controller.StoreDelete("downloads", CancellationToken.None)));
        Assert.Empty(stores.Deletes);
    }

    /// <summary>
    /// An address that is not signed in adds at most its share of records to one store per window.
    /// True: one visitor cannot take a store's whole record limit.
    /// False: a single address fills the store and locks every other visitor out.
    /// </summary>
    [Fact]
    public async Task Write_AnonymousPastTheRecordShare_IsTooManyRequests()
    {
        var limiter = new PageCallLimiter();
        for (var i = 0; i < PageCallLimiter.MaxStoreRecords; i++)
        {
            limiter.TryAcquire(PageCallKind.StoreRecord, "0.0.0.0", "downloads");
        }

        var (controller, stores) = Create(Credential.None, limiter: limiter);
        controller.HttpContext.Connection.RemoteIpAddress = System.Net.IPAddress.Any;
        stores.Stores["downloads"] = Store(write: PageVisibility.Anonymous);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        var result = await controller.StoreWrite("downloads", CancellationToken.None);

        Assert.Equal(429, StatusOf(result));
        Assert.Equal("This address added too many records to the store. Try again later.", Assert.IsType<ApiError>(((ObjectResult)result).Value).Error);
        Assert.Empty(stores.Creates);
    }

    /// <summary>
    /// A signed in caller is not held to the address budget.
    /// True: members behind one address, such as a household, are not throttled together.
    /// False: a busy household locks itself out of its own stores.
    /// </summary>
    [Fact]
    public async Task Write_SignedInCaller_IsNotHeldToTheAddressBudget()
    {
        var limiter = new PageCallLimiter();
        for (var i = 0; i < PageCallLimiter.MaxStoreWrites; i++)
        {
            limiter.TryAcquire(PageCallKind.StoreWrite, "0.0.0.0");
        }

        var (controller, stores) = Create(Credential.User, limiter: limiter);
        controller.HttpContext.Connection.RemoteIpAddress = System.Net.IPAddress.Any;
        stores.Stores["downloads"] = Store(write: PageVisibility.Anonymous);
        SetBody(controller, "{\"data\":{\"url\":\"x\"}}");

        Assert.Equal(200, StatusOf(await controller.StoreWrite("downloads", CancellationToken.None)));
    }
}
