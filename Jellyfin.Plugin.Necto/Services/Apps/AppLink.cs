namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// One link in a Links block.
/// </summary>
/// <param name="Title">The text of the link.</param>
/// <param name="Url">The web address it opens.</param>
public sealed record AppLink(string Title, string Url);
