using System;
using System.Collections.Generic;
using System.Linq;
using MediaBrowser.Controller.Session;

namespace Jellyfin.Plugin.Necto.Tests.Fakes;

/// <summary>
/// A stand-in for Jellyfin's session manager that records each user signed out of every device.
/// </summary>
public sealed class FakeSessions
{
    public FakeSessions()
    {
        Manager = InterfaceStub.Of<ISessionManager>();
        Stub = (InterfaceStub)(object)Manager;
    }

    public ISessionManager Manager { get; }

    public InterfaceStub Stub { get; }

    /// <summary>Gets the users whose every token was revoked, in order.</summary>
    public IReadOnlyList<Guid> SignedOut => Stub.Calls
        .Where(c => c.Name == nameof(ISessionManager.RevokeUserTokens) && c.Args[1] is null)
        .Select(c => (Guid)c.Args[0]!)
        .ToList();
}
