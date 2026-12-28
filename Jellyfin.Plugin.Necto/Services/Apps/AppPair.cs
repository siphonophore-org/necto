namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A name and a value.
/// </summary>
/// <param name="Key">The name.</param>
/// <param name="Value">The value, which may hold fields in braces.</param>
public sealed record AppPair(string Key, string Value);
