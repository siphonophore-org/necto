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
        ["Bitrate"] = "MediaInfoBitrate",
        ["Blocked"] = "RequestsRequestStatusBlocked",
        ["Books"] = "Books",
        ["Cancel"] = "ButtonCancel",
        ["Chapter"] = "ChapterNameValue",
        ["Clear"] = "ButtonClear",
        ["Close"] = "ButtonClose",
        ["Collections"] = "Collections",
        ["Container"] = "MediaInfoContainer",
        ["Continue"] = "ContinueWatching",
        ["DaysLeft"] = "DayCount",
        ["Delete"] = "Delete",
        ["DeleteAll"] = "DeleteAll",
        ["Descending"] = "Descending",
        ["Details"] = "LabelDetails",
        ["Done"] = "ButtonDone",
        ["Download"] = "Download",
        ["Downloading"] = "RequestsProgressDownloadingPercent",
        ["EmptyScreen"] = "RequestsMessageNothingLeft",
        ["Episodes"] = "Episodes",
        ["ExitFullscreen"] = "ExitFullscreen",
        ["Favorites"] = "Favorites",
        ["Filters"] = "Filters",
        ["Fullscreen"] = "Fullscreen",
        ["Genre"] = "Genre",
        ["Genres"] = "Genres",
        ["InLibrary"] = "RequestsRequestStatusInLibrary",
        ["Large"] = "Large",
        ["Libraries"] = "HeaderLibraries",
        ["Loading"] = "InvitesLoading",
        ["Lyrics"] = "Lyrics",
        ["MarkPlayed"] = "MarkPlayed",
        ["MarkUnplayed"] = "MarkUnplayed",
        ["Medium"] = "AppsWeightMedium",
        ["Megabytes"] = "ProxyValueMb",
        ["Menu"] = "Menu",
        ["Message"] = "LabelMessage",
        ["MessageSent"] = "MessageSent",
        ["Minutes"] = "ValueMinutes",
        ["More"] = "ButtonMore",
        ["Movies"] = "Movies",
        ["Mute"] = "Mute",
        ["MyRequests"] = "RequestsMyRequests",
        ["Next"] = "Next",
        ["NextChapter"] = "NextChapter",
        ["NextUp"] = "NextUp",
        ["NoRequests"] = "RequestsEmpty",
        ["NoServer"] = "RequestsErrorServerUnreachable",
        ["Off"] = "Off",
        ["Open"] = "StateOpen",
        ["Other"] = "Other",
        ["PartlyInLibrary"] = "RequestsRequestStatusPartlyInLibrary",
        ["Pause"] = "ButtonPause",
        ["Pending"] = "StatePending",
        ["Picture"] = "AppsSymbolPhoto",
        ["PictureInPicture"] = "PictureInPicture",
        ["Play"] = "Play",
        ["PlaybackInfo"] = "PlaybackData",
        ["Previous"] = "Previous",
        ["PreviousChapter"] = "PreviousChapter",
        ["Quality"] = "Quality",
        ["Rejected"] = "RequestsRequestStatusRejected",
        ["Remove"] = "Remove",
        ["RemoveFavorite"] = "ScriptsOptionRemoveFavorite",
        ["Repeat"] = "Repeat",
        ["RepeatAll"] = "RepeatAll",
        ["RepeatOne"] = "RepeatOne",
        ["Request"] = "RequestsButtonRequest",
        ["RestartNeeded"] = "ScriptsTriggerPendingRestart",
        ["Resumable"] = "AppsOptionResumable",
        ["Resume"] = "ButtonResume",
        ["Retry"] = "Retry",
        ["Retrying"] = "RequestsRequestStatusRetrying",
        ["Search"] = "Search",
        ["SeasonNumber"] = "NameSeasonNumber",
        ["Seek"] = "Stolon.Seek",
        ["Send"] = "ButtonSend",
        ["SendMessage"] = "SendMessage",
        ["Settings"] = "Settings",
        ["Shows"] = "Shows",
        ["Shuffle"] = "Shuffle",
        ["SignOut"] = "ButtonSignOut",
        ["SleepMinutes"] = "StorageDurationMinutes",
        ["Small"] = "Small",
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
        ["Stop"] = "ButtonStop",
        ["StopPlaying"] = "ButtonStop",
        ["Subtitles"] = "Subtitles",
        ["Unmute"] = "Unmute",
        ["Unwatched"] = "AppsOptionUnwatched",
        ["Video"] = "Video",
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
