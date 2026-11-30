using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Storage;

/// <summary>
/// The formatter on an OS the plugin has none for. No disk can be formatted.
/// </summary>
public sealed class NoDiskFormatter : IDiskFormatter
{
    /// <inheritdoc />
    public IReadOnlyList<string> FileSystems => Array.Empty<string>();

    /// <inheritdoc />
    public bool DashesForSpaces => false;

    /// <inheritdoc />
    public string? MountRoot => null;

    /// <inheritdoc />
    public FormatResult Format(RawDisk disk, string name, string fileSystem) => FormatResult.Refused("NoticeFormatUnavailable");
}
