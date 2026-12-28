using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The outcome of forwarding a route: the target's status, the headers that may be relayed, and its body, held open
/// until it is copied to the caller. Dispose it once the body is copied.
/// </summary>
public sealed class ForwardResult : IAsyncDisposable
{
    private HttpResponseMessage? _response;
    private CancellationTokenSource? _deadline;
    private Stream? _body;

    /// <summary>Gets or sets the status code the target gave.</summary>
    public int StatusCode { get; set; }

    /// <summary>Gets or sets the response content type, when the target gave one.</summary>
    public string? ContentType { get; set; }

    /// <summary>Gets or sets why forwarding failed, or <see cref="ForwardError.None"/> when the target answered.</summary>
    public ForwardError Error { get; set; }

    /// <summary>Gets the response headers that may be relayed to the caller.</summary>
    public Dictionary<string, string> Headers { get; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Builds the result of a failed forward, with the gateway status the caller answers with.
    /// </summary>
    /// <param name="error">Why forwarding failed.</param>
    /// <returns>The failed result.</returns>
    public static ForwardResult Failed(ForwardError error) => new()
    {
        Error = error,
        StatusCode = error == ForwardError.TimedOut ? 504 : 502
    };

    /// <summary>
    /// Copies the target's body to the caller, up to <see cref="ServiceForwarder.MaxResponseBytes"/> and within the route's
    /// deadline.
    /// </summary>
    /// <param name="destination">Where the body goes, such as the response body.</param>
    /// <param name="cancellationToken">Cancelled when the caller goes away.</param>
    /// <returns><see cref="ForwardError.None"/> when the whole body was copied, or why it stopped part way.</returns>
    public async Task<ForwardError> CopyToAsync(Stream destination, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(destination);
        if (_body is null)
        {
            return ForwardError.None;
        }

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _deadline?.Token ?? CancellationToken.None);
        var capped = new CappedReadStream(_body, ServiceForwarder.MaxResponseBytes);
        await using (capped.ConfigureAwait(false))
        {
            try
            {
                await capped.CopyToAsync(destination, linked.Token).ConfigureAwait(false);
                return ForwardError.None;
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                return ForwardError.TimedOut;
            }
            catch (Exception ex) when ((ex is HttpIOException or HttpRequestException) && !cancellationToken.IsCancellationRequested)
            {
                return ForwardError.Unreachable;
            }
            catch (IOException) when (!cancellationToken.IsCancellationRequested)
            {
                // The cap throws a plain IOException once the body passes it.
                return ForwardError.ResponseTooLarge;
            }
        }
    }

    /// <inheritdoc />
    public async ValueTask DisposeAsync()
    {
        if (_body is not null)
        {
            await _body.DisposeAsync().ConfigureAwait(false);
        }

        _response?.Dispose();
        _deadline?.Dispose();
        _body = null;
        _response = null;
        _deadline = null;
    }

    /// <summary>
    /// Hands the result the target's open response, its body, and the deadline that covers reading it.
    /// </summary>
    /// <param name="response">The target's response.</param>
    /// <param name="body">The response's body stream.</param>
    /// <param name="deadline">The route's deadline.</param>
    internal void Hold(HttpResponseMessage response, Stream body, CancellationTokenSource deadline)
    {
        _response = response;
        _body = body;
        _deadline = deadline;
    }
}
