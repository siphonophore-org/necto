namespace Jellyfin.Plugin.Necto.Services.CustomPages;

/// <summary>
/// What <see cref="PageCallLimiter"/> counts for a caller who is not signed in.
/// </summary>
public enum PageCallKind
{
    /// <summary>A store write or delete, counted across every store.</summary>
    StoreWrite,

    /// <summary>A record added to one store.</summary>
    StoreRecord,

    /// <summary>A call to a page's server side route.</summary>
    Route
}
