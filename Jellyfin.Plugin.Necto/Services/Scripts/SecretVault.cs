using System;
using System.IO;
using System.Text.Json;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Siphonophore.Stolon;
using MediaBrowser.Common.Configuration;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// Reads and writes the encrypted secret values beside the plugin configuration. Both the plugin (on save) and
/// the runner (on each run) open the same file, and every read goes to disk, so they never disagree. The file is
/// private to its owner.
/// </summary>
public class SecretVault
{
    private static readonly JsonSerializerOptions _options = new() { WriteIndented = true };

    private readonly string _path;
    private readonly ILogger _logger;
    private readonly object _lock = new();

    /// <summary>
    /// Initializes a new instance of the <see cref="SecretVault"/> class.
    /// </summary>
    /// <param name="applicationPaths">The application paths.</param>
    /// <param name="logger">The logger.</param>
    public SecretVault(IApplicationPaths applicationPaths, ILogger<SecretVault> logger)
        : this(FileIn(applicationPaths), logger)
    {
    }

    /// <summary>
    /// Initializes a new instance of the <see cref="SecretVault"/> class at a given file.
    /// </summary>
    /// <param name="path">The vault file.</param>
    /// <param name="logger">The logger.</param>
    internal SecretVault(string path, ILogger logger)
    {
        _path = path;
        _logger = logger;
    }

    /// <summary>
    /// Gets the vault file for a server.
    /// </summary>
    /// <param name="applicationPaths">The application paths.</param>
    /// <returns>The path.</returns>
    public static string FileIn(IApplicationPaths applicationPaths)
    {
        ArgumentNullException.ThrowIfNull(applicationPaths);
        return Path.Combine(applicationPaths.PluginConfigurationsPath, "Necto.Scripts.Secrets.json");
    }

    /// <summary>
    /// Reads the vault. A missing or unreadable file reads as empty.
    /// </summary>
    /// <returns>The stored values.</returns>
    public virtual SecretVaultState Load() => TryLoad(out var state) ? state : new SecretVaultState();

    /// <summary>
    /// Reads the vault, and says whether it could be read.
    /// </summary>
    /// <param name="state">The stored values, empty for a missing file or one that could not be read.</param>
    /// <returns>False when the file exists but could not be read.</returns>
    public virtual bool TryLoad(out SecretVaultState state)
    {
        lock (_lock)
        {
            state = new SecretVaultState();
            try
            {
                if (!File.Exists(_path))
                {
                    return true;
                }

                var json = File.ReadAllText(_path);
                if (!string.IsNullOrWhiteSpace(json))
                {
                    state = JsonSerializer.Deserialize<SecretVaultState>(json) ?? new SecretVaultState();
                }

                return true;
            }
            catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
            {
                _logger.LogWarning(ex, "Could not read {Path}", _path);
                return false;
            }
        }
    }

    /// <summary>
    /// Replaces the vault.
    /// </summary>
    /// <param name="state">The values to keep.</param>
    public virtual void Save(SecretVaultState state)
    {
        ArgumentNullException.ThrowIfNull(state);
        lock (_lock)
        {
            var dir = Path.GetDirectoryName(_path);
            if (!string.IsNullOrEmpty(dir))
            {
                Directory.CreateDirectory(dir);
            }

            AtomicFile.WriteAllBytes(_path, JsonSerializer.SerializeToUtf8Bytes(state, _options), ownerOnly: true, logger: _logger);
        }
    }
}
