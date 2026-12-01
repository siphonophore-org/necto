using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Plugin.Necto.Configuration.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy;
using Jellyfin.Plugin.Necto.Services.Proxy.Hosting;
using Jellyfin.Plugin.Necto.Services.Proxy.Network;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Proxy;

/// <summary>
/// What keeps one internet client from wearing the proxy down: stalled writes, Quick Connect's pace, the sign-in
/// answers counted as failures, and the connection caps a relay gets.
/// </summary>
public class ProxyAbuseTests
{
    private static readonly DateTimeOffset _start = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    /// <summary>
    /// A write that makes no progress for the limit ends the request, and a write that completes in time disarms it.
    /// True: a client that stops reading over HTTP/2 lets go of its connection to Jellyfin within 30 seconds.
    /// False: a slow reader holds a connection to Jellyfin for as long as it likes.
    /// </summary>
    [Fact]
    public async Task StallGuard_EndsAWriteThatMakesNoProgress()
    {
        var clock = new ManualClock(_start);
        var aborted = 0;
        var inner = new StallingStream();
        await using var guard = new StallGuardStream(inner, StallGuardStream.Limit, clock, () => aborted++);

        await guard.WriteAsync(new byte[10]);
        clock.Advance(TimeSpan.FromMinutes(5));
        Assert.Equal(0, aborted);

        inner.Stall = true;
        var stalled = guard.WriteAsync(new byte[10]).AsTask();
        clock.Advance(TimeSpan.FromSeconds(29));
        Assert.Equal(0, aborted);
        clock.Advance(TimeSpan.FromSeconds(1));
        Assert.Equal(1, aborted);

        inner.Release();
        await stalled;
        clock.Advance(TimeSpan.FromMinutes(5));
        Assert.Equal(1, aborted);
        Assert.Equal(StallGuardStream.Limit, TimeSpan.FromSeconds(30));
    }

    /// <summary>
    /// A flush that stalls ends the request too, and the guard never closes the server's own body.
    /// True: Kestrel's flow control waits are bounded, and the response stream stays the server's.
    /// False: a stalled flush hangs forever, or the server's body is disposed under it.
    /// </summary>
    [Fact]
    public async Task StallGuard_BoundsFlushesAndLeavesTheBodyOpen()
    {
        var clock = new ManualClock(_start);
        var aborted = 0;
        var inner = new StallingStream { Stall = true };
        var guard = new StallGuardStream(inner, TimeSpan.FromSeconds(30), clock, () => aborted++);
        var flushing = guard.FlushAsync();
        clock.Advance(TimeSpan.FromSeconds(30));
        Assert.Equal(1, aborted);
        inner.Release();
        await flushing;

        await guard.DisposeAsync();
        Assert.False(inner.Disposed);
        Assert.Equal(0, clock.Armed);
    }

    /// <summary>
    /// A bucket lets its capacity through at once, then one more each time its share of the period passes, and says
    /// how long to wait meanwhile. A request refused takes nothing.
    /// True: five Quick Connect starts go through, the sixth waits two minutes.
    /// False: Quick Connect is unthrottled, or a refused request keeps the client locked out longer.
    /// </summary>
    [Fact]
    public void RateLimiter_RefillsEvenlyOverItsPeriod()
    {
        var clock = new FixedTime(_start);
        var limiter = new RequestRateLimiter(clock);
        var limit = new[] { new RateLimit("k", 5, TimeSpan.FromMinutes(10)) };
        for (var i = 0; i < 5; i++)
        {
            Assert.Equal(TimeSpan.Zero, limiter.TryTake(limit));
        }

        Assert.Equal(TimeSpan.FromMinutes(2), limiter.TryTake(limit));
        Assert.Equal(TimeSpan.FromMinutes(2), limiter.TryTake(limit));

        clock.Now = _start.AddMinutes(2);
        Assert.Equal(TimeSpan.Zero, limiter.TryTake(limit));
        Assert.True(limiter.TryTake(limit) > TimeSpan.Zero);

        // Another key has a bucket of its own.
        Assert.Equal(TimeSpan.Zero, limiter.TryTake(new[] { new RateLimit("other", 5, TimeSpan.FromMinutes(10)) }));
    }

    /// <summary>
    /// A request counted in several buckets goes only when each has one, and takes from none otherwise.
    /// True: an IPv6 client spreading over many /64s meets its /56's and /48's limits.
    /// False: rotating /64s multiplies the Quick Connect limit.
    /// </summary>
    [Fact]
    public void RateLimiter_CountsEveryTierTogether()
    {
        // Many /64s in one /56 meet the /56's ten.
        var limiter = new RequestRateLimiter(new FixedTime(_start));
        var site = Enumerable.Range(0, 40)
            .Count(i => limiter.TryTake(ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Initiate", IPAddress.Parse($"2001:db8:7:{i:x}::1"))) == TimeSpan.Zero);
        Assert.Equal(10, site);

        // Many /56s in one /48 meet the /48's twenty.
        var wide = new RequestRateLimiter(new FixedTime(_start));
        var network = Enumerable.Range(0, 40)
            .Count(i => wide.TryTake(ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Initiate", IPAddress.Parse($"2001:db8:7:{i * 256:x}::1"))) == TimeSpan.Zero);
        Assert.Equal(20, network);
    }

    /// <summary>
    /// Quick Connect's start is counted per address group, /56 and /48 over ten minutes, its poll over five seconds,
    /// and nothing else is counted.
    /// True: starting and polling Quick Connect keep to a human pace.
    /// False: any path is throttled, or Quick Connect is not.
    /// </summary>
    [Fact]
    public void QuickConnectLimits_CoverStartAndPollOnly()
    {
        var v4 = IPAddress.Parse("198.51.100.3");
        var start = Assert.Single(ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Initiate", v4));
        Assert.Equal((5, TimeSpan.FromMinutes(10)), (start.Capacity, start.Period));
        var poll = Assert.Single(ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Connect", v4));
        Assert.Equal((5, TimeSpan.FromSeconds(5)), (poll.Capacity, poll.Period));
        Assert.NotEqual(start.Key, poll.Key);
        Assert.Equal(new[] { 5, 10, 20 }, ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Initiate", IPAddress.Parse("2001:db8::1")).Select(l => l.Capacity));
        Assert.Empty(ProxyPolicyMiddleware.QuickConnectLimits("/QuickConnect/Enabled", v4));
        Assert.Empty(ProxyPolicyMiddleware.QuickConnectLimits("/Users/AuthenticateByName", v4));
    }

    /// <summary>
    /// From the internet every sign-in answer that is not a success counts as a failure, but never one the proxy
    /// gave itself. From the local network a wrong password or code counts, as before.
    /// True: a disabled user's 403 and a wrong reset PIN's 404 count toward a ban, and Jellyfin restarting does not.
    /// False: guesses answered 403 go uncounted, or everyone signing in while Jellyfin restarts is banned.
    /// </summary>
    [Theory]
    [InlineData(401, "/Users/AuthenticateByName", true, false, true)]
    [InlineData(403, "/Users/AuthenticateByName", true, false, true)]
    [InlineData(400, "/Users/AuthenticateByName", true, false, true)]
    [InlineData(500, "/Users/AuthenticateByName", true, false, true)]
    [InlineData(404, "/Users/ForgotPassword/Pin", true, false, true)]
    [InlineData(404, "/QuickConnect/Connect", true, false, true)]
    [InlineData(200, "/Users/AuthenticateByName", true, false, false)]
    [InlineData(204, "/Users/AuthenticateByName", true, false, false)]
    [InlineData(502, "/Users/AuthenticateByName", true, true, false)]
    [InlineData(504, "/QuickConnect/Connect", true, true, false)]
    [InlineData(401, "/Users/AuthenticateByName", false, false, true)]
    [InlineData(403, "/Users/AuthenticateByName", false, false, true)]
    [InlineData(404, "/Users/ForgotPassword/Pin", false, false, true)]
    [InlineData(404, "/Users/AuthenticateByName", false, false, false)]
    [InlineData(500, "/Users/AuthenticateByName", false, false, false)]
    public void FailedSignIn_EveryInternetAnswerButSuccess(int status, string path, bool internet, bool proxyAnswered, bool expected)
        => Assert.Equal(expected, ProxyPolicyMiddleware.IsFailedSignIn(status, new PathString(path), internet, proxyAnswered));

    /// <summary>
    /// A relay carries every visitor behind it, so its connections count against the whole limit rather than one
    /// address's share.
    /// True: a household behind a tunnel is not locked out at 64 connections.
    /// False: everyone behind a relay shares one address's few connections.
    /// </summary>
    [Fact]
    public void Gate_ARelayGetsTheWholeConnectionLimit()
    {
        var settings = ProxyPolicyTests.Settings(s =>
        {
            s.Advanced.RelayAddresses = new List<string> { "172.17.0.1" };
            s.Advanced.MaxConnectionsPerIp = 2;
            s.Advanced.MaxConnections = 10;
        });
        var view = new JellyfinNetworkView(new Uri("http://127.0.0.1:8096/"), string.Empty, true, 8096, 0);
        using var gate = new ConnectionGate(new ProxyRuntimeHolder(ProxyRuntimeFactory.Build(settings, view, _ => true, httpsAvailable: true)), Array.Empty<IConnectionFilter>());
        var never = new TaskCompletionSource();

        var relayed = Enumerable.Range(0, 12).Select(_ => new TrackedConnection("172.17.0.1")).ToList();
        var open = relayed.Select(c => gate.OnConnectionAsync(c, _ => never.Task)).ToList();
        Assert.Equal(10, open.Count(t => !t.IsCompleted));
        Assert.Equal(10, gate.InternetConnections);

        // Another local address is still local and never counted.
        Assert.False(gate.OnConnectionAsync(new TrackedConnection("172.17.0.2"), _ => never.Task).IsCompleted);
        Assert.Equal(10, gate.InternetConnections);
        never.SetResult();
    }

    // A response body that can be made to hang on a write or flush until released.
    private sealed class StallingStream : MemoryStream
    {
        private readonly TaskCompletionSource _released = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public bool Stall { get; set; }

        public bool Disposed { get; private set; }

        public void Release() => _released.TrySetResult();

        public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
        {
            if (Stall)
            {
                await _released.Task.ConfigureAwait(false);
            }

            await base.WriteAsync(buffer, cancellationToken).ConfigureAwait(false);
        }

        public override async Task FlushAsync(CancellationToken cancellationToken)
        {
            if (Stall)
            {
                await _released.Task.ConfigureAwait(false);
            }

            await base.FlushAsync(cancellationToken).ConfigureAwait(false);
        }

        protected override void Dispose(bool disposing)
        {
            Disposed = true;
            base.Dispose(disposing);
        }
    }
}
