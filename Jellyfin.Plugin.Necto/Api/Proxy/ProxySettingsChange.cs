using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Proxy;

namespace Jellyfin.Plugin.Necto.Api.Proxy;

/// <summary>
/// The proxy's settings as the Settings page saves them, with the block list and country list it loaded. A list sent
/// with the list it was edited from changes only what the page changed, so an address blocked or a country let
/// through on the Visitors tab since stays.
/// </summary>
public sealed class ProxySettingsChange : ProxySettings
{
    /// <summary>Gets or sets the block list the page loaded, or <c>null</c> to save the block list as sent.</summary>
    public List<string>? LoadedBlockedAddresses { get; set; }

    /// <summary>Gets or sets the country list the page loaded, or <c>null</c> to save the country list as sent.</summary>
    public List<string>? LoadedCountries { get; set; }

    /// <summary>
    /// Builds the settings to save: these, with the stored routes, and each list merged with the stored one.
    /// </summary>
    /// <param name="stored">The settings in effect.</param>
    /// <returns>The settings to save.</returns>
    public ProxySettings MergedWith(ProxySettings stored)
    {
        ArgumentNullException.ThrowIfNull(stored);
        var merged = new ProxySettings
        {
            Enabled = Enabled,
            AcceptTerms = AcceptTerms,
            Routes = stored.Routes,
            Advanced = Advanced ?? new ProxyAdvancedSettings(),
            Visitors = Visitors ?? new VisitorSettings(),
            DismissedLocalSource = stored.DismissedLocalSource
        };
        var kept = stored.Advanced ?? new ProxyAdvancedSettings();
        merged.Advanced.BlockedAddresses = MergeList(kept.BlockedAddresses, LoadedBlockedAddresses, merged.Advanced.BlockedAddresses);
        merged.Advanced.Countries = MergeList(kept.Countries, LoadedCountries, merged.Advanced.Countries);
        return merged;
    }

    /// <summary>
    /// Merges a list the page edited into the stored one. The entries the page removed go, the ones it added join,
    /// and every other stored entry stays, wherever it came from.
    /// </summary>
    /// <param name="stored">The list in effect.</param>
    /// <param name="loaded">The list the page loaded, or <c>null</c> to take the sent list as it is.</param>
    /// <param name="sent">The list the page sent.</param>
    /// <returns>The list to save.</returns>
    internal static List<string> MergeList(List<string>? stored, List<string>? loaded, List<string>? sent)
    {
        var mine = Clean(sent);
        if (loaded is null)
        {
            return mine;
        }

        var before = Clean(loaded);
        var comparer = StringComparer.OrdinalIgnoreCase;
        var removed = before.Except(mine, comparer).ToHashSet(comparer);
        var kept = Clean(stored).Where(e => !removed.Contains(e)).ToList();
        var added = mine.Except(before, comparer).Where(e => !kept.Contains(e, comparer));
        return kept.Concat(added).ToList();
    }

    // Trims each entry and drops the empty ones.
    private static List<string> Clean(List<string>? values)
        => (values ?? new List<string>()).Select(v => (v ?? string.Empty).Trim()).Where(v => v.Length > 0).ToList();
}
