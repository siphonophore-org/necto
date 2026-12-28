using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.Necto.Api.Apps;
using Jellyfin.Plugin.Necto.Services.Apps;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Apps;

public class AppPageTests
{
    private static string Read(string name)
    {
        using var reader = new StreamReader(typeof(Plugin).Assembly.GetManifestResourceStream("Jellyfin.Plugin.Necto.Web." + name)!);
        return reader.ReadToEnd();
    }

    private static List<string> Table(string script, string name)
        => Regex.Matches(Regex.Match(script, "const " + name + @" = \{(.*?)\};", RegexOptions.Singleline).Groups[1].Value, @"(\w+): '").Select(m => m.Groups[1].Value).ToList();

    [Fact]
    public void EveryStringTheAppShowsExists()
    {
        var strings = AppPageStrings.For("en-us");
        var script = string.Concat(new[] { "page", "items", "blocks", "requests", "core", "player", "downloads", "poster", "buttons" }.Select(f => Read("necto_app_" + f + ".js")));
        var used = Regex.Matches(script, @"\bt\(([^;\n]*)").SelectMany(m => Regex.Matches(m.Value, @"'([A-Z][A-Za-z]+)'")).Select(m => m.Groups[1].Value)
            .Where(k => !Enum.TryParse<BlockType>(k, out _) || strings.ContainsKey(k)).Except(["Episode", "QuotaExceededError"]).Distinct().ToList();
        Assert.True(used.Count > 20);
        Assert.DoesNotContain(used, k => !strings.ContainsKey(k));
        Assert.DoesNotContain(strings.Keys, k => !script.Contains("'" + k + "'", StringComparison.Ordinal));
    }

    [Fact]
    public void EveryStringTheBuilderShowsExists()
    {
        var known = StolonTranslations.For("en-us");
        var apps = Read("necto_apps_model.js");
        var text = string.Concat(new[] { "necto_apps.html", "necto_apps_sections.js", "necto_apps_style.js", "necto_apps.js" }.Select(Read)) + apps;
        var keys = Regex.Matches(text, @"data-str[a-z-]*=""([^""]+)""|\b(?:tr|format)\('([^']+)'[,)]|name: '([A-Z]\w+)', icon").Select(m => m.Groups.Cast<Group>().Skip(1).First(g => g.Success).Value)
            .Concat(new[] { "ITEM_TYPES", "SORTS", "SHAPES", "WATCHED", "FEEDS", "TEMPLATES", "BUTTONS", "LOOKS", "STYLES", "BROWSE", "REQUESTS", "PIECE_SIZES", "TARGETS", "LAYOUTS", "ALIGNS", "GROUNDS", "PIECE_BLOCKS" }.SelectMany(name => Regex.Matches(Regex.Match(apps, "const " + name + @" = \{(.*?)\};", RegexOptions.Singleline).Groups[1].Value, @": '(\w+)'").Select(m => m.Groups[1].Value)))
            .Concat(Regex.Matches(Regex.Match(Read("necto_app_icons.js"), @"SYMBOLS = \{(.*?)\};", RegexOptions.Singleline).Groups[1].Value, @"^\s+(\w)(\w+):", RegexOptions.Multiline).Select(m => "AppsSymbol" + char.ToUpperInvariant(m.Groups[1].Value[0]) + m.Groups[2].Value))
            .Distinct().ToList();
        Assert.True(keys.Count > 100);
        Assert.DoesNotContain(keys, k => !known.ContainsKey(k));
    }

    [Fact]
    public void TheBuilderOffersWhatTheServerKeeps()
    {
        var script = Read("necto_apps_model.js");
        Assert.Equal(AppRules.ItemTypes, Table(script, "ITEM_TYPES"));
        Assert.Equal(Enum.GetNames<BlockSort>(), Table(script, "SORTS"));
        Assert.Equal(Enum.GetNames<CardShape>(), Table(script, "SHAPES"));
        Assert.Equal(Enum.GetNames<WatchedFilter>(), Table(script, "WATCHED"));
        Assert.Equal(Enum.GetNames<ContinueFeed>(), Table(script, "FEEDS"));
        Assert.Equal(Enum.GetNames<ButtonKind>(), Table(script, "BUTTONS"));
        Assert.Equal(Enum.GetNames<ButtonLook>(), Table(script, "LOOKS"));
        Assert.Equal(Enum.GetNames<ButtonStyle>(), Table(script, "STYLES"));
        Assert.Equal(
            AppRules.Buttons.Select(b => (b.Button.ToString(), b.Narrow.ToString(), b.Wide.ToString(), b.Style.ToString())),
            Regex.Matches(script, @"(\w+): \['(\w+)', '(\w+)', '(Primary|Secondary|Plain)'\]").Select(m => (m.Groups[1].Value, m.Groups[2].Value, m.Groups[3].Value, m.Groups[4].Value)));
        Assert.Equal(Enum.GetNames<BlockType>().Order(), Regex.Matches(script, @"\{ type: '(\w+)'").Select(m => m.Groups[1].Value).Order());
        Assert.Equal(Enum.GetNames<BrowseKind>(), Table(script, "BROWSE"));
        Assert.Equal(Enum.GetNames<RequestsShow>(), Table(script, "REQUESTS"));
        Assert.Equal(Enum.GetNames<PieceSize>().Order(), Table(script, "PIECE_SIZES").Order());
        Assert.Equal(Enum.GetNames<PieceTarget>(), Table(script, "TARGETS"));
        Assert.Equal(Enum.GetNames<PieceLayout>(), Table(script, "LAYOUTS"));
        Assert.Equal(Enum.GetNames<PieceBackground>(), Table(script, "GROUNDS"));
        Assert.All(Enum.GetNames<PieceKind>(), kind => Assert.Matches(@"\b" + kind + @": \['", script));
        Assert.Contains("const MOST_COMPONENTS = " + AppRules.MostComponents, script, StringComparison.Ordinal);
        Assert.Contains("const MOST_PIECES = " + AppRules.MostPieces, script, StringComparison.Ordinal);
        Assert.Contains("const MOST_SCREENS = " + AppRules.MostScreens, script, StringComparison.Ordinal);
        Assert.Contains("const MOST_BLOCKS = " + AppRules.MostBlocks, script, StringComparison.Ordinal);
        Assert.Contains("const MOST_ITEMS = " + AppRules.MostItems, script, StringComparison.Ordinal);
    }

    [Fact]
    public void AnAppReadsOnlyTheMaterialIconsItUses()
    {
        var found = SymbolCatalog.For(new AppDefinition
        {
            Screens = [new AppScreen { Symbol = "rocket_launch" }, new AppScreen { Symbol = "no_such_icon" }, new AppScreen()],
            Components = [new AppComponent { Pieces = [new AppPiece { Symbol = "anchor" }, new AppPiece()] }]
        });
        Assert.StartsWith("M", Assert.Single(found, s => s.Key == "rocket_launch").Value, StringComparison.Ordinal);
        Assert.Contains("anchor", found.Keys);
        Assert.Equal(2, found.Count);
    }

    [Fact]
    public void ButtonsAreListedOnceInTheirOrder()
    {
        var own = new AppButton(ButtonKind.Download, ButtonLook.Text, ButtonLook.Icon, ButtonStyle.Plain);
        var kept = AppRules.Tidy([own, own with { Narrow = ButtonLook.Icon }, null!, new AppButton(ButtonKind.Play, ButtonLook.Both, (ButtonLook)9, ButtonStyle.Plain)]);
        Assert.Equal(Enum.GetValues<ButtonKind>(), kept.Select(b => b.Button));
        Assert.Contains(own, kept);
        Assert.Contains(AppRules.Buttons[0], kept);
        Assert.Equal(AppRules.Buttons, AppRules.Tidy((IReadOnlyList<AppButton>?)null));
    }

    [Fact]
    public void EveryRegisteredPageIsBuiltIn()
    {
        var plugin = (Plugin)System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(Plugin));
        var pages = plugin.GetPages().ToList();
        Assert.True(pages.Count > 9);
        Assert.Empty(pages.Where(p => typeof(Plugin).Assembly.GetManifestResourceInfo(p.EmbeddedResourcePath) is null).Select(p => p.Name));
    }
}
