using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Hosting;

/// <summary>
/// Wraps a response body and gives up on the request when one write or flush makes no progress for the limit, as when
/// a client stops reading. Without it a slow reader over HTTP/2, which has no minimum send rate, would hold its
/// connection to the service for as long as it liked.
/// </summary>
public sealed class StallGuardStream : Stream
{
    /// <summary>How long one write to an internet client may make no progress.</summary>
    public static readonly TimeSpan Limit = TimeSpan.FromSeconds(30);

    private readonly Stream _inner;
    private readonly TimeSpan _limit;
    private readonly ITimer _timer;

    /// <summary>
    /// Initializes a new instance of the <see cref="StallGuardStream"/> class.
    /// </summary>
    /// <param name="inner">The response body written through.</param>
    /// <param name="limit">How long one write may make no progress.</param>
    /// <param name="time">The clock the limit runs on.</param>
    /// <param name="abort">Ends the request, called once a write stalls past the limit.</param>
    public StallGuardStream(Stream inner, TimeSpan limit, TimeProvider time, Action abort)
    {
        ArgumentNullException.ThrowIfNull(inner);
        ArgumentNullException.ThrowIfNull(time);
        ArgumentNullException.ThrowIfNull(abort);
        _inner = inner;
        _limit = limit;
        _timer = time.CreateTimer(_ => abort(), null, Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
    }

    /// <inheritdoc />
    public override bool CanRead => false;

    /// <inheritdoc />
    public override bool CanSeek => false;

    /// <inheritdoc />
    public override bool CanWrite => true;

    /// <inheritdoc />
    public override long Length => throw new NotSupportedException();

    /// <inheritdoc />
    public override long Position
    {
        get => throw new NotSupportedException();
        set => throw new NotSupportedException();
    }

    /// <inheritdoc />
    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        Arm();
        try
        {
            await _inner.WriteAsync(buffer, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            Disarm();
        }
    }

    /// <inheritdoc />
    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
        => WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

    /// <inheritdoc />
    public override async Task FlushAsync(CancellationToken cancellationToken)
    {
        Arm();
        try
        {
            await _inner.FlushAsync(cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            Disarm();
        }
    }

    /// <inheritdoc />
    public override void Write(byte[] buffer, int offset, int count)
    {
        Arm();
        try
        {
            _inner.Write(buffer, offset, count);
        }
        finally
        {
            Disarm();
        }
    }

    /// <inheritdoc />
    public override void Flush()
    {
        Arm();
        try
        {
            _inner.Flush();
        }
        finally
        {
            Disarm();
        }
    }

    /// <inheritdoc />
    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    /// <inheritdoc />
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    /// <inheritdoc />
    public override void SetLength(long value) => throw new NotSupportedException();

    /// <inheritdoc />
    public override async ValueTask DisposeAsync()
    {
        await _timer.DisposeAsync().ConfigureAwait(false);
        await base.DisposeAsync().ConfigureAwait(false);
    }

    /// <inheritdoc />
    protected override void Dispose(bool disposing)
    {
        // The response body belongs to the server, so only the timer goes.
        if (disposing)
        {
            _timer.Dispose();
        }

        base.Dispose(disposing);
    }

    private void Arm() => _timer.Change(_limit, Timeout.InfiniteTimeSpan);

    private void Disarm() => _timer.Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
}
