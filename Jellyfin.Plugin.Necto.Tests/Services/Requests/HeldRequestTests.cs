using System;
using System.Linq;
using System.Net;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Requests;
using Jellyfin.Plugin.Necto.Services.Requests.Models;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Requests;

/// <summary>
/// A request made while its server doesn't answer waits for it, and goes on once the server answers again.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class HeldRequestTests : IDisposable
{
    private static readonly TimeSpan SendWait = TimeSpan.FromSeconds(10);

    private RequestHarness? _harness;

    private RequestHarness H => _harness ??= new RequestHarness();

    public void Dispose() => _harness?.Dispose();

    private static NewMediaRequest Movie(int tmdb)
        => new() { Type = RequestType.Movie, Title = "Movie " + tmdb, Year = 2020, ProviderIds = new() { ["Tmdb"] = tmdb.ToString(System.Globalization.CultureInfo.InvariantCulture) } };

    /// <summary>
    /// With Radarr down, a movie request is made and waits for it, said to wait for Radarr. Once Radarr answers and
    /// doesn't have the movie, it waits for approval as any other.
    /// True: a server that's down for a while doesn't turn requesters away.
    /// False: requests would be refused whenever Radarr is restarting, or held for ever.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_ServerDown_HoldsUntilItAnswers()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;

        var (request, error) = await H.Requests.SubmitAsync(H.Access(viewer), Movie(603), CancellationToken.None, SendWait);

        Assert.Null(error);
        Assert.Equal(RequestStatus.Pending, request!.Status);
        Assert.True(request.WaitingForServer);
        Assert.Equal("Radarr", request.WaitingFor);
        Assert.True(H.Requests.AnyWaiting);

        // Still down: it keeps waiting.
        Assert.Equal(0, await H.Requests.CheckWaitingAsync(CancellationToken.None));
        Assert.True(H.Db.Get(request.Id)!.WaitingForServer);

        H.RadarrFails = null;
        Assert.Equal(1, await H.Requests.CheckWaitingAsync(CancellationToken.None));
        var checkedOne = H.Db.Get(request.Id)!;
        Assert.False(checkedOne.WaitingForServer);
        Assert.Null(checkedOne.WaitingFor);
        Assert.Equal(RequestStatus.Pending, checkedOne.Status);
        Assert.Empty(H.RadarrPosts);
    }

    /// <summary>
    /// A request someone trusted made while Radarr was down is approved and sent once Radarr answers, not before.
    /// True: an auto-approved request still downloads after an outage.
    /// False: it would be sent to a server that can't take it, or never sent.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_TrustedWhileDown_IsApprovedAndSentOnceItAnswers()
    {
        var admin = H.AddUser("admin", admin: true);
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;

        var request = (await H.Requests.SubmitAsync(H.Access(admin), Movie(604), CancellationToken.None, SendWait)).Request!;
        Assert.Equal(RequestStatus.Pending, request.Status);
        Assert.True(request.WaitingForServer);

        H.RadarrFails = null;
        await H.Requests.CheckWaitingAsync(CancellationToken.None);
        await WaitFor(() => H.Db.Get(request.Id)!.ArrId is not null);

        var sent = H.Db.Get(request.Id)!;
        Assert.Equal(RequestStatus.Approved, sent.Status);
        Assert.False(sent.WaitingForServer);
        Assert.Contains(H.RadarrPosts, p => p.Path == "/api/v3/movie");
    }

    /// <summary>
    /// A request approved while it waits for Radarr stays approved and waiting, and is sent once Radarr answers.
    /// True: an administrator can approve during an outage without the send failing.
    /// False: the approval would fail and back off, or be lost.
    /// </summary>
    [Fact]
    public async Task ApproveAsync_WhileWaiting_SendsOnceTheServerAnswers()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;
        var request = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(605), CancellationToken.None, SendWait)).Request!;

        var approved = await H.Requests.ApproveAsync(request.Id, "admin", CancellationToken.None, waitFor: SendWait);
        Assert.Equal(RequestStatus.Approved, approved!.Status);
        Assert.True(approved.WaitingForServer);
        Assert.Equal(0, approved.SendFailures);
        Assert.False(approved.IsInFlight);

        H.RadarrFails = null;
        await H.Requests.CheckWaitingAsync(CancellationToken.None);
        await WaitFor(() => H.Db.Get(request.Id)!.ArrId is not null);
        Assert.Equal(RequestStatus.Approved, H.Db.Get(request.Id)!.Status);
    }

    /// <summary>
    /// A request whose title Radarr turns out to have once it answers is declined, as it's already on its way.
    /// True: the already-has-it check still runs for a request made while Radarr was down.
    /// False: a title Radarr already looks after would be requested twice.
    /// </summary>
    [Fact]
    public async Task CheckWaitingAsync_ServerHasIt_Declines()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;
        var request = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(606), CancellationToken.None, SendWait)).Request!;

        H.RadarrFails = null;
        H.RadarrMovies[606] = new JsonObject { ["id"] = 9, ["tmdbId"] = 606, ["title"] = "Movie 606", ["monitored"] = true, ["hasFile"] = false };
        await H.Requests.CheckWaitingAsync(CancellationToken.None);

        var declined = H.Db.Get(request.Id)!;
        Assert.Equal(RequestStatus.Declined, declined.Status);
        Assert.Equal("This is already waiting to download.", declined.Note);
        Assert.False(H.Requests.AnyWaiting);
    }

    /// <summary>
    /// With Lidarr down, an album is requested by what the requester picked, and described by Lidarr once it answers.
    /// True: music requests wait for Lidarr as movies and shows wait for theirs.
    /// False: an album request would be refused during an outage, or keep the requester's name for it.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_LidarrDown_HoldsAnAlbumAndDescribesItLater()
    {
        H.UseLidarr();
        var viewer = H.AddUser("viewer");
        H.LidarrFails = HttpStatusCode.ServiceUnavailable;
        var album = new NewMediaRequest
        {
            Type = RequestType.Album,
            Title = "Picked name",
            ArtistName = "Picked artist",
            ProviderIds = new(StringComparer.OrdinalIgnoreCase) { [ProviderIds.MusicBrainzReleaseGroup] = RequestHarness.AlbumMbid }
        };

        var (request, error) = await H.Requests.SubmitAsync(H.Access(viewer), album, CancellationToken.None, SendWait);
        Assert.Null(error);
        Assert.Equal("Lidarr", request!.WaitingFor);
        Assert.Equal("Picked name", request.Title);
        Assert.Equal("Picked artist", request.ArtistName);

        H.LidarrFails = null;
        Assert.Equal(1, await H.Requests.CheckWaitingAsync(CancellationToken.None));
        var described = H.Db.Get(request.Id)!;
        Assert.False(described.WaitingForServer);
        Assert.Equal("Album 1dc4", described.Title);
        Assert.Equal("Artist a74b", described.ArtistName);
    }

    /// <summary>
    /// A second Radarr that's long offline holds up no request for the first: one made while it's down doesn't wait,
    /// and one already waiting goes on once its own Radarr answers.
    /// True: a 4K Radarr being down doesn't stop every movie request.
    /// False: every movie request would wait for a server it isn't going to.
    /// </summary>
    [Fact]
    public async Task CheckWaitingAsync_OtherServerOffline_AsksOnlyItsOwn()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;
        var waiting = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(607), CancellationToken.None, SendWait)).Request!;
        Assert.True(waiting.WaitingForServer);

        H.AddOfflineRadarr();
        H.RadarrFails = null;
        var fresh = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(608), CancellationToken.None, SendWait)).Request!;
        Assert.False(fresh.WaitingForServer);
        Assert.Equal("radarr1", fresh.ServerId);

        Assert.Equal(1, await H.Requests.CheckWaitingAsync(CancellationToken.None));
        Assert.False(H.Db.Get(waiting.Id)!.WaitingForServer);
    }

    /// <summary>
    /// An administrator approving a waiting request whose server answers again sends it at once, without waiting for
    /// the next check.
    /// True: an approval goes to the server as soon as it can.
    /// False: an approved request would sit waiting until the next check.
    /// </summary>
    [Fact]
    public async Task ApproveAsync_WaitingServerAnswers_SendsAtOnce()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;
        var request = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(609), CancellationToken.None, SendWait)).Request!;

        H.RadarrFails = null;
        var approved = await H.Requests.ApproveAsync(request.Id, "admin", CancellationToken.None, waitFor: SendWait);

        Assert.Equal(RequestStatus.Approved, approved!.Status);
        Assert.False(approved.WaitingForServer);
        Assert.NotNull(approved.ArrId);
        Assert.Contains(H.RadarrPosts, p => p.Path == "/api/v3/movie");
    }

    /// <summary>
    /// A waiting request whose type has no server left in Settings is declined, saying why.
    /// True: a request for a server that was removed is closed with a reason.
    /// False: it would wait for ever, skipped by every check.
    /// </summary>
    [Fact]
    public async Task CheckWaitingAsync_ServerRemoved_Declines()
    {
        var viewer = H.AddUser("viewer");
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;
        var request = (await H.Requests.SubmitAsync(H.Access(viewer), Movie(610), CancellationToken.None, SendWait)).Request!;

        H.Plugin.MutateConfiguration(c =>
        {
            c.Requests.ArrServers = c.Requests.ArrServers.Where(server => server.Type != RequestType.Movie).ToList();
            return false;
        });
        await H.Requests.CheckWaitingAsync(CancellationToken.None);

        var declined = H.Db.Get(request.Id)!;
        Assert.Equal(RequestStatus.Declined, declined.Status);
        Assert.Equal("No Radarr is set up to take this request.", declined.Note);
        Assert.False(H.Requests.AnyWaiting);
    }

    /// <summary>
    /// A trusted request made while its server is down keeps who approves it from the moment it's made.
    /// True: a check that releases it at once still approves and sends it.
    /// False: a check between making it and keeping its approver would leave it pending.
    /// </summary>
    [Fact]
    public async Task SubmitAsync_TrustedWhileDown_KeepsItsApproverAsItIsMade()
    {
        var admin = H.AddUser("admin", admin: true);
        H.RadarrFails = HttpStatusCode.ServiceUnavailable;

        var request = (await H.Requests.SubmitAsync(H.Access(admin), Movie(611), CancellationToken.None, SendWait)).Request!;

        Assert.Equal("admin", request.HeldApprover);
        Assert.Equal("admin", H.Db.Get(request.Id)!.HeldApprover);
    }

    private static async Task WaitFor(Func<bool> condition)
    {
        for (var i = 0; i < 100 && !condition(); i++)
        {
            await Task.Delay(50);
        }

        Assert.True(condition());
    }
}
