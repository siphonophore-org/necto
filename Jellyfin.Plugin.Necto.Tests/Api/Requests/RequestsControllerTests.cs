using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Api.Requests;
using Jellyfin.Plugin.Necto.Configuration.Requests;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using MediaBrowser.Controller;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Siphonophore.Stolon;
using Xunit;
using SearchResult = Jellyfin.Plugin.Necto.Services.Requests.Models.SearchResult;

namespace Jellyfin.Plugin.Necto.Tests.Api.Requests;

/// <summary>
/// The Requests controller acts for the right user, shows each viewer only what they may see, keeps managers' routes to
/// managers, and serves the request page with its script, styles, manifest, and service worker. It reads the loaded
/// plugin's settings, so it runs on its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class RequestsControllerTests : IDisposable
{
    private RequestHarness? _harness;

    private RequestHarness H => _harness ??= new RequestHarness();

    public void Dispose() => _harness?.Dispose();

    // ------------------------------------------------------------------ who the API acts as

    /// <summary>
    /// Someone else's request is reached only by a viewer whose groups let them see others' requests.
    /// True: a request stays private to its requester unless a group shares it.
    /// False: anyone could read anyone's request by its id.
    /// </summary>
    [Fact]
    public async Task One_SomeoneElsesRequest_NeedsAGroupThatSeesOthers()
    {
        var owner = H.AddUser("owner");
        var plain = H.AddUser("plain");
        var sees = H.AddUser("sees", permissions: p => p.Requests.MaySeeOthers = true);
        var request = await Submit(owner, 603);

        Assert.IsType<NotFoundResult>(H.Api(plain).One(request.Id).Result);
        Assert.IsType<OkObjectResult>(H.Api(sees).One(request.Id).Result);
        Assert.IsType<OkObjectResult>(H.Api(owner).One(request.Id).Result);
    }

    /// <summary>
    /// A user who is not a manager naming another user still acts as themselves.
    /// True: userId in the address never lets a requester act for someone else.
    /// False: anyone could remove another's request by naming them.
    /// </summary>
    [Fact]
    public async Task Remove_NamingAnotherUser_StillActsAsThemselves()
    {
        var owner = H.AddUser("owner");
        var other = H.AddUser("other");
        var request = await Submit(owner, 603);

        Assert.IsType<NotFoundResult>(H.Api(other, "?userId=" + owner.Id.ToString("N")).Remove(request.Id));
        Assert.NotNull(H.Db.Get(request.Id));
    }

    /// <summary>
    /// An administrator or an API key acts for the user named, and an administrator naming no one acts as themselves.
    /// True: an integration lists a user's requests by naming them.
    /// False: an API key could not reach a user's requests, or an administrator would see another's as their own.
    /// </summary>
    [Fact]
    public async Task Mine_AdministratorOrApiKey_ActsForTheUserNamed()
    {
        var owner = H.AddUser("owner");
        var admin = H.AddUser("admin", admin: true);
        var request = await Submit(owner, 603);

        var mine = Page(H.Api(admin, "?userId=" + owner.Id.ToString("N")).Mine(new PagedQuery(), null, null, null, null));
        var keyed = Page(H.Api(null, "?userId=" + owner.Id.ToString("N")).Mine(new PagedQuery(), null, null, null, null));

        Assert.Equal(request.Id, Assert.Single(mine.Items).RequestId);
        Assert.Empty(Page(H.Api(admin).Mine(new PagedQuery(), null, null, null, null)).Items);
        Assert.Equal(request.Id, Assert.Single(keyed.Items).RequestId);
    }

    /// <summary>
    /// Everyone's requests need a group that sees others' requests.
    /// True: the All list is refused to plain requesters.
    /// False: any requester could list every request on the server.
    /// </summary>
    [Fact]
    public void All_WithoutSeeingOthers_IsForbidden()
    {
        var plain = H.AddUser("plain");
        var sees = H.AddUser("sees", permissions: p => p.Requests.MaySeeOthers = true);

        Assert.IsType<ForbidResult>(H.Api(plain).All(new PagedQuery(), null, null, null, null, null).Result);
        Assert.IsType<OkObjectResult>(H.Api(sees).All(new PagedQuery(), null, null, null, null, null).Result);
    }

    // ------------------------------------------------------------------ manager routes

    /// <summary>
    /// Every route that decides or manages requests is marked for request managers, and every issue decision for issue managers.
    /// True: the filter checks each of them before it runs.
    /// False: a requester could approve, decline, or decide an issue by calling the route.
    /// </summary>
    [Theory]
    [InlineData(nameof(RequestsController.Approve), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.Decline), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.MarkAvailable), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.Bulk), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.Refresh), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.Requesters), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.Profiles), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.GetArrLink), typeof(ManagesRequestsAttribute))]
    [InlineData(nameof(RequestsController.ListIssues), typeof(ManagesIssuesAttribute))]
    [InlineData(nameof(RequestsController.GetIssue), typeof(ManagesIssuesAttribute))]
    [InlineData(nameof(RequestsController.DecideIssue), typeof(ManagesIssuesAttribute))]
    [InlineData(nameof(RequestsController.IssueArrLink), typeof(ManagesIssuesAttribute))]
    public void ManagerRoutes_AreMarked(string action, Type attribute)
    {
        var method = typeof(RequestsController).GetMethod(action)!;

        Assert.NotNull(method.GetCustomAttribute(attribute));
    }

    /// <summary>
    /// A marked route takes administrators and members of a group that may manage, and forbids anyone else.
    /// True: a moderator group decides requests, and a plain requester is refused before the route runs.
    /// False: managing would need a server administrator, or anyone could manage.
    /// </summary>
    [Fact]
    public void OnActionExecuting_ManagerRoute_ChecksTheCallersGroups()
    {
        var plain = H.AddUser("plain");
        var requests = H.AddUser("requests", permissions: p => p.Requests.MayManage = true);
        var issues = H.AddUser("issues", permissions: p => p.Issues.MayManage = true);
        var admin = H.AddUser("admin", admin: true);

        Assert.IsType<ForbidResult>(Filter(plain, new ManagesRequestsAttribute()));
        Assert.Null(Filter(requests, new ManagesRequestsAttribute()));
        Assert.IsType<ForbidResult>(Filter(requests, new ManagesIssuesAttribute()));
        Assert.Null(Filter(issues, new ManagesIssuesAttribute()));
        Assert.IsType<ForbidResult>(Filter(issues, new ManagesRequestsAttribute()));
        Assert.Null(Filter(admin, new ManagesRequestsAttribute()));
        Assert.Null(Filter(admin, new ManagesIssuesAttribute()));
        Assert.Null(Filter(plain));
    }

    // ------------------------------------------------------------------ what a viewer sees

    /// <summary>
    /// A viewer sees a copy without Radarr's and Sonarr's details, servers' names, others' notes, or hidden requesters.
    /// True: requesters never learn the servers' setup or another person's private note.
    /// False: a request would leak a server's name, an error, or who asked for it.
    /// </summary>
    [Fact]
    public void ForViewer_Requester_SeesNothingOfTheServers()
    {
        var request = new MediaRequest
        {
            Status = RequestStatus.Failed, ArrId = 7, Note = "Radarr refused the API key.", ProgressText = "Sent to Radarr", SendFailures = 2,
            RetryAfterUtc = DateTime.UtcNow.AddHours(1), ExpectedEpisodes = new() { [1] = 10 }
        };
        var theirs = new MediaRequest
        {
            UserId = Guid.NewGuid(), UserName = "Jane", RequesterNote = "for the kids", ServerId = "s1", ProfileId = "uhd",
            Status = RequestStatus.Declined, Note = "Jane, you have this on disc", DecidedBy = "Jane"
        };

        var seen = RequestsController.ForViewer(request, new UserAccess());
        var hidden = RequestsController.ForViewer(theirs, new UserAccess { UserId = Guid.NewGuid() });
        var declinedOwn = RequestsController.ForViewer(new MediaRequest { UserId = theirs.UserId, UserName = "Jane", Status = RequestStatus.Declined, DecidedBy = "Jane" }, new UserAccess { UserId = Guid.NewGuid() });
        var approvedOwn = RequestsController.ForViewer(new MediaRequest { UserId = theirs.UserId, UserName = "Jane", Status = RequestStatus.Approved, DecidedBy = "Jane" }, new UserAccess { UserId = Guid.NewGuid() });
        var named = RequestsController.ForViewer(theirs, new UserAccess { UserId = Guid.NewGuid(), SeeRequesters = true });
        var own = RequestsController.ForViewer(theirs, new UserAccess { UserId = theirs.UserId });
        var admin = new UserAccess { IsAdministrator = true };

        Assert.Null(seen.ArrId);
        Assert.Null(seen.Note);
        Assert.Equal(0, seen.SendFailures);
        Assert.Null(seen.RetryAfterUtc);
        Assert.Null(seen.ExpectedEpisodes);
        Assert.Equal(7, request.ArrId);
        Assert.Equal(2, request.SendFailures);
        Assert.NotNull(request.RetryAfterUtc);
        Assert.NotNull(request.ExpectedEpisodes);
        Assert.Equal("Radarr refused the API key.", request.Note);
        Assert.Equal("Sent", seen.ProgressText);
        Assert.Equal(string.Empty, hidden.UserName);
        Assert.Equal(Guid.Empty, hidden.UserId);
        Assert.Null(hidden.RequesterNote);
        Assert.Null(hidden.Note);
        Assert.Null(hidden.ServerId);
        Assert.Null(hidden.ProfileId);
        Assert.Null(hidden.DecidedBy);
        Assert.Null(declinedOwn.DecidedBy);
        Assert.Equal(string.Empty, declinedOwn.UserName);
        Assert.Equal("Approved automatically", approvedOwn.DecidedBy);
        Assert.Equal("Jane", named.UserName);
        Assert.Equal("Jane", named.DecidedBy);
        Assert.Null(named.Note);
        Assert.Equal("for the kids", own.RequesterNote);
        Assert.Equal("Jane, you have this on disc", own.Note);
        Assert.Equal("uhd", own.ProfileId);
        Assert.Null(own.ServerId);
        Assert.Equal("Sent", RequestsController.ForViewer(request, admin).ProgressText);
        Assert.Equal("Sent to Radarr", request.ProgressText);
        request.ProgressText = "DownloadingPercent:40";
        Assert.Same(request, RequestsController.ForViewer(request, admin));
    }

    /// <summary>
    /// Progress text stored in words loses servers' own names, even ones renamed or removed since, and becomes the code
    /// for the same state, while a code and other text are untouched.
    /// True: a requester reads Sent for download in their own language, never the name of a 4K Radarr.
    /// False: a server's name would reach requesters, or plain progress would be rewritten.
    /// </summary>
    [Theory]
    [InlineData("Download failed, Sonarr will try another release", "Retrying")]
    [InlineData("Sent to 4K Radarr", "Sent")]
    [InlineData("Not in Movies HD yet", "NotSent")]
    [InlineData("No longer in Old Box", "Gone")]
    [InlineData("Download failed, Anime Sonarr will try another release (3 episodes)", "Retrying|EpisodeCount:3")]
    [InlineData("Download failed, Sonarr will try another release (1 episode)", "Retrying|EpisodeCount:1")]
    [InlineData("Downloading 40%", "Downloading 40%")]
    [InlineData("DownloadingPercent:40|EpisodeCount:3", "DownloadingPercent:40|EpisodeCount:3")]
    public void Neutral_ProgressText_LeavesOutServersNames(string text, string expected)
        => Assert.Equal(expected, RequestsController.Neutral(text));

    /// <summary>
    /// A request does not point at a library item the viewer cannot see, nor its artwork, but keeps outside artwork.
    /// True: a title in a library hidden from the viewer is never revealed through a request.
    /// False: a request would link or show the poster of an item the viewer may not see.
    /// </summary>
    [Fact]
    public void HideUnseen_ItemTheViewerCannotSee_IsLeftOut()
    {
        const string Hidden = "0123456789abcdef0123456789abcdef";
        const string Seen = "fedcba9876543210fedcba9876543210";
        bool CanSee(Guid id) => id != Guid.Parse(Hidden);

        var shown = RequestsController.HideUnseen(new MediaRequest
        {
            Title = "Dune",
            LibraryItemId = Guid.Parse(Hidden),
            PosterUrl = "../Items/" + Hidden + "/Images/Primary?fillHeight=480&quality=90",
            BackdropUrl = "../Items/" + Hidden + "/Images/Backdrop?fillWidth=1280&quality=80"
        }, CanSee);
        var visible = RequestsController.HideUnseen(new MediaRequest
        {
            LibraryItemId = Guid.Parse(Seen),
            PosterUrl = "../Items/" + Seen + "/Images/Primary?fillHeight=480&quality=90",
            BackdropUrl = "https://image.tmdb.org/t/p/w1280/b.jpg"
        }, CanSee);

        Assert.Null(shown.LibraryItemId);
        Assert.Null(shown.PosterUrl);
        Assert.Null(shown.BackdropUrl);
        Assert.Equal("Dune", shown.Title);
        Assert.Equal(Guid.Parse(Seen), visible.LibraryItemId);
        Assert.NotNull(visible.PosterUrl);
        Assert.Equal("https://image.tmdb.org/t/p/w1280/b.jpg", visible.BackdropUrl);
    }

    /// <summary>
    /// Details say blocked by the same rules a submit uses, the reason only to managers, and unblockable only when listed.
    /// True: the details page and a submit agree, and a manager sees why and can unblock a listed title.
    /// False: the page would offer a request that is refused, or tell requesters the blocklist.
    /// </summary>
    [Fact]
    public void WithBlocklist_Details_UseTheSubmitRules()
    {
        var config = new RequestSettings
        {
            BlockedGenres = { "Horror" },
            BlockedTitles = { new BlockedTitle { Type = RequestType.Movie, Title = "Cats", Tmdb = "536869" } }
        };
        var lookup = new DetailsLookup { Type = RequestType.Movie, Title = "It", ProviderIds = new Dictionary<string, string> { ["Tmdb"] = "346364" } };
        var listed = new DetailsLookup { Type = RequestType.Movie, Title = "Cats", ProviderIds = new Dictionary<string, string> { ["Tmdb"] = "536869" } };
        var details = new TitleDetails { Genres = { "Horror" } };

        var forViewer = RequestsController.WithBlocklist(details, lookup, config, false);
        var forAdmin = RequestsController.WithBlocklist(details, lookup, config, true);
        var free = RequestsController.WithBlocklist(new TitleDetails { Genres = { "Drama" } }, lookup, config, true);

        Assert.True(forViewer.Blocked);
        Assert.Null(forViewer.TitleBlocked);
        Assert.Null(forViewer.BlockedReason);
        Assert.True(forAdmin.Blocked);
        Assert.False(forAdmin.TitleBlocked);
        Assert.Equal("The Horror genre is blocked", forAdmin.BlockedReason);
        Assert.True(RequestsController.WithBlocklist(new TitleDetails(), listed, config, true).TitleBlocked);
        Assert.False(free.Blocked);
        Assert.Null(details.Blocked);
    }

    // ------------------------------------------------------------------ settings

    /// <summary>
    /// Redacting keeps every setting but the keys, which become the kept sentinel, and leaves the original as it was.
    /// True: Settings shows every setting and never a key.
    /// False: a key would reach the page, or a setting would be lost from what it shows.
    /// </summary>
    [Fact]
    public void Redact_Settings_KeepsEverySettingButTheKeys()
    {
        var config = new RequestSettings();
        var n = 0;
        foreach (var property in typeof(RequestSettings).GetProperties(BindingFlags.Public | BindingFlags.Instance).Where(p => p.CanWrite))
        {
            n++;
            if (property.PropertyType == typeof(string))
            {
                property.SetValue(config, "value" + n);
            }
            else if (property.PropertyType == typeof(int))
            {
                property.SetValue(config, 1000 + n);
            }
            else if (property.PropertyType == typeof(bool))
            {
                property.SetValue(config, !(bool)property.GetValue(config)!);
            }
        }

        config.ArrServers.Add(new ArrServer { Id = "r1", Url = "http://radarr", ApiKey = "enc:v1:key", Profiles = { new ArrProfileOption { Id = "hd", QualityProfileId = 1, RootFolder = "/movies" } } });
        config.BlockedTitles.Add(new BlockedTitle { Title = "Cats", Tmdb = "536869" });
        config.AutoApproveRatings.Add("G");
        config.TmdbApiKey = "enc:v1:tmdb";

        var redacted = RequestsController.Redact(config);

        Assert.Equal(SecretProtector.KeptSentinel, Assert.Single(redacted.ArrServers).ApiKey);
        Assert.Equal(SecretProtector.KeptSentinel, redacted.TmdbApiKey);
        Assert.Equal("enc:v1:key", config.ArrServers[0].ApiKey);
        Assert.Equal("enc:v1:tmdb", config.TmdbApiKey);
        redacted.ArrServers[0].ApiKey = config.ArrServers[0].ApiKey;
        redacted.TmdbApiKey = config.TmdbApiKey;
        Assert.Equal(System.Text.Json.JsonSerializer.Serialize(config), System.Text.Json.JsonSerializer.Serialize(redacted));
    }

    /// <summary>
    /// A stored key is tested only at the address it was saved for.
    /// True: a key never follows a server to a new address.
    /// False: someone could point a server at their own address and receive the stored key.
    /// </summary>
    [Fact]
    public void KeyToTest_StoredKey_GoesOnlyToItsAddress()
    {
        var stored = new RequestSettings
        {
            ArrServers = { new ArrServer { Id = "r1", Type = RequestType.Movie, Name = "Radarr", Url = "http://radarr:7878/", ApiKey = "enc:v1:key", Profiles = { new ArrProfileOption { Id = "hd", QualityProfileId = 1, RootFolder = "/movies" } } } }
        };

        var same = RequestsController.KeyToTest(new ArrTestRequest { ServerId = "r1", Url = "http://RADARR:7878", ApiKey = SecretProtector.KeptSentinel }, RequestType.Movie, stored);
        var moved = RequestsController.KeyToTest(new ArrTestRequest { ServerId = "r1", Url = "http://evil.example.com", ApiKey = SecretProtector.KeptSentinel }, RequestType.Movie, stored);

        Assert.Equal(("enc:v1:key", true, (string?)null), same);
        Assert.False(moved.Stored);
        Assert.NotNull(moved.Error);
        Assert.NotNull(RequestsController.KeyToTest(new ArrTestRequest { ServerId = "r1", Url = "http://radarr:7878", ApiKey = SecretProtector.KeptSentinel }, RequestType.Series, stored).Error);
        Assert.Equal(("typed", false, (string?)null), RequestsController.KeyToTest(new ArrTestRequest { ServerId = "r1", Url = "http://elsewhere", ApiKey = "typed" }, RequestType.Movie, stored));
    }

    /// <summary>
    /// An API key that names no user is told to name one with userId, from the plugin's strings.
    /// True: the refusal reads in the caller's language.
    /// False: the refusal would be English for every caller.
    /// </summary>
    [Fact]
    public async Task ApiKeyWithoutUser_IsToldToNameOne()
    {
        var api = H.Api(null);

        var submit = await api.Submit(new NewMediaRequest { Type = RequestType.Movie, Title = "Dune" }, CancellationToken.None);

        Assert.Equal(StolonTranslations.Get(TranslationKeys.RequestsErrorNameUserRequest), ErrorOf(submit.Result));
        Assert.Equal(StolonTranslations.Get(TranslationKeys.RequestsErrorNameUserJoin), ErrorOf(api.Join(Guid.NewGuid()).Result));
        Assert.Equal(StolonTranslations.Get(TranslationKeys.RequestsErrorNameUserLeave), ErrorOf(api.Leave(Guid.NewGuid()).Result));
        Assert.Equal("Name the user to join as with userId.", ErrorOf(api.Join(Guid.NewGuid()).Result));
    }

    // ------------------------------------------------------------------ collections

    /// <summary>
    /// A collection's movies are requested a few at a time, those in the library skipped, and counted in order.
    /// True: requesting a collection reports how many were made, skipped, and refused, with the first refusal.
    /// False: a collection would flood the server, or report the wrong counts.
    /// </summary>
    [Fact]
    public async Task RequestEach_Collection_RequestsAFewAtATime()
    {
        var movies = Enumerable.Range(0, 14).Select(i => new SearchResult { Title = "Movie " + i, LibraryItemId = i % 3 == 0 ? Guid.NewGuid() : null }).ToList();
        var running = 0;
        var most = 0;
        var made = new System.Collections.Concurrent.ConcurrentBag<string>();
        async Task<(MediaRequest? Request, string? Error)> Submit(SearchResult movie)
        {
            var now = Interlocked.Increment(ref running);
            lock (made)
            {
                most = Math.Max(most, now);
            }

            try
            {
                await Task.Delay(movie.Title == "Movie 5" ? 150 : 20);
                if (movie.Title is "Movie 5" or "Movie 11")
                {
                    return (null, movie.Title + " refused");
                }

                made.Add(movie.Title);
                return (new MediaRequest { Title = movie.Title }, null);
            }
            finally
            {
                Interlocked.Decrement(ref running);
            }
        }

        var result = await RequestsController.RequestEach(movies, Submit, 4, CancellationToken.None);
        var mostAtOnce = most;
        var madeFirst = made.Count;
        most = 0;
        var alone = await RequestsController.RequestEach(movies, Submit, 1, CancellationToken.None);

        Assert.Equal(5, result.Skipped);
        Assert.Equal(7, result.Done);
        Assert.Equal(2, result.Failed);
        Assert.Equal("Movie 5 refused", result.Error);
        Assert.Equal(7, madeFirst);
        Assert.InRange(mostAtOnce, 2, 4);
        Assert.Equal((result.Done, result.Skipped, result.Failed, result.Error), (alone.Done, alone.Skipped, alone.Failed, alone.Error));
        Assert.Equal(1, most);
    }

    // ------------------------------------------------------------------ web client assets

    // ------------------------------------------------------------------ the page

    /// <summary>
    /// The issue page is the request page under its own name, in the tab and as an installed app.
    /// True: /issues/ shows as Issues, links its own assets and installs as Jellyfin Issues.
    /// False: the issue page would read as Requests.
    /// </summary>
    [Fact]
    public void Page_IssuesPath_IsTheIssuePage()
    {
        var html = Assert.IsType<ContentResult>(Controller("/issues/").Page()).Content!;
        var manifest = RequestsController.AsIssuesManifest(EmbeddedResources.Read("necto_requests_manifest.webmanifest"));

        Assert.Contains("<title>Issues</title>", html, StringComparison.Ordinal);
        Assert.Contains("href=\"issues/manifest.webmanifest\"", html, StringComparison.Ordinal);
        Assert.Matches("src=\"issues/page.js\\?v=[0-9a-f]{12}\"", html);
        Assert.Contains("\"short_name\": \"Issues\"", manifest, StringComparison.Ordinal);
        Assert.Contains("\"name\": \"Jellyfin Issues\"", manifest, StringComparison.Ordinal);
        Assert.Contains("\"start_url\": \"./\"", manifest, StringComparison.Ordinal);
        Assert.Contains("href=\"issues/icons/issues-180.png\"", html, StringComparison.Ordinal);
        Assert.Contains("\"src\": \"icons/issues-192.png\"", manifest, StringComparison.Ordinal);
        Assert.DoesNotContain("icons/requests-", manifest, StringComparison.Ordinal);
        Assert.Contains("var ISSUES = /\\/issues\\/?$/i.test(location.pathname);", Script(), StringComparison.Ordinal);
    }

    /// <summary>
    /// While Issues are off, the issue page and every asset under it answer 404, and the request page is unchanged.
    /// True: a server with Issues off has no issue page.
    /// False: the issue page would load on a server that turned Issues off.
    /// </summary>
    [Theory]
    [InlineData("/issues/", false, true)]
    [InlineData("/issues/page.js", false, true)]
    [InlineData("/issues/", true, false)]
    [InlineData("/requests/", false, false)]
    public void OnActionExecuting_IssuePageWhileIssuesAreOff_IsNotFound(string path, bool on, bool gone)
    {
        H.Plugin.MutateConfiguration(c => { c.Issues.Enabled = on; return false; });
        var controller = Controller(path);
        var context = new ActionExecutingContext(
            new ActionContext(controller.HttpContext, new RouteData(), new ActionDescriptor()),
            new List<IFilterMetadata>(),
            new Dictionary<string, object?>(),
            controller);

        controller.OnActionExecuting(context);

        Assert.Equal(gone, context.Result is NotFoundResult);
    }

    /// <summary>
    /// While Requests is off, the request page and its assets answer 404, a route that makes a request answers 404
    /// with the reason, and the issue page and the routes it uses still answer.
    /// True: a server with Requests off takes no requests, and Issues works on its own.
    /// False: requests could still be made while Requests is off, or the issue page would go with them.
    /// </summary>
    /// <param name="template">The route's template.</param>
    /// <param name="makesRequest">Whether the route makes a request.</param>
    /// <param name="on">Whether Requests is on.</param>
    /// <param name="gone">Whether the route answers 404.</param>
    [Theory]
    [InlineData("requests", false, false, true)]
    [InlineData("requests/page.js", false, false, true)]
    [InlineData("Requests", true, false, true)]
    [InlineData("Requests/Me", false, false, false)]
    [InlineData("issues", false, false, false)]
    [InlineData("requests", false, true, false)]
    [InlineData("Requests", true, true, false)]
    public void OnActionExecuting_RequestsOff_HidesThePageAndRefusesRequests(string template, bool makesRequest, bool on, bool gone)
    {
        H.Plugin.MutateConfiguration(c => { c.Requests.Enabled = on; c.Issues.Enabled = true; return false; });
        var controller = Controller("/" + template);
        var descriptor = new ControllerActionDescriptor
        {
            AttributeRouteInfo = new Microsoft.AspNetCore.Mvc.Routing.AttributeRouteInfo { Template = template },
            EndpointMetadata = makesRequest ? new List<object> { new MakesRequestAttribute() } : new List<object>()
        };
        var context = new ActionExecutingContext(
            new ActionContext(controller.HttpContext, new RouteData(), descriptor),
            new List<IFilterMetadata>(),
            new Dictionary<string, object?>(),
            controller);

        controller.OnActionExecuting(context);

        Assert.Equal(gone, context.Result is NotFoundResult or NotFoundObjectResult);
        H.Plugin.MutateConfiguration(c => { c.Requests.Enabled = true; return false; });
    }

    /// <summary>
    /// The page is served in Stolon's web client shell with its stylesheet and script linked by version, every script
    /// carrying the response's nonce, and a policy that allows its own styles.
    /// True: only the page's own scripts run on it, and its files are cached until the plugin changes.
    /// False: a script without the nonce could run, or the page's styles would be blocked.
    /// </summary>
    [Fact]
    public void Page_Served_IsInTheShellWithNoncedScripts()
    {
        var controller = Controller("/requests/");

        var html = Assert.IsType<ContentResult>(controller.Page()).Content!;
        var css = Assert.IsType<FileContentResult>(Controller("/requests/page.css").PageStyles());

        Assert.Contains("<title>Requests</title>", html, StringComparison.Ordinal);
        Assert.Contains("class=\"stolon-shell", html, StringComparison.Ordinal);
        Assert.Matches("<link rel=\"stylesheet\" href=\"requests/page.css\\?v=[0-9a-f]{12}\" />", html);
        Assert.Matches("<script nonce=\"[^\"]+\" type=\"module\" src=\"requests/page.js\\?v=[0-9a-f]{12}\"></script>", html);
        Assert.Equal(Regex.Matches(html, "<script\\b").Count, Regex.Matches(html, "<script nonce=\"").Count);
        Assert.DoesNotContain("{{", html, StringComparison.Ordinal);
        Assert.Contains("style-src 'self'", controller.Response.Headers.ContentSecurityPolicy.ToString(), StringComparison.Ordinal);
        Assert.Equal("no-cache, private", controller.Response.Headers.CacheControl.ToString());
        Assert.StartsWith("text/css", css.ContentType, StringComparison.Ordinal);
        Assert.Contains("Layout only", System.Text.Encoding.UTF8.GetString(css.FileContents), StringComparison.Ordinal);
    }

    /// <summary>
    /// The page is served at its folder, so its manifest and the pages it opens sit under it.
    /// True: /requests redirects to /requests/, keeping the query.
    /// False: the page would be served at two addresses with different folders.
    /// </summary>
    [Fact]
    public void Page_WithoutTrailingSlash_Redirects()
    {
        var controller = Controller("/requests");
        controller.Request.QueryString = new QueryString("?x=1");

        var result = Assert.IsType<RedirectResult>(controller.Page());

        Assert.Equal("/requests/?x=1", result.Url);
    }

    /// <summary>
    /// Every script tag gets the nonce, and other tags that start alike are left alone.
    /// True: the page's scripts run under its policy.
    /// False: a script would be blocked, or another tag changed.
    /// </summary>
    [Fact]
    public void WithNonce_ScriptTags_CarryTheNonce()
    {
        const string Html = "<script>a()</script><script type=\"module\" src=\"x.js\"></script><scripts></scripts>";

        Assert.Equal("<script nonce=\"n\">a()</script><script nonce=\"n\" type=\"module\" src=\"x.js\"></script><scripts></scripts>", UserPageGuard.WithNonce(Html, "n"));
    }

    /// <summary>
    /// The request and issue pages take the shell's details page template and the plugin's strings.
    /// True: title pages match the installed web client and the shell speaks the viewer's language.
    /// False: the details page would keep the page's own copy, or the shell would be in English.
    /// </summary>
    [Fact]
    public void Pages_UseTheDetailsTemplateAndTranslations()
    {
        Assert.All(new[] { RequestsController.RequestsPage, RequestsController.IssuesPage }, page =>
        {
            Assert.Equal(HostedPageFrame.WebClient, page.Frame);
            Assert.True(page.DetailsTemplate);
            Assert.Equal("Necto/Translations", page.Translations);
        });
        Assert.Contains("getElementById('stolon-shell-details')", Script(), StringComparison.Ordinal);
    }

    /// <summary>
    /// Scripts are served gzipped to browsers that take it, and plain to others, each varying by Accept-Encoding.
    /// True: the page's scripts load small, and caches keep the two apart.
    /// False: a browser refusing gzip would get it, or a cache would serve one to the other.
    /// </summary>
    [Fact]
    public void WebClientMarkup_AcceptsGzip_IsServedGzipped()
    {
        var webclient = EmbeddedResources.Read("necto_requests_webclient.js");
        var gzipped = Controller("/requests/webclient.js", acceptEncoding: "br, gzip;q=0.8");
        var plain = Controller("/requests/webclient.js", acceptEncoding: "gzip;q=0, br");
        var page = Controller("/requests/page.js", acceptEncoding: "gzip");

        var packed = Assert.IsType<FileContentResult>(gzipped.WebClientMarkup());
        var asIs = Assert.IsType<FileContentResult>(plain.WebClientMarkup());
        var pageScript = Assert.IsType<FileContentResult>(page.PageScript());
        var pagePlain = Assert.IsType<FileContentResult>(Controller("/requests/page.js").PageScript());

        Assert.Equal("gzip", gzipped.Response.Headers.ContentEncoding.ToString());
        Assert.Equal("Accept-Encoding", gzipped.Response.Headers.Vary.ToString());
        Assert.Equal(webclient, Gunzip(packed.FileContents));
        Assert.Empty(plain.Response.Headers.ContentEncoding.ToString());
        Assert.Equal("Accept-Encoding", plain.Response.Headers.Vary.ToString());
        Assert.Equal(webclient, System.Text.Encoding.UTF8.GetString(asIs.FileContents));
        Assert.Equal("gzip", page.Response.Headers.ContentEncoding.ToString());
        Assert.Equal("Accept-Encoding", page.Response.Headers.Vary.ToString());
        Assert.Contains("function begin()", Gunzip(pageScript.FileContents), StringComparison.Ordinal);
        Assert.Equal(Gunzip(pageScript.FileContents), System.Text.Encoding.UTF8.GetString(pagePlain.FileContents));
    }

    /// <summary>
    /// Packed assets unpack to what they were, smaller.
    /// True: gzipped scripts arrive intact, Unicode and all.
    /// False: a script would arrive damaged.
    /// </summary>
    [Fact]
    public void PackedAsset_Text_UnpacksToWhatItWas()
    {
        var text = "const s = `ünïcödé ${1}`; // ✓\n" + new string('x', 5000);

        var packed = RequestsController.PackedAsset.Of(text);

        Assert.Equal(text, System.Text.Encoding.UTF8.GetString(packed.Bytes));
        Assert.Equal(text, Gunzip(packed.Gzipped));
        Assert.True(packed.Gzipped.Length < packed.Bytes.Length);
    }

    /// <summary>
    /// The page's script leaves the web client's markup to Stolon's builders, writing only the page's own classes.
    /// True: everything copied from the web client has one home to update.
    /// False: the web client's markup would spread through the page's script.
    /// </summary>
    [Fact]
    public void Page_Script_LeavesTheWebClientsMarkupToStolon()
    {
        var script = Script();
        var own = new HashSet<string>(StringComparer.Ordinal) { "rq-checkboxListTools", "stolon-web-error", "issueHeader", "issueTitleRow", "pushSettings", "requestHeader", "requestInfo", "requestOverview", "requestTitle", "rq-fullRow", "rq-homeRow", "rq-titleFull", "rq-titleShort" };

        var classes = Regex.Matches(script, "class=\"([^\"]*)\"").SelectMany(m => m.Groups[1].Value.Split(' ', StringSplitOptions.RemoveEmptyEntries));

        Assert.All(classes, c => Assert.Contains(c, own));
        Assert.Contains("import * as S from '../web/configurationpage?name=necto_stolon.js';", script, StringComparison.Ordinal);
    }

    /// <summary>
    /// The page sits in Stolon's web client shell, says where a title stands with a plain icon, and offers no Optional
    /// placeholder or custom state colors.
    /// True: the page wraps its detail buttons on a phone and reads as the web client does.
    /// False: a state would show as a greyed disabled button, or fields would carry a placeholder sentence.
    /// </summary>
    [Fact]
    public void Page_Markup_UsesStolonsShellAndPlainStates()
    {
        var page = PageHtml() + EmbeddedResources.Read("necto_requests_page.css") + Script();

        Assert.Contains("id=\"pageTitleBar\" data-stolon-bar-row", page, StringComparison.Ordinal);
        Assert.DoesNotContain("skinHeader", page, StringComparison.Ordinal);
        Assert.DoesNotContain("<html", page, StringComparison.Ordinal);
        Assert.Contains("statusIcon = S.webDetailStatus", page, StringComparison.Ordinal);
        Assert.DoesNotContain("PlaceholderOptional", page, StringComparison.Ordinal);
        Assert.DoesNotContain("rq-detailStatus", page, StringComparison.Ordinal);
        Assert.DoesNotContain(".t-requested", page, StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ sign in

    /// <summary>
    /// The shell signs the viewer in, so the page keeps no sign in, no stored sign-ins and no password of its own.
    /// True: the request page signs in as the other user pages and the web client do.
    /// False: a second sign in would drift from Stolon's, or the page would read the web client's sign-ins itself.
    /// </summary>
    [Fact]
    public void Page_SignIn_IsTheShells()
    {
        var page = PageHtml() + Script();

        Assert.Contains("var shell = S.startWebClientShell({", page, StringComparison.Ordinal);
        Assert.Contains("token = session.token;", page, StringComparison.Ordinal);
        Assert.DoesNotContain("jellyfin_credentials", page, StringComparison.Ordinal);
        Assert.DoesNotContain("createSignIn", page, StringComparison.Ordinal);
        Assert.DoesNotContain("type=\"password\"", page, StringComparison.Ordinal);
        Assert.DoesNotContain("AuthenticateByName", page, StringComparison.Ordinal);
        Assert.DoesNotMatch(@"(Pw|password)\s*:", page);
    }

    /// <summary>
    /// A sign-in the server ended forgets the home rows kept in the browser and starts the page again at the shell's sign in.
    /// True: nothing the viewer could see stays behind once their sign-in ends.
    /// False: a signed out browser would keep the viewer's rows.
    /// </summary>
    [Fact]
    public void Page_SignedOut_ForgetsTheHomeRows()
    {
        var script = Script();

        Assert.Contains("function signedOut() { token = null; forgetHome(); location.reload(); }", script, StringComparison.Ordinal);
        Assert.Contains("localStorage.removeItem(HOME_KEY)", script, StringComparison.Ordinal);
        Assert.Contains("kept.user === me.UserId", script, StringComparison.Ordinal);
        Assert.Contains("if (r.status === 401) { signedOut();", script, StringComparison.Ordinal);
    }

    // ------------------------------------------------------------------ installed app

    /// <summary>
    /// The manifest is installable and relative to the page.
    /// True: the page installs as an app under whatever address the server has.
    /// False: the app would open at the server's root, or not install.
    /// </summary>
    [Fact]
    public void Manifest_IsInstallableAndRelative()
    {
        var manifest = JsonNode.Parse(EmbeddedResources.Read("necto_requests_manifest.webmanifest"))!.AsObject();
        var icons = manifest["icons"]!.AsArray().Select(i => i!.AsObject()).ToList();

        Assert.Equal("./", (string?)manifest["start_url"]);
        Assert.Equal("./", (string?)manifest["scope"]);
        Assert.Equal("standalone", (string?)manifest["display"]);
        Assert.False(string.IsNullOrWhiteSpace((string?)manifest["name"]));
        Assert.False(string.IsNullOrWhiteSpace((string?)manifest["short_name"]));
        Assert.Contains(icons, i => (string?)i["sizes"] == "512x512");
        Assert.All(icons, i => Assert.False(((string?)i["src"])!.StartsWith('/')));
    }

    /// <summary>
    /// The manifest is served as a manifest.
    /// True: browsers read it as the app's manifest.
    /// False: the browser would ignore it.
    /// </summary>
    [Fact]
    public void WebManifest_IsServedAsAManifest()
    {
        var result = Assert.IsType<ContentResult>(Controller("/requests/manifest.webmanifest").WebManifest());

        Assert.Equal("application/manifest+json", result.ContentType);
        Assert.NotNull(JsonNode.Parse(result.Content!));
    }

    /// <summary>
    /// The service worker is served uncached, leaves signed in calls alone, keeps navigation preload off, and loads Stolon's push script.
    /// True: the app never caches a user's data, opens on a cold start, and shows browser notifications.
    /// False: the worker could cache private answers, open blank, or show no notifications.
    /// </summary>
    [Fact]
    public void ServiceWorker_IsUncachedAndLeavesSignedInCallsAlone()
    {
        var controller = Controller("/requests/sw.js");
        var push = Controller("/requests/push-worker.js");

        var result = Assert.IsType<ContentResult>(controller.ServiceWorker());
        var pushed = Assert.IsType<ContentResult>(push.PushWorker());

        Assert.StartsWith("text/javascript", result.ContentType, StringComparison.Ordinal);
        Assert.Equal("no-cache", controller.Response.Headers.CacheControl.ToString());
        Assert.Contains("request.headers.has('Authorization')", result.Content, StringComparison.Ordinal);
        Assert.Contains("request.method !== 'GET'", result.Content, StringComparison.Ordinal);
        Assert.Contains("navigationPreload.disable()", result.Content, StringComparison.Ordinal);
        Assert.DoesNotContain("preloadResponse", result.Content, StringComparison.Ordinal);
        Assert.Contains("importScripts('push-worker.js');", result.Content, StringComparison.Ordinal);
        Assert.StartsWith("text/javascript", pushed.ContentType, StringComparison.Ordinal);
        Assert.Equal("no-cache", push.Response.Headers.CacheControl.ToString());
        Assert.Equal("nosniff", push.Response.Headers["X-Content-Type-Options"].ToString());
    }

    /// <summary>
    /// The page loads Stolon's page script, served beside it.
    /// True: the page's headings take their casing from Stolon.
    /// False: the page would load a script the server does not serve.
    /// </summary>
    [Fact]
    public void StolonPage_IsServedBesideThePage()
    {
        var controller = Controller("/requests/stolon-page.js");

        var script = Assert.IsType<ContentResult>(controller.StolonPage());

        Assert.Contains("<script src=\"{{PAGE_FOLDER}}/stolon-page.js?v={{ASSET_VERSION}}\"></script>", PageHtml(), StringComparison.Ordinal);
        Assert.Equal(StolonPageScript.Script, script.Content);
        Assert.Equal("nosniff", controller.Response.Headers["X-Content-Type-Options"].ToString());
    }

    /// <summary>
    /// The page links the manifest and registers the service worker.
    /// True: the page offers to install itself.
    /// False: the page would never install as an app.
    /// </summary>
    [Fact]
    public void Page_Head_LinksTheManifestAndRegistersTheWorker()
    {
        var html = Assert.IsType<ContentResult>(Controller("/requests/").Page()).Content!;
        var head = html[..html.IndexOf("</head>", StringComparison.Ordinal)];

        Assert.Contains("<link rel=\"manifest\" href=\"requests/manifest.webmanifest\" />", head, StringComparison.Ordinal);
        Assert.Contains("<meta name=\"theme-color\"", head, StringComparison.Ordinal);
        Assert.Contains("<link rel=\"apple-touch-icon\" sizes=\"180x180\" href=\"requests/icons/requests-180.png\" />", head, StringComparison.Ordinal);
        Assert.Contains("navigator.serviceWorker.register(pageRoot + 'sw.js')", Script(), StringComparison.Ordinal);
    }

    /// <summary>
    /// In a browser, the page turns notifications on through the worker every user page shares, at the server's root,
    /// and moves a subscription made through its own worker onto it. The installed app keeps its own worker.
    /// True: one subscription serves /requests, /issues, and /invites in a browser, and an installed app still notifies.
    /// False: a browser could hold two subscriptions and show each notification twice.
    /// </summary>
    [Fact]
    public void Page_BrowserNotifications_UseTheSharedWorker()
    {
        var script = Script();

        Assert.Contains("navigator.serviceWorker.register(prefix + '/Notifications/Push/Worker.js', { scope: prefix + '/' })", script, StringComparison.Ordinal);
        Assert.Contains("installed() ? appWorker()", script, StringComparison.Ordinal);
        Assert.Contains("dropAppSubscription()", script, StringComparison.Ordinal);
    }

    /// <summary>
    /// Every icon the app names is served, one of them maskable.
    /// True: the installed app shows its icon everywhere.
    /// False: an icon the manifest names would be missing.
    /// </summary>
    /// <param name="issues">Whether it is the issue page's app.</param>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void AppIcon_EveryIconTheManifestNames_IsServed(bool issues)
    {
        var text = EmbeddedResources.Read("necto_requests_manifest.webmanifest");
        var manifest = JsonNode.Parse(issues ? RequestsController.AsIssuesManifest(text) : text)!.AsObject();
        var named = manifest["icons"]!.AsArray().Select(i => ((string?)i!["src"])!["icons/".Length..]).Append(issues ? "issues-180.png" : "requests-180.png");

        Assert.All(named, name =>
        {
            var result = Assert.IsType<FileStreamResult>(Controller((issues ? "/issues/icons/" : "/requests/icons/") + name).AppIcon(name));
            Assert.Equal("image/png", result.ContentType);
            Assert.True(result.FileStream.Length > 0);
        });
        Assert.Contains(manifest["icons"]!.AsArray(), i => (string?)i!["purpose"] == "maskable");
    }

    /// <summary>
    /// Only the app's own icons are served.
    /// True: the icon route cannot read other files.
    /// False: a crafted name could read the plugin's other resources.
    /// </summary>
    [Theory]
    [InlineData("../necto_requests_page.html")]
    [InlineData("other.png")]
    public void AppIcon_OtherName_IsNotFound(string name)
        => Assert.IsType<NotFoundResult>(Controller().AppIcon(name));

    /// <summary>
    /// The page's policy allows the service worker and the manifest.
    /// True: the app installs under the page's strict policy.
    /// False: the policy would block the worker or the manifest.
    /// </summary>
    [Fact]
    public void Page_Policy_AllowsTheWorkerAndManifest()
    {
        var controller = Controller();

        Assert.IsType<ContentResult>(controller.Page());

        var policy = controller.Response.Headers.ContentSecurityPolicy.ToString();
        Assert.Contains("worker-src 'self'", policy, StringComparison.Ordinal);
        Assert.Contains("manifest-src 'self'", policy, StringComparison.Ordinal);
    }

    // The Error a refusal carries, as the page reads it.
    private static string? ErrorOf(ActionResult? result)
    {
        var value = Assert.IsType<BadRequestObjectResult>(result).Value!;
        return value.GetType().GetProperty("Error")!.GetValue(value) as string;
    }

    private static string PageHtml() => EmbeddedResources.Read("necto_requests_page.html");

    private static string Script() => EmbeddedResources.Read("necto_requests_page.js");

    private static RequestsController Controller(string path = "/requests/", string? acceptEncoding = null)
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        if (acceptEncoding is not null)
        {
            context.Request.Headers.AcceptEncoding = acceptEncoding;
        }

        return new RequestsController(null!, null!, null!, null!, null!, null!, null!, null!)
        {
            ControllerContext = new ControllerContext { HttpContext = context }
        };
    }

    private static string Gunzip(byte[] gzipped)
    {
        using var input = new MemoryStream(gzipped);
        using var gzip = new GZipStream(input, CompressionMode.Decompress);
        using var reader = new StreamReader(gzip, System.Text.Encoding.UTF8);
        return reader.ReadToEnd();
    }

    // Runs the controller's filter for a route carrying the attributes given, as the caller.
    private IActionResult? Filter(User caller, params object[] metadata)
    {
        var controller = H.Api(caller);
        controller.HttpContext.Request.Path = "/Requests/Anything";
        var descriptor = new ControllerActionDescriptor { EndpointMetadata = metadata.ToList() };
        var context = new ActionExecutingContext(
            new ActionContext(controller.HttpContext, new RouteData(), descriptor),
            new List<IFilterMetadata>(),
            new Dictionary<string, object?>(),
            controller);

        controller.OnActionExecuting(context);
        return context.Result;
    }

    private async Task<MediaRequest> Submit(User user, int tmdb)
    {
        var (made, error) = await H.Requests.SubmitAsync(
            H.Access(user),
            new NewMediaRequest { Type = RequestType.Movie, Title = "Movie " + tmdb, Year = 2020, ProviderIds = new() { ["Tmdb"] = tmdb.ToString(System.Globalization.CultureInfo.InvariantCulture) } },
            CancellationToken.None);
        Assert.Null(error);
        return made!;
    }

    private static RequestsQueryResult<RequestItemDto> Page(ActionResult<RequestsQueryResult<RequestItemDto>> result)
        => Assert.IsType<RequestsQueryResult<RequestItemDto>>(Assert.IsType<OkObjectResult>(result.Result).Value);
}
