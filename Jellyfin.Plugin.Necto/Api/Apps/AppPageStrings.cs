using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Apps;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Apps;

/// <summary>
/// The strings an app's page shows, by the names its script uses.
/// </summary>
public static class AppPageStrings
{
    private const string Prefix = "AppsPage";

    // The names the script uses for strings that Jellyfin or another tool already has.
    private static readonly Dictionary<string, string> _shared = new(StringComparer.Ordinal)
    {
        ["AddFavorite"] = "AddToFavorites",
        ["AirPlay"] = "AirPlay",
        ["All"] = "All",
        ["Approved"] = "StateApproved",
        ["Ascending"] = "Ascending",
        ["Audio"] = "Audio",
        ["Authors"] = "Authors",
        ["Auto"] = "Auto",
        ["Back"] = "ButtonBack",
        ["Blocked"] = "RequestsRequestStatusBlocked",
        ["Cancel"] = "ButtonCancel",
        ["Chapter"] = "ChapterNameValue",
        ["Clear"] = "ButtonClear",
        ["Close"] = "ButtonClose",
        ["Collections"] = "Collections",
        ["Continue"] = "ContinueWatching",
        ["Delete"] = "Delete",
        ["DeleteAll"] = "DeleteAll",
        ["Descending"] = "Descending",
        ["Details"] = "LabelDetails",
        ["Download"] = "Download",
        ["Downloading"] = "RequestsProgressDownloadingPercent",
        ["Downloads"] = "DownloadManager",
        ["EmptyScreen"] = "RequestsMessageNothingLeft",
        ["ExitFullscreen"] = "ExitFullscreen",
        ["Favorites"] = "Favorites",
        ["Filters"] = "Filters",
        ["Fullscreen"] = "Fullscreen",
        ["Genre"] = "Genre",
        ["Genres"] = "Genres",
        ["InLibrary"] = "RequestsRequestStatusInLibrary",
        ["Libraries"] = "HeaderLibraries",
        ["Listening"] = "HeaderContinueListening",
        ["Loading"] = "InvitesLoading",
        ["MarkPlayed"] = "MarkPlayed",
        ["MarkUnplayed"] = "MarkUnplayed",
        ["Megabytes"] = "ProxyValueMb",
        ["Minutes"] = "ValueMinutes",
        ["Mute"] = "Mute",
        ["MyRequests"] = "RequestsMyRequests",
        ["Next"] = "Next",
        ["NextChapter"] = "NextChapter",
        ["NextUp"] = "NextUp",
        ["NoRequests"] = "RequestsEmpty",
        ["NoServer"] = "RequestsErrorServerUnreachable",
        ["Off"] = "Off",
        ["Open"] = "StateOpen",
        ["PartlyInLibrary"] = "RequestsRequestStatusPartlyInLibrary",
        ["Pause"] = "ButtonPause",
        ["Pending"] = "StatePending",
        ["PictureInPicture"] = "PictureInPicture",
        ["Play"] = "Play",
        ["Played"] = "Played",
        ["Previous"] = "Previous",
        ["PreviousChapter"] = "PreviousChapter",
        ["Quality"] = "Quality",
        ["ReadBy"] = "PagesTagRead",
        ["Rejected"] = "RequestsRequestStatusRejected",
        ["RemoveFavorite"] = "ScriptsOptionRemoveFavorite",
        ["Request"] = "RequestsButtonRequest",
        ["Resume"] = "ButtonResume",
        ["Retry"] = "Retry",
        ["Retrying"] = "RequestsRequestStatusRetrying",
        ["Search"] = "Search",
        ["SeasonNumber"] = "NameSeasonNumber",
        ["Seek"] = "Stolon.Seek",
        ["Settings"] = "Settings",
        ["Shuffle"] = "Shuffle",
        ["SignOut"] = "ButtonSignOut",
        ["SleepMinutes"] = "StorageDurationMinutes",
        ["Songs"] = "Songs",
        ["SortBy"] = "LabelSortBy",
        ["SortCommunityRating"] = "CommunityRating",
        ["SortDateCreated"] = "DateAdded",
        ["SortDatePlayed"] = "DatePlayed",
        ["SortPlayCount"] = "PlayCount",
        ["SortPremiereDate"] = "ReleaseDate",
        ["SortRuntime"] = "Runtime",
        ["SortTitle"] = "Name",
        ["Speed"] = "PlaybackRate",
        ["StopPlaying"] = "ButtonStop",
        ["Subtitles"] = "Subtitles",
        ["Unmute"] = "Unmute",
        ["Unplayed"] = "Unplayed",
        ["Watched"] = "Watched",
    };

    /// <summary>
    /// Reads the page's strings in a language.
    /// </summary>
    /// <param name="language">The reader's language.</param>
    /// <returns>The strings by the script's names.</returns>
    public static IReadOnlyDictionary<string, string> For(string? language)
        => StolonTranslations.For(language)
            .Where(s => s.Key.StartsWith(Prefix, StringComparison.Ordinal))
            .Select(s => KeyValuePair.Create(s.Key[Prefix.Length..], s.Value))
            .Concat(_shared.Select(s => KeyValuePair.Create(s.Key, StolonTranslations.Get(s.Value, language))))
            .ToDictionary(StringComparer.Ordinal);
}
