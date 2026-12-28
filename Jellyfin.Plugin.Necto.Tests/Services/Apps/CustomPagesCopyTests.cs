using System;
using System.IO;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// The pages an earlier version kept in the settings are copied out before a save drops them.
/// </summary>
public sealed class CustomPagesCopyTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("necto-pages-").FullName;

    /// <inheritdoc />
    public void Dispose() => Directory.Delete(_folder, true);

    private bool Keep(string xml)
    {
        var settings = Path.Combine(_folder, "settings.xml");
        File.WriteAllText(settings, xml);
        return CustomPagesCopy.Keep(settings, _folder);
    }

    private string Copy => Path.Combine(_folder, "necto", "pages", "pages.xml");

    /// <summary>
    /// True: the pages are copied whole, once.
    /// False: an upgrade loses the code somebody wrote, or a later start writes over the copy.
    /// </summary>
    [Fact]
    public void Pages_AreCopiedOnce()
    {
        const string Page = "<PluginConfiguration><CustomPages><Pages><CustomPage><Html>&lt;p&gt;{0}&lt;/p&gt;</Html></CustomPage></Pages></CustomPages></PluginConfiguration>";
        Assert.True(Keep(Page.Replace("{0}", "first", StringComparison.Ordinal)));
        Assert.False(Keep(Page.Replace("{0}", "second", StringComparison.Ordinal)));
        Assert.Contains("&lt;p&gt;first&lt;/p&gt;", File.ReadAllText(Copy), StringComparison.Ordinal);
    }

    /// <summary>
    /// True: settings without pages, damaged ones, and none at all write nothing and never throw.
    /// False: the plugin fails to load.
    /// </summary>
    /// <param name="xml">The settings.</param>
    [Theory]
    [InlineData("<PluginConfiguration><CustomPages><Pages /></CustomPages></PluginConfiguration>")]
    [InlineData("<PluginConfiguration />")]
    [InlineData("<Plugin")]
    public void NothingToKeep_WritesNothing(string xml)
    {
        Assert.False(Keep(xml));
        Assert.False(CustomPagesCopy.Keep(Path.Combine(_folder, "none.xml"), _folder));
        Assert.False(CustomPagesCopy.Keep(null, null));
        Assert.False(File.Exists(Copy));
    }
}
