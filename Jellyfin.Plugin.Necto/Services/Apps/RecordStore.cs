namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// A list of records people keep on this server through an app.
/// </summary>
/// <param name="Name">The list's name, which its records are kept under.</param>
/// <param name="MaxRecords">The most records it holds.</param>
public sealed record RecordStore(string Name, int MaxRecords = 10_000);
