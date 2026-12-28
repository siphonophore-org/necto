using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A program an app calls through the server, with the login it needs. The app's page only learns the names of its calls.
/// </summary>
public sealed record AppService
{
    /// <summary>Gets the service's id.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets its name in the builder.</summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>Gets the address its calls start with, or an empty text for calls that only keep records.</summary>
    public string Url { get; init; } = string.Empty;

    /// <summary>Gets how the server signs in to it.</summary>
    public ServiceLogin Login { get; init; }

    /// <summary>Gets the user name of a password login.</summary>
    public string Username { get; init; } = string.Empty;

    /// <summary>Gets the header an API key is sent in.</summary>
    public string Header { get; init; } = string.Empty;

    /// <summary>Gets the password or the key, encrypted.</summary>
    public string Secret { get; init; } = string.Empty;

    /// <summary>Gets the header the service hands a session out in, which the server sends back with every call.</summary>
    public string SessionHeader { get; init; } = string.Empty;

    /// <summary>Gets what the app can ask of it.</summary>
    public IReadOnlyList<AppCall> Calls { get; init; } = [];
}
