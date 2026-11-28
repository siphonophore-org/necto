using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration.Requests;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Requests;

/// <summary>
/// Music requests and Lidarr, and a type being requestable only while a server is set up for it.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class LidarrTests : IDisposable
{
    private static readonly TimeSpan SendWait = TimeSpan.FromSeconds(10);

    private RequestHarness? _harness;

    private RequestHarness H => _harness ??= new RequestHarness();

    public void Dispose() => _harness?.Dispose();

    private static NewMediaRequest Artist(string mbid = RequestHarness.ArtistMbid) => new()
    {
        Type = RequestType.Music,
        Title = "Someone",
        ProviderIds = new(StringComparer.OrdinalIgnoreCase) { [ProviderIds.MusicBrainzArtist] = mbid }
    };

    /// <summary>
    /// A MusicBrainz id is kept in lower case, and anything that isn't one is dropped.
    /// True: an artist is matched however its id was written.
    /// False: an id of any shape would reach Lidarr's address, or one artist would be known by two spellings.
    /// </summary>
    [Fact]
    public void Clean_MusicBrainzArtist_IsAGuidInLowerCase()
    {
        var kept = ProviderIds.Clean(new Dictionary<string, string> { [ProviderIds.MusicBrainzArtist] = RequestHarness.ArtistMbid.ToUpperInvariant() });
        Assert.Equal(RequestHarness.ArtistMbid, kept[ProviderIds.MusicBrainzArtist]);
        Assert.Empty(ProviderIds.Clean(new Dictionary<string, string> { [ProviderIds.MusicBrainzArtist] = "not-a-guid&x=1" }));
    }

    /// <summary>
    /// A Lidarr profile is usable only with a metadata profile as well as a quality profile and root folder.
    /// True: an artist is never sent without the metadata profile Lidarr needs.
    /// False: Lidarr would refuse every artist sent.
    /// </summary>
    [Fact]
    public void Usable_LidarrProfile_NeedsAMetadataProfile()
    {
        var profile = new ArrProfileOption { Id = "p", QualityProfileId = 1, RootFolder = "/music" };
        var config = new RequestSettings { ArrServers = { new ArrServer { Id = "l", Type = RequestType.Music, Url = "http://lidarr", ApiKey = "k", Profiles = { profile } } } };

        Assert.Empty(ArrServers.Usable(config, RequestType.Music));
        profile.MetadataProfileId = 2;
        Assert.Single(ArrServers.Usable(config, RequestType.Music));
    }

    /// <summary>
    /// An artist is added to Lidarr with the profile's quality and metadata profiles, every album monitored, and a
    /// search when the server searches on add; one already there is searched for as an artist.
    /// True: an approved artist is downloaded whole.
    /// False: Lidarr would add the artist without its albums, or never search.
    /// </summary>
    [Fact]
    public void PrepareNew_Artist_MonitorsEveryAlbum()
    {
        var item = new JsonObject { ["artistName"] = "Someone", ["foreignArtistId"] = RequestHarness.ArtistMbid };
        ArrClient.PrepareNew(item, RequestType.Music, 2, "/music", new AddSettings(true, new[] { 7 }, ArrMinimumAvailability.Released, ArrSeriesType.Standard, true, 3), null);

        Assert.Equal(2, item["qualityProfileId"]!.GetValue<int>());
        Assert.Equal(3, item["metadataProfileId"]!.GetValue<int>());
        Assert.Equal("/music", item["rootFolderPath"]!.GetValue<string>());
        Assert.Equal("all", item["monitorNewItems"]!.GetValue<string>());
        Assert.Equal("all", item["addOptions"]!["monitor"]!.GetValue<string>());
        Assert.True(item["addOptions"]!["searchForMissingAlbums"]!.GetValue<bool>());
        Assert.Null(item["seasons"]);
        Assert.Equal("ArtistSearch", Assert.Single(ArrClient.SearchCommands(RequestType.Music, 9, null))["name"]!.GetValue<string>());
    }

    /// <summary>
    /// Lidarr's artist lookup becomes search results: each artist once, by its MusicBrainz id, with its poster from
    /// an artwork host allowed, and whether Lidarr has it.
    /// True: the request page lists artists to request.
    /// False: artists would be listed twice, or with artwork from anywhere.
    /// </summary>
    [Fact]
    public void MapArtists_LidarrLookup_AreSearchResults()
    {
        var body = new JsonArray(
            new JsonObject
            {
                ["artistName"] = "Someone",
                ["foreignArtistId"] = RequestHarness.ArtistMbid,
                ["id"] = 4,
                ["monitored"] = true,
                ["monitorNewItems"] = "all",
                ["statistics"] = new JsonObject { ["trackFileCount"] = 3 },
                ["images"] = new JsonArray(new JsonObject { ["coverType"] = "poster", ["remoteUrl"] = "https://imagecache.lidarr.audio/v1/a.jpg" })
            },
            new JsonObject { ["artistName"] = "Someone again", ["foreignArtistId"] = RequestHarness.ArtistMbid },
            new JsonObject { ["artistName"] = "Elsewhere", ["foreignArtistId"] = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", ["images"] = new JsonArray(new JsonObject { ["coverType"] = "poster", ["remoteUrl"] = "https://evil.example.com/a.jpg" }) },
            new JsonObject { ["artistName"] = "Album only", ["foreignArtistId"] = "5b11f4ce-a62d-471e-81fc-a69a8278c7da", ["id"] = 5, ["monitored"] = true, ["monitorNewItems"] = "none" }).ToJsonString();

        var found = ArrClient.MapArtists(body);

        Assert.Equal(new[] { "Someone", "Elsewhere", "Album only" }, found.Select(f => f.Title));
        Assert.False(found[2].InArr);
        Assert.All(found, f => Assert.Equal(RequestType.Music, f.Type));
        Assert.Equal("https://imagecache.lidarr.audio/v1/a.jpg", found[0].PosterUrl);
        Assert.True(found[0].InArr);
        Assert.True(found[0].ArrHasFiles);
        Assert.Null(found[1].PosterUrl);
        Assert.False(found[1].InArr);
    }

    /// <summary>
    /// Lidarr looks after an artist only while it's monitored and takes every new album, and an album while it's
    /// monitored.
    /// True: an artist added with an album alone can still be requested whole.
    /// False: one album request would block its artist for good.
    /// </summary>
    /// <param name="monitored">Whether the artist is monitored.</param>
    /// <param name="newItems">The artist's monitorNewItems.</param>
    /// <param name="expected">Whether it's looked after.</param>
    [Theory]
    [InlineData(true, "all", true)]
    [InlineData(true, "none", false)]
    [InlineData(true, null, false)]
    [InlineData(false, "all", false)]
    public void LooksAfter_Artist_OnlyWhenWantedWhole(bool monitored, string? newItems, bool expected)
    {
        var artist = new JsonObject { ["id"] = 4, ["monitored"] = monitored, ["monitorNewItems"] = newItems };

        Assert.Equal(expected, ArrClient.LooksAfter(artist, RequestType.Music, null));
        Assert.Equal(monitored, ArrClient.LooksAfter(artist, RequestType.Album, null));
    }

    /// <summary>
    /// An artist Lidarr holds for an album alone is requested whole: it takes every new album, its albums are
    /// monitored, and then it's searched for.
    /// True: an approved artist downloads its catalogue, as Lidarr searches only monitored albums.
    /// False: the artist search would find nothing to download.
    /// </summary>
    [Fact]
    public async Task ApproveAsync_ArtistHeldForAnAlbum_MonitorsItWholeThenSearches()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");
        var album = (await H.Requests.SubmitAsync(H.Access(viewer), Album(), CancellationToken.None, SendWait)).Request!;
        await H.Requests.ApproveAsync(album.Id, "admin", CancellationToken.None, waitFor: SendWait);
        var artistId = H.LidarrArtists[RequestHarness.ArtistMbid]["id"]!.GetValue<int>();
        H.LidarrAlbums["6c8fbcb3-48d4-4d0e-8c4a-6b5d6b0c6f11"] = new JsonObject { ["id"] = 750, ["artistId"] = artistId, ["foreignAlbumId"] = "6c8fbcb3-48d4-4d0e-8c4a-6b5d6b0c6f11", ["monitored"] = false };

        var (request, error) = await H.Requests.SubmitAsync(H.Access(viewer), Artist(), CancellationToken.None, SendWait);
        Assert.Null(error);
        var approved = await H.Requests.ApproveAsync(request!.Id, "admin", CancellationToken.None, waitFor: SendWait);

        Assert.Equal(RequestStatus.Approved, approved!.Status);
        Assert.Equal(artistId, approved.ArrId);
        var posts = H.LidarrPosts.ToList();
        var put = posts.FindIndex(p => p.Path == "PUT /api/v1/artist/" + artistId);
        var monitor = posts.FindIndex(p => p.Path == "PUT /api/v1/album/monitor");
        var search = posts.FindIndex(p => p.Path == "/api/v1/command" && p.Body?["name"]?.GetValue<string>() == "ArtistSearch");
        Assert.True(put >= 0 && put < monitor && monitor < search);
        Assert.Equal("all", posts[put].Body!["monitorNewItems"]!.GetValue<string>());
        Assert.Equal(new[] { 750 }, posts[monitor].Body!["albumIds"]!.AsArray().Select(i => i!.GetValue<int>()));
        Assert.True(H.LidarrAlbums["6c8fbcb3-48d4-4d0e-8c4a-6b5d6b0c6f11"]["monitored"]!.GetValue<bool>());

        // Wanted whole now, the artist can't be asked for again.
        Assert.NotNull((await H.Requests.SubmitAsync(H.Access(H.AddUser("other")), Artist(), CancellationToken.None, SendWait)).Error);
    }

    /// <summary>
    /// An artist or album request keeps Lidarr's genres from the moment it's made, as TMDb has no music.
    /// True: music requests filter by genre, and never wait on the hourly genre fill.
    /// False: music would sit at the head of the genre fill without end.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_Music_KeepsLidarrsGenres()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");

        var artist = (await H.Requests.SubmitAsync(H.Access(viewer), Artist(), CancellationToken.None, SendWait)).Request!;
        var album = (await H.Requests.SubmitAsync(H.Access(viewer), Album(), CancellationToken.None, SendWait)).Request!;

        Assert.Equal(new[] { "Rock" }, H.Db.Get(artist.Id)!.Genres);
        Assert.Equal(new[] { "Rock" }, H.Db.Get(album.Id)!.Genres);
    }

    /// <summary>
    /// Music can be requested only while a Lidarr is set up, and shows only while a Sonarr is; a request for a type with
    /// no server is refused.
    /// True: the request page offers only what can be sent somewhere.
    /// False: requests would be made that no server could download.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_TypeWithNoServer_IsRefused()
    {
        var viewer = H.AddUser("viewer");
        Assert.True(H.Access(viewer).Movies);
        Assert.True(H.Access(viewer).Series);
        Assert.False(H.Access(viewer).Music);
        Assert.Equal("Music cannot be requested.", (await H.Requests.SubmitAsync(H.Access(viewer), Artist(), CancellationToken.None, SendWait)).Error);

        H.UseRadarr();
        Assert.False(H.Access(viewer).Series);
        var show = new NewMediaRequest { Type = RequestType.Series, Title = "Show", ProviderIds = new(StringComparer.OrdinalIgnoreCase) { [ProviderIds.Tvdb] = "71663" } };
        Assert.Equal("Shows cannot be requested.", (await H.Requests.SubmitAsync(H.Access(viewer), show, CancellationToken.None, SendWait)).Error);
    }

    /// <summary>
    /// With a Lidarr set up, an artist is requested, described by Lidarr, and once approved added to Lidarr with its
    /// profile, by its MusicBrainz id.
    /// True: music requests work end to end.
    /// False: approved music would go nowhere, or under a name the requester typed.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_Artist_IsSentToLidarr()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");
        Assert.True(H.Access(viewer).Music);
        Assert.Equal("Lossless", Assert.Single(H.Access(viewer).MusicProfiles).Name);

        var (request, error) = await H.Requests.SubmitAsync(H.Access(viewer), Artist(), CancellationToken.None, SendWait);
        Assert.Null(error);
        Assert.Equal(RequestStatus.Pending, request!.Status);
        Assert.Equal("Artist a74b", request.Title);
        Assert.Equal("https://imagecache.lidarr.audio/v1/poster.jpg", request.PosterUrl);

        var approved = await H.Requests.ApproveAsync(request.Id, "admin", CancellationToken.None, waitFor: SendWait);
        Assert.Equal(RequestStatus.Approved, approved!.Status);
        Assert.Equal(900, approved.ArrId);
        var added = H.LidarrPosts.First(p => p.Path == "/api/v1/artist").Body!;
        Assert.Equal(RequestHarness.ArtistMbid, added["foreignArtistId"]!.GetValue<string>());
        Assert.Equal(3, added["metadataProfileId"]!.GetValue<int>());

        // Lidarr has it now, so it can't be asked for again.
        Assert.NotNull((await H.Requests.SubmitAsync(H.Access(H.AddUser("other")), Artist(), CancellationToken.None, SendWait)).Error);
    }

    private static NewMediaRequest Album(string rgid = RequestHarness.AlbumMbid) => new()
    {
        Type = RequestType.Album,
        Title = "Something",
        ProviderIds = new(StringComparer.OrdinalIgnoreCase) { [ProviderIds.MusicBrainzReleaseGroup] = rgid, [ProviderIds.MusicBrainzArtist] = RequestHarness.ArtistMbid }
    };

    /// <summary>
    /// A title keeps only the ids its type is known by: an album its release group's, an artist its own.
    /// True: an album is never matched to its artist, or to another album by the same artist.
    /// False: requesting one album of an artist would block every other, and the artist.
    /// </summary>
    [Fact]
    public void ForType_KeepsTheIdsOfItsType()
    {
        var ids = new Dictionary<string, string> { [ProviderIds.MusicBrainzReleaseGroup] = RequestHarness.AlbumMbid, [ProviderIds.MusicBrainzArtist] = RequestHarness.ArtistMbid, [ProviderIds.Tmdb] = "603" };

        Assert.Equal(new[] { ProviderIds.MusicBrainzReleaseGroup }, ProviderIds.ForType(RequestType.Album, ids).Keys);
        Assert.Equal(new[] { ProviderIds.MusicBrainzArtist }, ProviderIds.ForType(RequestType.Music, ids).Keys);
        Assert.Equal(new[] { ProviderIds.Tmdb }, ProviderIds.ForType(RequestType.Movie, ids).Keys);
        Assert.Empty(ProviderIds.Clean(new Dictionary<string, string> { [ProviderIds.MusicBrainzReleaseGroup] = "nope" }));
    }

    /// <summary>
    /// An album is added to Lidarr monitored, searched for when the server searches on add, with its artist added
    /// with the profile's settings and nothing else of its own monitored; one already there is searched for as an album.
    /// True: an approved album downloads alone.
    /// False: Lidarr would download the artist's whole catalogue, or not the album.
    /// </summary>
    [Fact]
    public void PrepareNew_Album_WatchesOnlyThatAlbum()
    {
        var item = new JsonObject { ["title"] = "Something", ["foreignAlbumId"] = RequestHarness.AlbumMbid, ["artist"] = new JsonObject { ["artistName"] = "Someone" } };
        ArrClient.PrepareNew(item, RequestType.Album, 2, "/music", new AddSettings(true, new[] { 7 }, ArrMinimumAvailability.Released, ArrSeriesType.Standard, true, 3), null);

        Assert.True(item["monitored"]!.GetValue<bool>());
        Assert.True(item["addOptions"]!["searchForNewAlbum"]!.GetValue<bool>());
        var artist = item["artist"]!;
        Assert.Equal(2, artist["qualityProfileId"]!.GetValue<int>());
        Assert.Equal(3, artist["metadataProfileId"]!.GetValue<int>());
        Assert.Equal("/music", artist["rootFolderPath"]!.GetValue<string>());
        Assert.Equal("none", artist["monitorNewItems"]!.GetValue<string>());
        Assert.Equal("none", artist["addOptions"]!["monitor"]!.GetValue<string>());
        Assert.False(artist["addOptions"]!["searchForMissingAlbums"]!.GetValue<bool>());
        Assert.Null(item["qualityProfileId"]);
        var search = Assert.Single(ArrClient.SearchCommands(RequestType.Album, 9, null));
        Assert.Equal("AlbumSearch", search["name"]!.GetValue<string>());
        Assert.Equal(9, search["albumIds"]![0]!.GetValue<int>());
    }

    /// <summary>
    /// With a Lidarr set up, an album is requested, described by Lidarr with its artist, kept by its release group, and
    /// once approved added to Lidarr; the artist and another album of theirs can still be requested.
    /// True: albums are requested on their own, end to end.
    /// False: an album would go nowhere, or block its artist's other albums.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_Album_IsSentToLidarrWithItsArtist()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");
        Assert.True(H.Access(viewer).May(RequestType.Album));

        var (request, error) = await H.Requests.SubmitAsync(H.Access(viewer), Album(), CancellationToken.None, SendWait);
        Assert.Null(error);
        Assert.Equal("Album 1dc4", request!.Title);
        Assert.Equal("Artist a74b", request.ArtistName);
        Assert.Equal(1999, request.Year);
        Assert.Equal(new[] { ProviderIds.MusicBrainzReleaseGroup }, request.ProviderIds.Keys);

        var approved = await H.Requests.ApproveAsync(request.Id, "admin", CancellationToken.None, waitFor: SendWait);
        Assert.Equal(RequestStatus.Approved, approved!.Status);
        Assert.Equal(700, approved.ArrId);
        var added = H.LidarrPosts.First(p => p.Path == "/api/v1/album").Body!;
        Assert.Equal(RequestHarness.AlbumMbid, added["foreignAlbumId"]!.GetValue<string>());
        Assert.Equal("none", added["artist"]!["addOptions"]!["monitor"]!.GetValue<string>());

        Assert.Null((await H.Requests.SubmitAsync(H.Access(viewer), Artist(), CancellationToken.None, SendWait)).Error);
        Assert.Null((await H.Requests.SubmitAsync(H.Access(viewer), Album("6c8fbcb3-48d4-4d0e-8c4a-6b5d6b0c6f11"), CancellationToken.None, SendWait)).Error);
        Assert.NotNull((await H.Requests.SubmitAsync(H.Access(H.AddUser("other")), Album(), CancellationToken.None, SendWait)).Error);
    }

    /// <summary>
    /// An album request is available once the library has that album, by its release group id, and only then.
    /// True: an album request is fulfilled when Lidarr's download is scanned in.
    /// False: it would wait for ever, or be fulfilled by another album of the same name and year.
    /// </summary>
    [Fact]
    public async Task Fulfill_Album_ByItsReleaseGroup()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");
        var request = (await H.Requests.SubmitAsync(H.Access(viewer), Album(), CancellationToken.None, SendWait)).Request!;
        var namesake = new MediaBrowser.Controller.Entities.Audio.MusicAlbum { Id = Guid.NewGuid(), Name = "Album 1dc4", ProductionYear = 1999 };
        var album = new MediaBrowser.Controller.Entities.Audio.MusicAlbum { Id = Guid.NewGuid(), Name = "Album 1dc4", ProductionYear = 1999, ProviderIds = new() { [ProviderIds.MusicBrainzReleaseGroup] = RequestHarness.AlbumMbid } };

        H.Library.Add(namesake);
        Assert.Empty(H.Requests.Fulfill(namesake));
        H.Library.Add(album);
        var fulfilled = Assert.Single(H.Requests.Fulfill(album));

        Assert.Equal(request.Id, fulfilled.Id);
        Assert.Equal(RequestStatus.Available, fulfilled.Status);
        Assert.Equal(album.Id, fulfilled.LibraryItemId);
    }

    /// <summary>
    /// Music has permissions of its own: auto approve, and one quota for artists and albums together.
    /// True: a group can trust or limit music as it does movies and shows.
    /// False: music would be approved only for managers, and never limited.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_MusicPermissions_ApproveAndLimit()
    {
        H.UseLidarr();
        var trusted = H.AddUser("trusted", permissions: p => p.Requests.AutoApproveMusic = true);
        var limited = H.AddUser("limited", permissions: p => p.Requests.MusicQuota = 1);

        var approved = (await H.Requests.SubmitAsync(H.Access(trusted), Album(), CancellationToken.None, SendWait)).Request!;
        Assert.Equal(RequestStatus.Approved, approved.Status);

        Assert.Equal(1, H.Access(limited).MusicQuota!.Limit);
        Assert.Null((await H.Requests.SubmitAsync(H.Access(limited), Artist(), CancellationToken.None, SendWait)).Error);
        Assert.Equal(
            "You have used your 1 music request for the last 7 days.",
            (await H.Requests.SubmitAsync(H.Access(limited), Album("6c8fbcb3-48d4-4d0e-8c4a-6b5d6b0c6f11"), CancellationToken.None, SendWait)).Error!.Split(" The next")[0]);

        var none = H.AddUser("none", permissions: p => p.Requests.Music = false);
        Assert.False(H.Access(none).May(RequestType.Album));
    }
}
