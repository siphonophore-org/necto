using System.Net;
using Microsoft.AspNetCore.Connections;

namespace Jellyfin.Plugin.Necto.Tests.Fakes;

/// <summary>
/// A connection that records an abort the moment it is called. The default context signals its close token on the
/// thread pool, which a busy test runner can hold back for seconds.
/// </summary>
public sealed class TrackedConnection : DefaultConnectionContext
{
    /// <summary>
    /// Initializes a new instance of the <see cref="TrackedConnection"/> class from an address.
    /// </summary>
    /// <param name="ip">The client's address.</param>
    public TrackedConnection(string ip)
    {
        RemoteEndPoint = new IPEndPoint(IPAddress.Parse(ip), 1234);
    }

    /// <summary>Gets a value indicating whether the gate aborted the connection.</summary>
    public bool Aborted { get; private set; }

    /// <inheritdoc />
    public override void Abort(ConnectionAbortedException abortReason)
    {
        Aborted = true;
        base.Abort(abortReason);
    }
}
