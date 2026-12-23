using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers the list of sign-ins that wait: one for each account, decided once, and gone when its time is up.
/// </summary>
public class WaitingRequestsTests
{
    private readonly FixedTime _time = new(new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero));
    private readonly WaitingRequests _waiting;

    public WaitingRequestsTests() => _waiting = new WaitingRequests(_time);

    private ApprovalRequest Request(Guid user, string device = "phone")
    {
        var now = _time.GetUtcNow().UtcDateTime;
        return new ApprovalRequest(Guid.NewGuid(), user, "viewer", SecurityHarness.Phone(device), ApprovalKind.Password, false, now, now.AddMinutes(10));
    }

    /// <summary>
    /// A device that asks twice shares one request, another device of the same account is turned away, and another
    /// account has its own.
    /// True: a retry sends no second notification, and a stolen password cannot flood its owner.
    /// False: each try would notify again.
    /// </summary>
    [Fact]
    public void Open_KeepsOneForEachAccount()
    {
        var user = Guid.NewGuid();
        var first = _waiting.Open(Request(user));

        var again = _waiting.Open(Request(user));

        Assert.True(first!.Value.IsNew);
        Assert.False(again!.Value.IsNew);
        Assert.Equal(first.Value.Request.Id, again.Value.Request.Id);
        Assert.Null(_waiting.Open(Request(user, "tablet")));
        Assert.True(_waiting.Open(Request(Guid.NewGuid()))!.Value.IsNew);
    }

    /// <summary>
    /// A request is taken by one person only, and only by one who may.
    /// True: two people deciding at once cannot give two answers.
    /// False: a denial could follow an approval of the same request.
    /// </summary>
    [Fact]
    public void Take_WorksOnceAndOnlyForWhoMay()
    {
        var request = _waiting.Open(Request(Guid.NewGuid()))!.Value.Request;

        Assert.Null(_waiting.Take(request.Id, _ => false));
        Assert.NotNull(_waiting.Take(request.Id, _ => true));
        Assert.Null(_waiting.Take(request.Id, _ => true));
    }

    /// <summary>
    /// Every app that waits on a request hears its answer.
    /// True: an app that asked twice signs in on both.
    /// False: one of them would wait to the end and fail.
    /// </summary>
    [Fact]
    public async Task Answer_ReachesEveryWait()
    {
        var request = _waiting.Open(Request(Guid.NewGuid()))!.Value.Request;
        var waits = new[] { _waiting.WaitAsync(request, TimeSpan.FromMinutes(1), CancellationToken.None), _waiting.WaitAsync(request, TimeSpan.FromMinutes(1), CancellationToken.None) };

        _waiting.Take(request.Id, _ => true)!.Value.Answer(ApprovalOutcome.Allowed);

        Assert.All(await Task.WhenAll(waits), outcome => Assert.Equal(ApprovalOutcome.Allowed, outcome));
    }

    /// <summary>
    /// An app that hangs up leaves its request open, and a request past its time is gone.
    /// True: a late approval still counts, until the time set in Settings.
    /// False: closing the app would lose the request, or an old one could be approved days later.
    /// </summary>
    [Fact]
    public async Task HangUp_KeepsTheRequest_UntilItsTimeIsUp()
    {
        var request = _waiting.Open(Request(Guid.NewGuid()))!.Value.Request;
        using var hangUp = new CancellationTokenSource();
        var wait = _waiting.WaitAsync(request, TimeSpan.FromMinutes(1), hangUp.Token);

        await hangUp.CancelAsync();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => wait);
        Assert.Equal(request.Id, _waiting.List().Single().Id);

        _time.Now = _time.Now.AddMinutes(10);
        Assert.Empty(_waiting.List());
        Assert.Null(_waiting.Take(request.Id, _ => true));
    }

    /// <summary>
    /// A device that asks again after its group began to ask an administrator is asked about again.
    /// True: the administrators hear about it.
    /// False: it would wait on a member who may no longer decide.
    /// </summary>
    [Fact]
    public async Task Open_OnceAnAdministratorDecides_AsksAgain()
    {
        var first = _waiting.Open(Request(Guid.NewGuid()))!.Value.Request;
        var wait = _waiting.WaitAsync(first, TimeSpan.FromMinutes(1), CancellationToken.None);

        var again = _waiting.Open(first with { Id = Guid.NewGuid(), NeedsAdministrator = true });

        Assert.True(again!.Value.IsNew);
        Assert.Equal(ApprovalOutcome.TimedOut, await wait);
        Assert.Equal(again.Value.Request.Id, _waiting.List().Single().Id);
    }

    /// <summary>
    /// Turning Security off lets in whoever waits, whose password was already right.
    /// True: the app signs in at once.
    /// False: it would wait to the end and fail though nothing asks for approval.
    /// </summary>
    [Fact]
    public async Task Clear_LetsWaitingAppsIn()
    {
        var request = _waiting.Open(Request(Guid.NewGuid()))!.Value.Request;
        var wait = _waiting.WaitAsync(request, TimeSpan.FromMinutes(1), CancellationToken.None);

        _waiting.Clear();

        Assert.Equal(ApprovalOutcome.Allowed, await wait);
        Assert.Empty(_waiting.List());
    }
}
