using System;

namespace Jellyfin.Plugin.Necto.Services.Storage;

/// <summary>
/// Reads the SMART data of the disk behind a mount point. Calls may block, so callers run them through
/// <see cref="VolumeProbe"/>.
/// </summary>
public interface ISmartReader
{
    /// <summary>
    /// Reads the SMART data of the physical disk a mount point sits on.
    /// </summary>
    /// <param name="mountPoint">The mount point.</param>
    /// <returns>The reading, or <c>null</c> when the disk reports none the plugin can read.</returns>
    SmartReading? Read(string mountPoint);

    /// <summary>
    /// Gives the reader for one check of every disk, which may ask the system once for all of them. Its calls may block
    /// as <see cref="Read"/> does, and it is thrown away with the check, so the next one reads again.
    /// </summary>
    /// <returns>Reads the SMART data of the disk behind a mount point.</returns>
    Func<string, SmartReading?> ForCheck() => Read;
}
