using System;
using System.Collections.Generic;
using System.Threading;
using Jellyfin.Plugin.Necto.Services.Storage;

namespace Jellyfin.Plugin.Necto.Tests.Fakes.Storage;

/// <summary>
/// Stands in for the OS's formatter, giving the result a test sets and recording each disk it was asked to erase.
/// </summary>
public sealed class FakeDiskFormatter : IDiskFormatter
{
    private IReadOnlyList<string> _fileSystems = Array.Empty<string>();

    /// <inheritdoc />
    public IReadOnlyList<string> FileSystems
    {
        get
        {
            Answering?.Wait();
            return _fileSystems;
        }

        set => _fileSystems = value;
    }

    /// <summary>Gets or sets a signal the file systems wait for before they answer, as a system disk service slow to answer.</summary>
    public ManualResetEventSlim? Answering { get; set; }

    /// <inheritdoc />
    public string? MountRoot { get; set; }

    /// <inheritdoc />
    public bool DashesForSpaces { get; set; } = true;

    /// <summary>Gets or sets what each format gives.</summary>
    public FormatResult Result { get; set; } = new(true, null);

    /// <summary>Gets every format asked for, in order.</summary>
    public List<(RawDisk Disk, string Name, string FileSystem)> Calls { get; } = new();

    /// <inheritdoc />
    public FormatResult Format(RawDisk disk, string name, string fileSystem)
    {
        Calls.Add((disk, name, fileSystem));
        return Result;
    }
}
