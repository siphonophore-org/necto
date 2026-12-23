using System;

namespace Jellyfin.Plugin.Necto.Services.Security;

/// <summary>
/// One device of one account, with what was decided about it.
/// </summary>
public class KeptDevice
{
    /// <summary>Gets or sets the device's id, as its app sends it.</summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>Gets or sets the device's name.</summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>Gets or sets the app it signed in with.</summary>
    public string App { get; set; } = string.Empty;

    /// <summary>Gets or sets what was decided.</summary>
    public DeviceVerdict Verdict { get; set; }

    /// <summary>Gets or sets when it was decided, in UTC.</summary>
    public DateTime DecidedUtc { get; set; }

    /// <summary>Gets or sets when an ignored device may ask again, in UTC.</summary>
    public DateTime? UntilUtc { get; set; }
}
