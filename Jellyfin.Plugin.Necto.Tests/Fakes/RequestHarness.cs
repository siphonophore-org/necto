using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Claims;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Plugin.Necto.Api.Requests;
using Jellyfin.Plugin.Necto.Configuration.Groups;
using Jellyfin.Plugin.Necto.Configuration.Requests;
using Jellyfin.Plugin.Necto.Services.Issues;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Configuration;
using MediaBrowser.Controller.Dto;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.LiveTv;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;

namespace Jellyfin.Plugin.Necto.Tests.Fakes;

/// <summary>
/// The Requests and Issues services wired together over a database of their own, with the server faked: users are
/// those added here, the library holds what is added to it, Radarr is answered in memory, and Notifications keeps
/// every event. Everyone may request and report, as a server that has turned both on for everyone.
/// </summary>
public sealed class RequestHarness : IDisposable
{
    public const string RadarrUrl = "http://radarr.test";

    public const string SonarrUrl = "http://sonarr.test";

    public const string LidarrUrl = "http://lidarr.test";

    /// <summary>A second Radarr's address, which never answers, as one long offline.</summary>
    public const string OfflineRadarrUrl = "http://radarr4k.test";

    /// <summary>The fake server's id, which the request page is served with.</summary>
    public const string ServerId = "5e1f0c2a9b8d4e7f8a6b3c2d1e0f9a8b";

    private readonly string _folder = Path.Join(Path.GetTempPath(), "necto-requests-" + Guid.NewGuid().ToString("N"));
    private readonly ILibraryManager _library;

    public RequestHarness()
    {
        Directory.CreateDirectory(_folder);
        SQLitePCL.Batteries_V2.Init();
        Plugin = TestPlugin.CreateWithSettings();
        Plugin.MutateConfiguration(c =>
        {
            c.Everyone.Permissions.Requests.MayRequest = true;
            c.Everyone.Permissions.Issues.MayReport = true;
            return false;
        });

        // A type is requestable only with a server set up for it, so the fake server has a Radarr and a Sonarr.
        UseRadarr();
        Plugin.MutateConfiguration(c =>
        {
            c.Requests.ArrServers.Add(new ArrServer
            {
                Id = "sonarr1",
                Name = "Sonarr",
                Type = RequestType.Series,
                Url = SonarrUrl,
                ApiKey = "key",
                IsDefault = true,
                Profiles = new List<ArrProfileOption> { new() { Id = "shd", Name = "HD", QualityProfileId = 4, RootFolder = "/shows" } }
            });
            return false;
        });

        _library = InterfaceStub.Of<ILibraryManager>(
            ("GetItemById", a => a[0] is Guid id ? Library.FirstOrDefault(i => i.Id == id) : null),
            ("GetItemIds", _ => (Found ?? new List<BaseItem>()).Select(i => i.Id).ToList()),
            // Items read by id together, as a page's are. Any other query finds what Found holds, as the fake library
            // has no database to search.
            ("GetItemList", a => a[0] is InternalItemsQuery { ItemIds.Length: > 0 } query
                ? Library.Union(Found ?? new List<BaseItem>()).Where(i => query.ItemIds.Contains(i.Id)).ToList()
                : Found ?? new List<BaseItem>()),
            ("GetCollectionFolders", a => a[0] is BaseItem item && LibraryOf.TryGetValue(item.Id, out var folder)
                ? new List<Folder> { new() { Id = folder } }
                : new List<Folder>()));
        var http = new FakeHttp(this);

        // Jellyfin's items reach the library through a static, as when deciding who may see them.
        BaseItem.LibraryManager = _library;
        Video.RecordingsManager = InterfaceStub.Of<IRecordingsManager>();

        Db = new RequestDatabase(Path.Join(_folder, "requests.db"), NullLogger<RequestDatabase>.Instance);
        var matcher = new LibraryMatcher(_library, InterfaceStub.Of<IUserDataManager>(), Users.Manager);
        Arr = new ArrClient(NullLogger<ArrClient>.Instance, null, http);
        var tmdb = new TmdbDiscovery(http, InterfaceStub.Of<IPluginManager>(), InterfaceStub.Of<IServerConfigurationManager>(), NullLogger<TmdbDiscovery>.Instance);
        Held = new Siphonophore.Stolon.JsonNotifyHeldStore(Path.Join(_folder, "held.json"), time: TimeProvider.System);
        Notifier = new RequestNotifier(Events, NullLogger<RequestNotifier>.Instance, FakeServerConfig.Create(), held: Held);
        Requests = new RequestService(
            Db,
            matcher,
            Arr,
            Notifier,
            Users.Manager,
            Activity.Logger,
            new RequestActivity(Activity.Logger),
            NullLogger<RequestService>.Instance,
            new DetailsService(_library, matcher, tmdb),
            new LibraryRefresher(_library, InterfaceStub.Of<ILibraryMonitor>(), NullLogger<LibraryRefresher>.Instance),
            tmdb);
        var played = InterfaceStub.Of<IUserDataManager>(("GetUserData", a => a[1] is BaseItem item && Played.TryGetValue(item.Id, out var when)
            ? new UserItemData { Key = item.Id.ToString("N"), LastPlayedDate = when }
            : null));
        Issues = new IssueService(Db, _library, played, Arr, Notifier, Activity.Logger, NullLogger<IssueService>.Instance, Clock);
    }

    /// <summary>Gets the Jellyfin messages held for users with no app online.</summary>
    public Siphonophore.Stolon.JsonNotifyHeldStore Held { get; }

    /// <summary>Gets every activity log entry the services wrote, in order.</summary>
    public FakeActivity Activity { get; } = new();

    /// <summary>Gets the clock the issue service reads, which a test moves.</summary>
    public FixedTime Clock { get; } = new(new DateTimeOffset(2026, 11, 20, 12, 0, 0, TimeSpan.Zero));

    /// <summary>Gets every event sent to Notifications.</summary>
    public FakeNotifier Events { get; } = new();

    /// <summary>Gets the server's users.</summary>
    public FakeUsers Users { get; } = new();

    public IssueService Issues { get; }

    /// <summary>Gets when each library item was last played, by id, as every user's user data says.</summary>
    public Dictionary<Guid, DateTime> Played { get; } = new();

    /// <summary>Gets or sets what the fake library's searches find, in place of finding nothing.</summary>
    public List<BaseItem>? Found { get; set; }

    public Plugin Plugin { get; }

    public RequestDatabase Db { get; }

    public ArrClient Arr { get; }

    public RequestNotifier Notifier { get; }

    public RequestService Requests { get; }

    /// <summary>Gets the library items GetItemById finds.</summary>
    public List<BaseItem> Library { get; } = new();

    /// <summary>Gets the library (its folder id) each item placed in one is in. No user but an administrator sees
    /// into one, as the fake server's users have no libraries of their own.</summary>
    public Dictionary<Guid, Guid> LibraryOf { get; } = new();

    /// <summary>Gets the movies the fake Radarr holds, by TMDb id.</summary>
    public ConcurrentDictionary<int, JsonObject> RadarrMovies { get; } = new();

    /// <summary>Gets what was posted to Radarr's add and command endpoints, in order.</summary>
    public ConcurrentQueue<(string Path, JsonNode? Body)> RadarrPosts { get; } = new();

    /// <summary>Gets or sets the status the fake Radarr answers every call with, when not 200.</summary>
    public HttpStatusCode? RadarrFails { get; set; }

    /// <summary>
    /// Adds a user. With permissions, the user is the one member of a group of their own that may request and report,
    /// with those permissions on top. Without, Everyone applies.
    /// </summary>
    /// <param name="name">The user's name.</param>
    /// <param name="admin">Whether the user is a server administrator.</param>
    /// <param name="permissions">Changes the group's permissions.</param>
    /// <returns>The user.</returns>
    public User AddUser(string name, bool admin = false, Action<GroupPermissions>? permissions = null)
    {
        var user = Users.Add(name, admin);
        if (permissions is not null)
        {
            var group = TestGroups.Make(name, p =>
            {
                p.Requests.MayRequest = true;
                p.Issues.MayReport = true;
                permissions(p);
            }, user.Id);
            Plugin.MutateConfiguration(c => { c.Groups.Add(group); return false; });
        }

        return user;
    }

    /// <summary>
    /// Gets the API as a user would call it: signed in as them, or with an API key when there is no user, with the
    /// query given.
    /// </summary>
    /// <param name="caller">The user, or null for an API key.</param>
    /// <param name="query">The query string.</param>
    /// <returns>The controller.</returns>
    public RequestsController Api(User? caller, string query = "")
    {
        var claims = caller is null
            ? new[] { new Claim("Jellyfin-IsApiKey", "true") }
            : new[] { new Claim("Jellyfin-UserId", caller.Id.ToString("N")), new Claim("Jellyfin-IsApiKey", "false") };
        var context = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(claims, "Test")) };
        context.Request.QueryString = new QueryString(query);
        var host = InterfaceStub.Of<IServerApplicationHost>(("get_SystemId", _ => ServerId));
        var items = new RequestItems(InterfaceStub.Of<IDtoService>(), _library, host);
        return new RequestsController(Requests, Db, null!, null!, Arr, Notifier, items, null!, Issues)
        {
            ControllerContext = new ControllerContext { HttpContext = context }
        };
    }

    /// <summary>Gets what a user may do, as the services work it out.</summary>
    /// <param name="user">The user.</param>
    /// <returns>The user's access.</returns>
    public UserAccess Access(User user) => Requests.GetAccess(user.Id) ?? throw new InvalidOperationException("No access for " + user.Username);

    /// <summary>Sets up one Radarr with one profile, answered by the fake, in place of every server.</summary>
    /// <param name="more">Further profiles on it.</param>
    public void UseRadarr(params ArrProfileOption[] more)
        => Plugin.MutateConfiguration(c =>
        {
            c.Requests.ArrServers = new List<ArrServer>
            {
                new()
                {
                    Id = "radarr1",
                    Name = "Radarr",
                    Type = RequestType.Movie,
                    Url = RadarrUrl,
                    ApiKey = "key",
                    IsDefault = true,
                    Profiles = new[] { new ArrProfileOption { Id = "hd", Name = "HD", QualityProfileId = 4, RootFolder = "/movies" } }.Concat(more).ToList()
                }
            };
            return false;
        });

    /// <summary>Adds a second Radarr, 4K Radarr, that never answers, beside the one set up, as a settings save would.</summary>
    public void AddOfflineRadarr()
        => Plugin.MutateConfiguration(c =>
        {
            c.Requests.ArrServers = new List<ArrServer>(c.Requests.ArrServers)
            {
                new()
                {
                    Id = "radarr4k",
                    Name = "4K Radarr",
                    Type = RequestType.Movie,
                    Url = OfflineRadarrUrl,
                    ApiKey = "key",
                    Profiles = new List<ArrProfileOption> { new() { Id = "uhd", Name = "4K", QualityProfileId = 5, RootFolder = "/movies4k" } }
                }
            };
            return false;
        });

    /// <summary>Adds one Lidarr with one profile to the servers set up, answered by the fake.</summary>
    public void UseLidarr()
        => Plugin.MutateConfiguration(c =>
        {
            c.Requests.ArrServers.Add(new ArrServer
            {
                Id = "lidarr1",
                Name = "Lidarr",
                Type = RequestType.Music,
                Url = LidarrUrl,
                ApiKey = "key",
                IsDefault = true,
                Profiles = new List<ArrProfileOption> { new() { Id = "lossless", Name = "Lossless", QualityProfileId = 2, MetadataProfileId = 3, RootFolder = "/music" } }
            });
            return false;
        });

    /// <summary>Gets the artists the fake Lidarr holds, by MusicBrainz id.</summary>
    public ConcurrentDictionary<string, JsonObject> LidarrArtists { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Gets what was posted to Lidarr's add and command endpoints, in order.</summary>
    public ConcurrentQueue<(string Path, JsonNode? Body)> LidarrPosts { get; } = new();

    /// <summary>Gets the albums the fake Lidarr holds, by release group id.</summary>
    public ConcurrentDictionary<string, JsonObject> LidarrAlbums { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Gets or sets what the fake Lidarr answers everything with instead, such as when it's down.</summary>
    public HttpStatusCode? LidarrFails { get; set; }

    /// <summary>The release group id of the album the fake Lidarr finds by name.</summary>
    public const string AlbumMbid = "1dc4c347-a1db-32aa-b14f-bc9cc507b843";

    // An album as Lidarr's lookup describes it, with its artist.
    private static JsonObject NewAlbum(string rgid) => new()
    {
        ["title"] = "Album " + rgid[..4],
        ["foreignAlbumId"] = rgid,
        ["releaseDate"] = "1999-05-01T00:00:00Z",
        ["genres"] = new JsonArray("Rock"),
        ["artist"] = new JsonObject { ["artistName"] = "Artist a74b", ["foreignArtistId"] = ArtistMbid },
        ["images"] = new JsonArray(new JsonObject { ["coverType"] = "cover", ["remoteUrl"] = "https://imagecache.lidarr.audio/v1/cover.jpg" })
    };

    // Answers as Lidarr would: an artist is found by its MusicBrainz id (lidarr:) or, by name, the one artist it knows.
    private HttpResponseMessage Lidarr(HttpRequestMessage request, string? body)
    {
        var uri = request.RequestUri!;
        var path = uri.AbsolutePath;
        var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
        if (LidarrFails is { } failing)
        {
            return Json(failing, new JsonObject { ["message"] = "Down" });
        }

        if (request.Method == HttpMethod.Get && path == "/api/v1/album/lookup")
        {
            var term = query["term"] ?? string.Empty;
            var rgid = term.StartsWith("lidarr:", StringComparison.Ordinal) ? term[7..] : AlbumMbid;
            return Json(HttpStatusCode.OK, new JsonArray(LidarrAlbums.GetValueOrDefault(rgid)?.DeepClone() ?? NewAlbum(rgid)));
        }

        if (request.Method == HttpMethod.Get && path == "/api/v1/album" && int.TryParse(query["artistId"], out var ofArtist))
        {
            return Json(HttpStatusCode.OK, new JsonArray(LidarrAlbums.Values.Where(a => a["artistId"]?.GetValue<int>() == ofArtist).Select(a => (JsonNode?)a.DeepClone()).ToArray()));
        }

        if (request.Method == HttpMethod.Get && path == "/api/v1/album")
        {
            return Json(HttpStatusCode.OK, LidarrAlbums.TryGetValue(query["foreignAlbumId"] ?? string.Empty, out var held) ? new JsonArray(held.DeepClone()) : new JsonArray());
        }

        // An album is added with its artist, which Lidarr adds too when it doesn't have it, as the album says.
        if (request.Method == HttpMethod.Post && path == "/api/v1/album")
        {
            var album = JsonNode.Parse(body!)!.AsObject();
            album["id"] = 700 + LidarrAlbums.Count;
            if (album["artist"] is JsonObject artist && artist["foreignArtistId"]?.GetValue<string>() is { } artistMbid)
            {
                var kept = LidarrArtists.GetOrAdd(artistMbid, _ =>
                {
                    var added = artist.DeepClone().AsObject();
                    added["id"] = 900 + LidarrArtists.Count;
                    return added;
                });
                album["artistId"] = kept["id"]!.GetValue<int>();
            }

            LidarrAlbums[album["foreignAlbumId"]!.GetValue<string>()] = album;
            LidarrPosts.Enqueue((path, album.DeepClone()));
            return Json(HttpStatusCode.Created, album.DeepClone());
        }

        if (request.Method == HttpMethod.Put && path == "/api/v1/album/monitor")
        {
            var change = JsonNode.Parse(body!)!.AsObject();
            var ids = change["albumIds"]!.AsArray().Select(i => i!.GetValue<int>()).ToHashSet();
            foreach (var album in LidarrAlbums.Values.Where(a => ids.Contains(a["id"]!.GetValue<int>())))
            {
                album["monitored"] = change["monitored"]!.GetValue<bool>();
            }

            LidarrPosts.Enqueue(("PUT " + path, change));
            return Json(HttpStatusCode.Accepted, new JsonArray());
        }

        if (path.StartsWith("/api/v1/artist/", StringComparison.Ordinal) && int.TryParse(path["/api/v1/artist/".Length..], out var artistId))
        {
            var held = LidarrArtists.Values.FirstOrDefault(a => a["id"]?.GetValue<int>() == artistId);
            if (held is null)
            {
                return Json(HttpStatusCode.NotFound, null);
            }

            if (request.Method == HttpMethod.Put)
            {
                var changed = JsonNode.Parse(body!)!.AsObject();
                LidarrArtists[changed["foreignArtistId"]!.GetValue<string>()] = changed;
                LidarrPosts.Enqueue(("PUT " + path, changed.DeepClone()));
                return Json(HttpStatusCode.Accepted, changed.DeepClone());
            }

            return Json(HttpStatusCode.OK, held.DeepClone());
        }

        if (request.Method == HttpMethod.Get && path == "/api/v1/artist/lookup")
        {
            var term = query["term"] ?? string.Empty;
            var mbid = term.StartsWith("lidarr:", StringComparison.Ordinal) ? term[7..] : ArtistMbid;
            var held = LidarrArtists.GetValueOrDefault(mbid);
            return Json(HttpStatusCode.OK, new JsonArray(held?.DeepClone() ?? new JsonObject
            {
                ["artistName"] = "Artist " + mbid[..4],
                ["foreignArtistId"] = mbid,
                ["overview"] = "A band.",
                ["genres"] = new JsonArray("Rock"),
                ["images"] = new JsonArray(new JsonObject { ["coverType"] = "poster", ["remoteUrl"] = "https://imagecache.lidarr.audio/v1/poster.jpg" })
            }));
        }

        if (request.Method == HttpMethod.Get && path == "/api/v1/artist")
        {
            return Json(HttpStatusCode.OK, LidarrArtists.TryGetValue(query["mbId"] ?? string.Empty, out var held) ? new JsonArray(held.DeepClone()) : new JsonArray());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v1/artist")
        {
            var artist = JsonNode.Parse(body!)!.AsObject();
            artist["id"] = 900 + LidarrArtists.Count;
            LidarrArtists[artist["foreignArtistId"]!.GetValue<string>()] = artist;
            LidarrPosts.Enqueue((path, artist.DeepClone()));
            return Json(HttpStatusCode.Created, artist.DeepClone());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v1/command")
        {
            LidarrPosts.Enqueue((path, body is null ? null : JsonNode.Parse(body)));
            return Json(HttpStatusCode.Created, new JsonObject { ["id"] = 1 });
        }

        return Json(HttpStatusCode.NotFound, null);
    }

    /// <summary>The MusicBrainz id of the artist the fake Lidarr finds by name.</summary>
    public const string ArtistMbid = "a74b1b7f-71a5-4011-9441-d0b5e4122711";

    public void Dispose()
    {
        Requests.Dispose();
        Arr.Dispose();
        Db.Dispose();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try
        {
            Directory.Delete(_folder, true);
        }
        catch (IOException)
        {
        }
    }

    private HttpResponseMessage Answer(HttpRequestMessage request, string? body)
    {
        var uri = request.RequestUri!;
        if (uri.Host == "sonarr.test")
        {
            return Sonarr(request, body);
        }

        if (uri.Host == "lidarr.test")
        {
            return Lidarr(request, body);
        }

        if (uri.Host == "api.themoviedb.org")
        {
            return Tmdb(uri);
        }

        if (uri.Host == "radarr4k.test")
        {
            return Json(HttpStatusCode.ServiceUnavailable, new JsonObject { ["message"] = "Down" });
        }

        if (uri.Host != "radarr.test")
        {
            return Json(HttpStatusCode.NotFound, null);
        }

        if (RadarrFails is { } status)
        {
            return Json(status, new JsonObject { ["message"] = "Unauthorized" });
        }

        var path = uri.AbsolutePath;
        var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
        if (request.Method == HttpMethod.Get && path == "/api/v3/movie/lookup")
        {
            var tmdb = int.Parse((query["term"] ?? string.Empty).Replace("tmdb:", string.Empty, StringComparison.Ordinal), System.Globalization.CultureInfo.InvariantCulture);
            var held = RadarrMovies.GetValueOrDefault(tmdb);
            return Json(HttpStatusCode.OK, new JsonArray(held?.DeepClone() ?? new JsonObject { ["title"] = "Movie " + tmdb, ["tmdbId"] = tmdb, ["year"] = 2020, ["images"] = new JsonArray() }));
        }

        if (request.Method == HttpMethod.Get && path == "/api/v3/movie")
        {
            var tmdb = int.TryParse(query["tmdbId"], out var id) ? id : 0;
            return Json(HttpStatusCode.OK, RadarrMovies.TryGetValue(tmdb, out var held) ? new JsonArray(held.DeepClone()) : new JsonArray());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v3/movie")
        {
            var movie = JsonNode.Parse(body!)!.AsObject();
            movie["id"] = 100 + RadarrMovies.Count;
            RadarrMovies[movie["tmdbId"]!.GetValue<int>()] = movie;
            RadarrPosts.Enqueue((path, movie.DeepClone()));
            return Json(HttpStatusCode.Created, movie.DeepClone());
        }

        if (path.StartsWith("/api/v3/movie/", StringComparison.Ordinal) && int.TryParse(path["/api/v3/movie/".Length..], out var arrId))
        {
            var held = RadarrMovies.Values.FirstOrDefault(m => m["id"]?.GetValue<int>() == arrId);
            if (held is null)
            {
                return Json(HttpStatusCode.NotFound, null);
            }

            if (request.Method == HttpMethod.Put)
            {
                var changed = JsonNode.Parse(body!)!.AsObject();
                RadarrMovies[changed["tmdbId"]!.GetValue<int>()] = changed;
                RadarrPosts.Enqueue(("PUT " + path, changed.DeepClone()));
                return Json(HttpStatusCode.Accepted, changed.DeepClone());
            }

            return Json(HttpStatusCode.OK, held.DeepClone());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v3/command")
        {
            RadarrPosts.Enqueue((path, body is null ? null : JsonNode.Parse(body)));
            return Json(HttpStatusCode.Created, new JsonObject { ["id"] = 1 });
        }

        return Json(HttpStatusCode.NotFound, null);
    }

    /// <summary>Gives the fake TMDb a key, so the services ask it.</summary>
    public void UseTmdb()
        => Plugin.MutateConfiguration(c =>
        {
            c.Requests.TmdbApiKey = RequestSecrets.Current.Protect("tmdb-key");
            return false;
        });

    // Answers as TMDb would: every movie is a drama, and nothing else is known.
    private static HttpResponseMessage Tmdb(Uri uri)
    {
        const string movie = "/3/movie/";
        return uri.AbsolutePath.StartsWith(movie, StringComparison.Ordinal) && int.TryParse(uri.AbsolutePath[movie.Length..], out var id)
            ? Json(HttpStatusCode.OK, new JsonObject { ["id"] = id, ["title"] = "Movie " + id, ["genres"] = new JsonArray(new JsonObject { ["id"] = 18, ["name"] = "Drama" }) })
            : Json(HttpStatusCode.NotFound, new JsonObject { ["status_message"] = "Not found" });
    }

    /// <summary>Gets the shows the fake Sonarr holds, by TVDB id.</summary>
    public ConcurrentDictionary<int, JsonObject> SonarrShows { get; } = new();

    // Answers as Sonarr would: shows are looked up by TVDB id only, each with two seasons, and nothing is downloading.
    private HttpResponseMessage Sonarr(HttpRequestMessage request, string? body)
    {
        var uri = request.RequestUri!;
        var path = uri.AbsolutePath;
        var query = System.Web.HttpUtility.ParseQueryString(uri.Query);
        if (request.Method == HttpMethod.Get && path == "/api/v3/series/lookup")
        {
            var term = query["term"] ?? string.Empty;
            if (!term.StartsWith("tvdb:", StringComparison.Ordinal) || !int.TryParse(term[5..], out var tvdb))
            {
                return Json(HttpStatusCode.OK, new JsonArray());
            }

            var held = SonarrShows.GetValueOrDefault(tvdb);
            return Json(HttpStatusCode.OK, new JsonArray(held?.DeepClone() ?? new JsonObject
            {
                ["title"] = "Show " + tvdb,
                ["tvdbId"] = tvdb,
                ["year"] = 2020,
                ["seasons"] = new JsonArray(new JsonObject { ["seasonNumber"] = 1 }, new JsonObject { ["seasonNumber"] = 2 })
            }));
        }

        if (request.Method == HttpMethod.Get && path == "/api/v3/series")
        {
            var tvdb = int.TryParse(query["tvdbId"], out var id) ? id : 0;
            return Json(HttpStatusCode.OK, SonarrShows.TryGetValue(tvdb, out var held) ? new JsonArray(held.DeepClone()) : new JsonArray());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v3/series")
        {
            var show = JsonNode.Parse(body!)!.AsObject();
            show["id"] = 500 + SonarrShows.Count;
            SonarrShows[show["tvdbId"]!.GetValue<int>()] = show;
            return Json(HttpStatusCode.Created, show.DeepClone());
        }

        if (path.StartsWith("/api/v3/series/", StringComparison.Ordinal) && int.TryParse(path["/api/v3/series/".Length..], out var arrId))
        {
            var held = SonarrShows.Values.FirstOrDefault(s => s["id"]?.GetValue<int>() == arrId);
            if (held is null)
            {
                return Json(HttpStatusCode.NotFound, null);
            }

            if (request.Method == HttpMethod.Put)
            {
                var changed = JsonNode.Parse(body!)!.AsObject();
                SonarrShows[changed["tvdbId"]!.GetValue<int>()] = changed;
                return Json(HttpStatusCode.Accepted, changed.DeepClone());
            }

            return Json(HttpStatusCode.OK, held.DeepClone());
        }

        if (request.Method == HttpMethod.Get && path == "/api/v3/queue/details")
        {
            return Json(HttpStatusCode.OK, new JsonArray());
        }

        if (request.Method == HttpMethod.Post && path == "/api/v3/command")
        {
            return Json(HttpStatusCode.Created, new JsonObject { ["id"] = 1 });
        }

        return Json(HttpStatusCode.NotFound, null);
    }

    private static HttpResponseMessage Json(HttpStatusCode status, JsonNode? body)
        => new(status) { Content = new StringContent(body?.ToJsonString() ?? string.Empty, Encoding.UTF8, "application/json") };

    // Answers every call the services make, as Radarr would.
    private sealed class FakeHttp : HttpMessageHandler, IHttpClientFactory
    {
        private readonly RequestHarness _harness;

        public FakeHttp(RequestHarness harness) => _harness = harness;

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var body = request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            return _harness.Answer(request, body);
        }
    }
}
