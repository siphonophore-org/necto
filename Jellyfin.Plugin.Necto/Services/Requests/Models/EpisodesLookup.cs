namespace Jellyfin.Plugin.Necto.Services.Requests.Models;

/// <summary>
/// A season of a show to list the episodes of: the show by its ids, title and year, and the season's number.
/// </summary>
public class EpisodesLookup : SeriesLookup
{
    /// <summary>Gets or sets the season's number.</summary>
    public int Season { get; set; }
}
