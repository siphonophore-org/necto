using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Requests.Models;

/// <summary>
/// One of the empty search's rows, its titles as Jellyfin items.
/// </summary>
/// <param name="Key">The row's key, such as TrendingShows or UpcomingMovies.</param>
/// <param name="Title">The row's heading.</param>
/// <param name="Items">The row's titles: the start of its list, read on with Requests/Discover/{key}.</param>
/// <param name="Pending">The titles are still being read from TMDb: Requests/Discover/{key} gives them once they're in.</param>
public record DiscoverRowDto(string Key, string Title, IReadOnlyList<SearchItemDto> Items, bool Pending = false);
