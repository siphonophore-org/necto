using System;
using System.IO;
using System.Linq;
using System.Xml;
using System.Xml.Linq;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Keeps a copy of the custom pages Necto 12.4.4 and earlier had in its settings, which this version does not serve. An
/// administrator can rebuild them as apps from it.
/// </summary>
public static class CustomPagesCopy
{
    /// <summary>
    /// Copies the pages out of the settings file, once.
    /// </summary>
    /// <param name="settings">The settings file.</param>
    /// <param name="dataPath">The server's data folder.</param>
    /// <returns>Whether a copy was written.</returns>
    public static bool Keep(string? settings, string? dataPath)
    {
        if (string.IsNullOrEmpty(dataPath) || !File.Exists(settings))
        {
            return false;
        }

        var copy = Path.Combine(dataPath, "necto", "pages", "pages.xml");
        try
        {
            if (File.Exists(copy) || XDocument.Load(settings).Root?.Elements("CustomPages").FirstOrDefault(e => e.Element("Pages")?.HasElements == true) is not { } pages)
            {
                return false;
            }

            Directory.CreateDirectory(Path.GetDirectoryName(copy)!);
            pages.Save(copy);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or XmlException)
        {
            // The plugin has to load either way.
            return false;
        }
    }
}
