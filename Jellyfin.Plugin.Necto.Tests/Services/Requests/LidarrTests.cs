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
                ["statistics"] = new JsonObject { ["trackFileCount"] = 3 },
                ["images"] = new JsonArray(new JsonObject { ["coverType"] = "poster", ["remoteUrl"] = "https://imagecache.lidarr.audio/v1/a.jpg" })
            },
            new JsonObject { ["artistName"] = "Someone again", ["foreignArtistId"] = RequestHarness.ArtistMbid },
            new JsonObject { ["artistName"] = "Elsewhere", ["foreignArtistId"] = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", ["images"] = new JsonArray(new JsonObject { ["coverType"] = "poster", ["remoteUrl"] = "https://evil.example.com/a.jpg" }) }).ToJsonString();

        var found = ArrClient.MapArtists(body);

        Assert.Equal(new[] { "Someone", "Elsewhere" }, found.Select(f => f.Title));
        Assert.All(found, f => Assert.Equal(RequestType.Music, f.Type));
        Assert.Equal("https://imagecache.lidarr.audio/v1/a.jpg", found[0].PosterUrl);
        Assert.True(found[0].InArr);
        Assert.True(found[0].ArrHasFiles);
        Assert.Null(found[1].PosterUrl);
        Assert.False(found[1].InArr);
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
}
