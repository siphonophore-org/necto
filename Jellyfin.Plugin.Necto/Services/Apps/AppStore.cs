using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Extensions.Logging;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Keeps the apps in one file, and each app's icon beside it.
/// </summary>
public sealed class AppStore
{
    private readonly JsonFileStore<AppFile> _file;
    private readonly string _icons;
    private readonly ILogger<AppStore> _logger;
    private readonly TimeProvider _time;
    private readonly SecretProtector? _secrets;

    /// <summary>
    /// Initializes a new instance of the <see cref="AppStore"/> class.
    /// </summary>
    /// <param name="folder">The folder that holds the apps.</param>
    /// <param name="logger">Reports what is saved and a file that cannot be read.</param>
    /// <param name="time">The clock, which stamps each save.</param>
    /// <param name="secrets">Encrypts the logins of services.</param>
    public AppStore(string folder, ILogger<AppStore> logger, TimeProvider time, SecretProtector? secrets = null)
    {
        _file = new JsonFileStore<AppFile>(Path.Combine(folder, "apps.json"), logger);
        _icons = Path.Combine(folder, "icons");
        _logger = logger;
        _time = time;
        _secrets = secrets;
    }

    /// <summary>Lists every app by name.</summary>
    /// <returns>The apps.</returns>
    public IReadOnlyList<AppDefinition> List() => _file.Load().Apps.OrderBy(a => a.Name, StringComparer.OrdinalIgnoreCase).ToList();

    /// <summary>Finds the app at an address.</summary>
    /// <param name="slug">The last part of the address.</param>
    /// <returns>The app, or <c>null</c> when there is none.</returns>
    public AppDefinition? Find(string slug) => _file.Load().Apps.FirstOrDefault(a => string.Equals(a.Slug, slug, StringComparison.Ordinal));

    /// <summary>
    /// Saves an app over the one with its id, or as a new one.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <param name="icon">Its icon, or <c>null</c> to keep the one it has.</param>
    /// <param name="problem">The key of a sentence saying why it was not kept, or <c>null</c>.</param>
    /// <returns>The app as it is kept, or <c>null</c> when it was not.</returns>
    public AppDefinition? Save(AppDefinition app, AppIcons? icon, out string? problem)
    {
        var kept = AppRules.Tidy(app) with { Updated = _time.GetUtcNow().UtcDateTime };
        string? found = null;
        _file.UpdateIf(file =>
        {
            kept = AppSecrets.Restore(kept, file.Apps.FirstOrDefault(a => a.Id == kept.Id), _secrets, out var refused);
            found = AppRules.Problem(kept, file.Apps) ?? refused;
            if (found is null)
            {
                // The icon goes first, so an app is never listed with a new version and an old icon.
                WriteIcon(kept.Id, icon);
                file.Apps = [.. file.Apps.Where(a => a.Id != kept.Id), kept];
            }

            return found is null;
        });

        problem = found;
        if (found is not null)
        {
            return null;
        }

        _logger.LogInformation("Saved the app {Name} at /app/{Slug}/", FormatUtilities.SanitizeForLog(kept.Name), kept.Slug);
        return kept;
    }

    /// <summary>Deletes an app and its icon.</summary>
    /// <param name="id">The app.</param>
    /// <returns><c>false</c> when there is no such app.</returns>
    public bool Delete(Guid id)
    {
        AppDefinition? gone = null;
        _file.UpdateIf(file =>
        {
            gone = file.Apps.FirstOrDefault(a => a.Id == id);
            file.Apps = file.Apps.Where(a => a.Id != id).ToList();
            return gone is not null;
        });

        if (gone is null)
        {
            return false;
        }

        // An app saved without an icon has no folder yet.
        if (Directory.Exists(_icons))
        {
            WriteIcon(gone.Id, new AppIcons(default));
        }

        _logger.LogInformation("Deleted the app {Name}", FormatUtilities.SanitizeForLog(gone.Name));
        return true;
    }

    /// <summary>Opens an app's icon.</summary>
    /// <param name="id">The app.</param>
    /// <param name="kind">Which drawing of it.</param>
    /// <returns>The PNG, the icon itself when it has no such drawing, or <c>null</c> when it has none.</returns>
    public Stream? OpenIcon(Guid id, IconKind kind = IconKind.Main) => Open(IconPath(id, kind)) ?? Open(IconPath(id));

    private static FileStream? Open(string path)
    {
        try
        {
            return File.OpenRead(path);
        }
        catch (Exception e) when (e is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    private void WriteIcon(Guid id, AppIcons? icon)
    {
        if (icon is null)
        {
            return;
        }

        Directory.CreateDirectory(_icons);
        foreach (var (kind, image) in new[] { (IconKind.Main, icon.Main), (IconKind.Apple, icon.Apple), (IconKind.Maskable, icon.Maskable) })
        {
            // A drawing the new icon does not have goes, so the icon itself is used in its place.
            if (image.IsEmpty)
            {
                File.Delete(IconPath(id, kind));
            }
            else
            {
                AtomicFile.WriteAllBytes(IconPath(id, kind), image.ToArray(), logger: _logger);
            }
        }
    }

    private string IconPath(Guid id, IconKind kind = IconKind.Main) => Path.Combine(_icons, id.ToString("N") + kind switch
    {
        IconKind.Apple => "-apple",
        IconKind.Maskable => "-maskable",
        _ => string.Empty
    } + ".png");
}
