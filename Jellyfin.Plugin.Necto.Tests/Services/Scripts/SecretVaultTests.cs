using System;
using System.IO;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

/// <summary>
/// The vault reads back what it wrote, keeps its file private, and says when a file cannot be read.
/// </summary>
public sealed class SecretVaultTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "necto-vault-" + Guid.NewGuid().ToString("N"));

    /// <inheritdoc />
    public void Dispose()
    {
        if (Directory.Exists(_root))
        {
            Directory.Delete(_root, recursive: true);
        }
    }

    /// <summary>
    /// A missing file reads as an empty vault that could be read.
    /// True: a fresh install saves its first secrets.
    /// False: the first save is refused.
    /// </summary>
    [Fact]
    public void TryLoad_MissingFileIsEmpty()
    {
        var vault = new SecretVault(Path.Combine(_root, "secrets.json"), NullLogger.Instance);

        Assert.True(vault.TryLoad(out var state));
        Assert.Empty(state.Values);
    }

    /// <summary>
    /// A file that is not JSON cannot be read, and Load still hands back an empty vault.
    /// True: a save can refuse rather than write empty secrets over the file.
    /// False: a corrupt file looks like no secrets at all.
    /// </summary>
    [Fact]
    public void TryLoad_CorruptFileFails()
    {
        Directory.CreateDirectory(_root);
        var path = Path.Combine(_root, "secrets.json");
        File.WriteAllText(path, "{ not json");
        var vault = new SecretVault(path, NullLogger.Instance);

        Assert.False(vault.TryLoad(out _));
        Assert.Empty(vault.Load().Values);
    }

    /// <summary>
    /// A saved vault reads back, and on Unix only its owner may read it.
    /// True: the encrypted values stay private to Jellyfin's account.
    /// False: other accounts on the server can copy the file.
    /// </summary>
    [Fact]
    public void Save_RoundTripsAndIsOwnerOnly()
    {
        var path = Path.Combine(_root, "secrets.json");
        var vault = new SecretVault(path, NullLogger.Instance);
        var id = Guid.NewGuid();
        var state = new SecretVaultState();
        state.Values[id] = new() { ["TOKEN"] = "sealed" };

        vault.Save(state);

        Assert.True(vault.TryLoad(out var read));
        Assert.Equal("sealed", read.Values[id]["TOKEN"]);
        if (!OperatingSystem.IsWindows())
        {
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(path));
        }
    }
}
