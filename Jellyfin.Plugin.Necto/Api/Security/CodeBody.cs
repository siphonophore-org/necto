namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// A Quick Connect code the viewer typed.
/// </summary>
/// <param name="Code">The code.</param>
public sealed record CodeBody(string? Code);
