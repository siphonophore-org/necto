using System;
using System.Linq;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// A device that asks to sign in, as its app describes it. Anyone who can reach the server can send these texts, so
/// each is cut to a length and loses its control characters.
/// </summary>
public sealed record AskingDevice
{
    private const int MaxText = 80;

    /// <summary>
    /// Initializes a new instance of the <see cref="AskingDevice"/> class.
    /// </summary>
    /// <param name="id">The device's id, kept as sent.</param>
    /// <param name="name">The device's name.</param>
    /// <param name="app">The app's name.</param>
    /// <param name="address">The address it asked from, or empty.</param>
    public AskingDevice(string id, string? name, string? app, string? address)
    {
        Id = id ?? string.Empty;
        Name = Clean(name);
        App = Clean(app);
        Address = Clean(address);
    }

    /// <summary>Gets the device's id.</summary>
    public string Id { get; }

    /// <summary>Gets the device's name.</summary>
    public string Name { get; }

    /// <summary>Gets the app's name.</summary>
    public string App { get; }

    /// <summary>Gets the address it asked from, or empty.</summary>
    public string Address { get; }

    private static string Clean(string? text)
    {
        var kept = new string((text ?? string.Empty).Where(c => !char.IsControl(c)).ToArray()).Trim();
        return kept.Length > MaxText ? kept[..MaxText] : kept;
    }
}
