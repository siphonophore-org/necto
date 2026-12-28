namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Where a call to a service goes. It comes from the app's own settings and never from the page.
/// </summary>
/// <param name="Url">The absolute address.</param>
/// <param name="Username">The HTTP Basic user name, or empty.</param>
public sealed record ServiceTarget(string Url, string Username = "");
