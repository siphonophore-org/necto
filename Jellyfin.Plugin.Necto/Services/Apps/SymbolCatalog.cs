using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// The Material icons, as paths on a 24 by 24 grid by their names.
/// </summary>
public static class SymbolCatalog
{
    private static readonly Lazy<Dictionary<string, string>> _paths = new(Read);

    /// <summary>
    /// Finds the paths of the symbols on an app's tabs and in its components, so its page never has to read them all.
    /// </summary>
    /// <param name="app">The app.</param>
    /// <returns>The paths by name, without the names that are not a Material icon.</returns>
    public static IReadOnlyDictionary<string, string> For(AppDefinition app)
        => app.Screens.Select(s => s.Symbol).Concat((app.Components ?? []).SelectMany(c => c.Pieces).Select(p => p.Symbol)).Concat(app.Screens.SelectMany(s => s.Blocks).SelectMany(OfBlock)).Distinct(StringComparer.Ordinal).Where(_paths.Value.ContainsKey).ToDictionary(s => s, s => _paths.Value[s], StringComparer.Ordinal);

    private static IEnumerable<string> OfBlock(AppBlock block)
        => [block.Row?.Symbol ?? string.Empty, .. (block.Tiles ?? []).Select(t => t.Symbol), .. (block.Actions ?? []).Select(a => a.Symbol)];

    private static Dictionary<string, string> Read()
    {
        using var file = typeof(SymbolCatalog).Assembly.GetManifestResourceStream("Jellyfin.Plugin.Necto.Web.necto_app_symbols.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string>>(file)!;
    }
}
