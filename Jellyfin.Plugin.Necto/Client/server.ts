// server.ts
// Every call the apps and the Apps tool make to the server, through Jellyfin's TypeScript SDK. The pages load it bundled as necto_app_server.js.

import { Api } from '@jellyfin/sdk/lib/api';
import type { LibraryApiGetItemsRequest, LibraryApiGetResumeItemsRequest } from '@jellyfin/sdk/lib/generated-client/api/library-api';
import type { SessionApiGetSessionsRequest } from '@jellyfin/sdk/lib/generated-client/api/session-api';
import type { ShowApiGetEpisodesRequest, ShowApiGetNextUpRequest, ShowApiGetUpcomingEpisodesRequest } from '@jellyfin/sdk/lib/generated-client/api/show-api';
import type { SystemApiGetLogEntriesRequest } from '@jellyfin/sdk/lib/generated-client/api/system-api';
import type { FilterApiGetQueryFiltersRequest } from '@jellyfin/sdk/lib/generated-client/api/filter-api';
import type { BaseItemDto, MessageCommand, PlaybackInfoDto, PlaybackProgressInfo, PlaybackStartInfo, PlaybackStopInfo, PlaystateCommand, UpdateUserItemDataDto } from '@jellyfin/sdk/lib/generated-client/models';
import { getAudioApi } from '@jellyfin/sdk/lib/utils/api/audio-api';
import { getFilterApi } from '@jellyfin/sdk/lib/utils/api/filter-api';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getLibraryStructureApi } from '@jellyfin/sdk/lib/utils/api/library-structure-api';
import { getLyricApi } from '@jellyfin/sdk/lib/utils/api/lyric-api';
import { getMediaInfoApi } from '@jellyfin/sdk/lib/utils/api/media-info-api';
import { getMediaSegmentApi } from '@jellyfin/sdk/lib/utils/api/media-segment-api';
import { getPlaylistApi } from '@jellyfin/sdk/lib/utils/api/playlist-api';
import { getScheduledTaskApi } from '@jellyfin/sdk/lib/utils/api/scheduled-task-api';
import { getSessionApi } from '@jellyfin/sdk/lib/utils/api/session-api';
import { getShowApi } from '@jellyfin/sdk/lib/utils/api/show-api';
import { getSystemApi } from '@jellyfin/sdk/lib/utils/api/system-api';
import { getUserApi } from '@jellyfin/sdk/lib/utils/api/user-api';
import { getUserViewApi } from '@jellyfin/sdk/lib/utils/api/user-view-api';
import { getUserDataApi } from '@jellyfin/sdk/lib/utils/api/user-data-api';
import { getVideoApi } from '@jellyfin/sdk/lib/utils/api/video-api';
import axios, { AxiosHeaders, isAxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios';

const PATIENCE = 15000;
// Jellyfin takes subtitles out of a film before it sends them.
const LONG_PATIENCE = 120000;

// HttpError
// A refusal from the server, with its reason when Necto gave one. Anything else a call throws means the server is out of reach.
export class HttpError extends Error {
    readonly status: number;

    constructor(status: number, reason?: unknown) {
        super(typeof reason === 'string' ? reason : 'HTTP ' + status);
        this.status = status;
    }
}

export interface Connection {
    /** The server's address. */
    root: string;
    /** The sign-in, left out for the calls anyone may make. */
    token?: string;
    /** The user who is signed in. */
    userId?: string;
    /** What the server lists the sign-in as, left out for a sign-in that belongs to another client. */
    client?: { name: string; version: string; device: string; deviceId: string };
    /** Runs when the server no longer takes the sign-in. */
    refused?: () => void;
}

// connect
// Opens a connection to the server as one user.
//
// Inputs
// connection [Connection]: The server, the sign-in, and what to do once it is refused.
//
// Output
// [object]: The calls, each of which answers with what the server sent.
export function connect({ root, token, userId, client, refused }: Connection) {
    const http = axios.create({ adapter: 'fetch', timeout: PATIENCE });
    // The names of a client and a device rename the sign-in they are sent with, so a sign-in that belongs to the web client sends its token alone.
    http.interceptors.request.use(config => {
        config.headers = AxiosHeaders.from(config.headers);
        if (token && client) config.headers.set('Authorization', api.authorizationHeader);
        else if (token) config.headers.set('Authorization', 'MediaBrowser Token="' + token + '"');
        else config.headers.delete('Authorization');
        return config;
    });
    http.interceptors.response.use(undefined, error => {
        const status = isAxiosError(error) ? error.response?.status : undefined;
        if (status === undefined) throw error;
        if (status === 401) refused?.();
        throw new HttpError(status, isAxiosError(error) && (error.response?.data?.error || error.response?.data?.Error));
    });
    const api = new Api(root, { name: client?.name ?? 'Necto', version: client?.version ?? '1' }, { name: client?.device ?? 'Necto', id: client?.deviceId ?? 'necto' }, token, http);
    const data = async <T>(answer: Promise<AxiosResponse<T>>): Promise<T> => (await answer).data;
    const inside = async (answer: Promise<AxiosResponse<{ Items?: BaseItemDto[] | null }>>): Promise<BaseItemDto[]> => (await answer).data.Items || [];
    // What is told while the page closes still arrives.
    const last = { fetchOptions: { keepalive: true } } as AxiosRequestConfig;
    const address = (path: string, params?: object) => api.getUri('/' + path, params);

    return {
        publicInfo: () => data(getSystemApi(api).getPublicSystemInfo()),
        me: () => data(getUserApi(api).getCurrentUser()),
        signOut: () => data(getSessionApi(api).reportSessionEnded()),

        items: (request: LibraryApiGetItemsRequest) => data(getLibraryApi(api).getItems({ userId, ...request })),
        item: (itemId: string) => data(getLibraryApi(api).getItem({ itemId, userId })),
        similar: (itemId: string, limit: number) => inside(getLibraryApi(api).getSimilarItems({ itemId, userId, limit, fields: ['PrimaryImageAspectRatio'] })),
        views: () => inside(getUserViewApi(api).getUserViews({ userId })),
        resumable: (request: LibraryApiGetResumeItemsRequest) => inside(getLibraryApi(api).getResumeItems({ userId, mediaTypes: ['Video'], ...request })),
        nextUp: (request: ShowApiGetNextUpRequest) => inside(getShowApi(api).getNextUp({ userId, ...request })),
        upcoming: (request: ShowApiGetUpcomingEpisodesRequest) => inside(getShowApi(api).getUpcomingEpisodes({ userId, ...request })),
        seasons: (seriesId: string) => inside(getShowApi(api).getSeasons({ seriesId, userId })),
        episodes: (request: ShowApiGetEpisodesRequest) => inside(getShowApi(api).getEpisodes({ userId, ...request })),
        playlist: (playlistId: string) => inside(getPlaylistApi(api).getPlaylistItems({ playlistId, userId })),
        parts: (itemId: string) => inside(getVideoApi(api).getAdditionalPart({ itemId, userId })),
        filters: (request: FilterApiGetQueryFiltersRequest) => data(getFilterApi(api).getQueryFilters({ userId, ...request })),
        libraries: () => data(getLibraryStructureApi(api).getVirtualFolders()),

        segments: async (itemId: string) => (await getMediaSegmentApi(api).getItemSegments({ itemId })).data.Items || [],
        lyrics: async (itemId: string) => (await getLyricApi(api).getLyrics({ itemId })).data.Lyrics || [],

        sessions: (request: SessionApiGetSessionsRequest) => data(getSessionApi(api).getSessions(request)),
        control: (sessionId: string, command: PlaystateCommand) => data(getSessionApi(api).sendPlaystateCommand({ sessionId, command })),
        message: (sessionId: string, messageCommand: MessageCommand) => data(getSessionApi(api).sendMessageCommand({ sessionId, messageCommand })),
        systemInfo: () => data(getSystemApi(api).getSystemInfo()),
        storage: () => data(getSystemApi(api).getSystemStorage()),
        counts: () => data(getLibraryApi(api).getItemCounts({ userId })),
        activity: (request: SystemApiGetLogEntriesRequest) => data(getSystemApi(api).getLogEntries(request)),
        tasks: () => data(getScheduledTaskApi(api).getTasks({ isHidden: false })),
        startTask: (taskId: string) => data(getScheduledTaskApi(api).startTask({ taskId })),
        stopTask: (taskId: string) => data(getScheduledTaskApi(api).stopTask({ taskId })),

        setFavorite: (itemId: string, on: boolean) => data(on ? getUserDataApi(api).markFavoriteItem({ itemId, userId }) : getUserDataApi(api).unmarkFavoriteItem({ itemId, userId })),
        setPlayed: (itemId: string, on: boolean) => data(on ? getUserDataApi(api).markPlayedItem({ itemId, userId }) : getUserDataApi(api).markUnplayedItem({ itemId, userId })),
        userData: (itemId: string) => data(getUserDataApi(api).getItemUserData({ itemId, userId })),
        saveUserData: (itemId: string, updateUserItemDataDto: UpdateUserItemDataDto) => data(getUserDataApi(api).updateItemUserData({ itemId, userId, updateUserItemDataDto }, last)),

        playbackInfo: (itemId: string, playbackInfoDto: PlaybackInfoDto) => data(getMediaInfoApi(api).getPostedPlaybackInfo({ itemId, userId, playbackInfoDto })),
        started: (playbackStartInfo: PlaybackStartInfo) => data(getSessionApi(api).reportPlaybackStart({ playbackStartInfo }, last)),
        progress: (playbackProgressInfo: PlaybackProgressInfo) => data(getSessionApi(api).reportPlaybackProgress({ playbackProgressInfo }, last)),
        stopped: (playbackStopInfo: PlaybackStopInfo) => data(getSessionApi(api).reportPlaybackStopped({ playbackStopInfo }, last)),

        // fileInfo
        // Reads the size and the type of an item's own file, without starting a download.
        fileInfo: async (itemId: string, kind: 'Audio' | 'Video', signal?: AbortSignal) => {
            const request = { itemId, _static: true, mediaSourceId: itemId };
            const { headers } = await (kind === 'Audio' ? getAudioApi(api).headAudioStream(request, { signal }) : getVideoApi(api).headVideoStream(request, { signal }));
            return { size: Number(headers['content-length']), type: String(headers['content-type'] || '') };
        },
        // openDownload
        // Opens an item's own file through Jellyfin's download, from a byte to its end. Jellyfin notes each one in its activity, so a file is read in one go.
        openDownload: async (itemId: string, start: number, signal: AbortSignal) => {
            const answer = await getLibraryApi(api).getDownload({ itemId }, { signal, timeout: 0, responseType: 'stream', headers: start ? { Range: 'bytes=' + start + '-' } : {} });
            return { body: answer.data as unknown as ReadableStream<Uint8Array>, partial: answer.status === 206 };
        },
        // readFile
        // Reads a part of an item's own file, from a byte up to another. Reading is not a download, so everyone who may open the item may do it.
        readFile: async (itemId: string, start: number, end: number, signal?: AbortSignal) => {
            const answer = await getLibraryApi(api).getFile({ itemId }, { signal, timeout: LONG_PATIENCE, responseType: 'arraybuffer', headers: { Range: 'bytes=' + start + '-' + (end - 1) } });
            const bytes = new Uint8Array(answer.data as unknown as ArrayBuffer);
            const total = Number(/\/(\d+)$/.exec(String(answer.headers['content-range'] || ''))?.[1]);
            return { bytes, total: total || bytes.length, partial: answer.status === 206 && total > 0 };
        },
        // openConverted
        // Opens a copy Jellyfin makes for this device while it is read, from the address it gave for it. Its size is not known before its end.
        openConverted: async (path: string, signal: AbortSignal) => {
            const answer = await http.get(address(path.replace(/^\//, '')), { signal, timeout: 0, responseType: 'stream' });
            return { body: answer.data as unknown as ReadableStream<Uint8Array>, partial: false };
        },
        // text
        // Reads a text file, such as subtitles, from the address Jellyfin gave for it.
        text: (path: string, signal?: AbortSignal) => data(http.get<string>(address(path), { responseType: 'text', timeout: LONG_PATIENCE, signal })),
        // own
        // Calls one of Necto's own addresses, which Jellyfin's SDK does not know, over the same connection.
        own: <T>(path: string, options?: AxiosRequestConfig) => data(http.request<T>({ url: address(path), ...options })),
        last,

        // address
        // Writes the full address of something on the server, such as an image.
        address,
        // mediaAddress
        // Writes the address a player reads an item from. A player sends no headers, so the address carries the sign-in.
        mediaAddress: (path: string, params?: object) => address(path, { ...params, ApiKey: token })
    };
}
