namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What came of one entry of a call that runs once for each.
/// </summary>
/// <param name="Name">The entry.</param>
/// <param name="Ok">Whether it worked.</param>
/// <param name="Error">What went wrong, or <c>null</c>.</param>
public sealed record AppCallPart(string Name, bool Ok, string? Error);
