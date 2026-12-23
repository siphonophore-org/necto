using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Requests.Models;

/// <summary>
/// A row of the empty search: one of TMDb's trending or upcoming lists, the start of it, its titles marked for the
/// viewer as search results are.
/// </summary>
public class DiscoverRow
{
    /// <summary>Gets or sets the row's key, such as TrendingShows or UpcomingMovies.</summary>
    public string Key { get; set; } = string.Empty;

    /// <summary>Gets or sets the row's heading, such as Trending Movies.</summary>
    public string Title { get; set; } = string.Empty;

    /// <summary>Gets or sets the row's titles, in order.</summary>
    public List<SearchResult> Items { get; set; } = new();

    /// <summary>Gets or sets a value indicating whether the row's titles are still being read, so its list gives them.</summary>
    public bool Pending { get; set; }
}
