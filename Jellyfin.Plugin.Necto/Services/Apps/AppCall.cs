using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One thing an app can ask of a service. Its texts hold fields in braces, which the server fills in.
/// </summary>
public sealed record AppCall
{
    /// <summary>Gets the call's id, which is all the page sends.</summary>
    public Guid Id { get; init; }

    /// <summary>Gets its name in the builder.</summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>Gets the HTTP method.</summary>
    public CallMethod Method { get; init; }

    /// <summary>Gets what follows the service's address.</summary>
    public string Path { get; init; } = string.Empty;

    /// <summary>Gets the body, as JSON or as form fields.</summary>
    public string Body { get; init; } = string.Empty;

    /// <summary>Gets where the list is in the answer.</summary>
    public string ItemsAt { get; init; } = string.Empty;

    /// <summary>Gets what must be true of the answer for the call to have worked, beside its status.</summary>
    public string Success { get; init; } = string.Empty;

    /// <summary>Gets where the answer says what went wrong.</summary>
    public string ErrorAt { get; init; } = string.Empty;

    /// <summary>Gets the list the call runs once for each entry of.</summary>
    public string Each { get; init; } = string.Empty;

    /// <summary>Gets the records it reads or keeps, or <c>null</c> for none.</summary>
    public AppRecords? Records { get; init; }
}
