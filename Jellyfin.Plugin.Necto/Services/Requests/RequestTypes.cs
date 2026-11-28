using Jellyfin.Plugin.Necto.Services.Requests.Models;

namespace Jellyfin.Plugin.Necto.Services.Requests;

/// <summary>
/// What each type of request is sent to, and how the music types are told apart from movies and shows.
/// </summary>
public static class RequestTypes
{
    /// <summary>Gets every type that can be requested, in the order search lists them.</summary>
    public static readonly RequestType[] All = { RequestType.Movie, RequestType.Series, RequestType.Music, RequestType.Album };

    /// <summary>Gets whether a type is music, an artist or an album, which Lidarr takes.</summary>
    /// <param name="type">The type.</param>
    /// <returns>True for an artist or an album.</returns>
    public static bool IsMusic(RequestType type) => type is RequestType.Music or RequestType.Album;

    /// <summary>Gets the type of server a type is sent to: Lidarr, set up as music, for albums too.</summary>
    /// <param name="type">The type.</param>
    /// <returns>The server's type.</returns>
    public static RequestType ServerOf(RequestType type) => type == RequestType.Album ? RequestType.Music : type;
}
