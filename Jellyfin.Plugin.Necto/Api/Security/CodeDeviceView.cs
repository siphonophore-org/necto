namespace Jellyfin.Plugin.Necto.Api.Security;

/// <summary>
/// The device a Quick Connect code was made for, shown before it is let in.
/// </summary>
/// <param name="Name">The device's name.</param>
/// <param name="App">Its app.</param>
/// <param name="Address">The address it asked from, or empty.</param>
/// <param name="NeedsAdministrator">Whether an administrator has to approve it after the viewer does.</param>
public sealed record CodeDeviceView(string Name, string App, string Address, bool NeedsAdministrator);
