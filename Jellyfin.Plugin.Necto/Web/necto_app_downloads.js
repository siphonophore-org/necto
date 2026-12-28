// necto_app_downloads.js
// What is kept on the device: downloaded films, music, and books, and what was watched while the server was out of reach.

import { HttpError, readJson, server, session, size, t, tell, toast } from './core.js?v={{VERSION}}';
import { trackNames } from './media.js?v={{VERSION}}';

const CHUNK = 8 * 1024 * 1024;
const PATIENCE = 120000;

// saved
// Every download by the id of its film, album, song, or book, whether finished or not.
export let saved = new Map();

let database = null;
let running = null;
let waiting = [];
let keepsBlobs = true;
// The addresses of downloaded files and covers, made once and used until the download is deleted.
const files = new Map();
const covers = new Map();

export const fileOf = id => files.get(id) || null;
export const isRunning = id => running?.id === id;
export const isWaiting = id => waiting.some(job => job.id === id);
export const percentOf = record => (record.total ? Math.min(Math.floor(record.bytes / record.total * 100), 99) : 0);

// coverOf
// Finds the cover a download keeps, or null.
export function coverOf(id) {
    const { cover } = saved.get(id) || {};
    if (cover && !covers.has(id)) covers.set(id, URL.createObjectURL(new Blob([cover])));
    return covers.get(id) || null;
}

// ---- Storage

// openDatabase
// Opens the database that holds the downloads, and makes it the first time.
function openDatabase(name) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => ['saved', 'chunks'].forEach(store => request.result.createObjectStore(store));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// store
// Runs one step on a store and answers once it is safely written.
function store(name, mode, step) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(name, mode);
        const request = step(transaction.objectStore(name));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = transaction.onerror = () => reject(transaction.error || request.error);
    });
}

// probe
// Learns whether the browser keeps blobs, which stay on the disk until they play. Safari refuses them in a private window, where the bytes are kept instead.
async function probe() {
    try {
        await store('chunks', 'readwrite', s => s.put(new Blob(['1']), 'probe'));
        keepsBlobs = true;
    } catch {
        keepsBlobs = false;
    }
    await store('chunks', 'readwrite', s => s.delete('probe'));
}

const fit = blob => (keepsBlobs ? blob : blob.arrayBuffer());

const chunkRange = id => IDBKeyRange.bound(id + '/', id + '/\uffff');
const chunkKey = (id, index) => id + '/' + String(index).padStart(6, '0');
const keep = record => store('saved', 'readwrite', s => s.put(record, record.id));

// openDownloads
// Reads what this viewer downloaded. A browser that keeps nothing, such as a private window, has no downloads.
export async function openDownloads() {
    try {
        database?.close();
        database = await openDatabase('necto-app-downloads-' + session.userId);
        await probe();
        saved = new Map((await store('saved', 'readonly', s => s.getAll())).map(record => [record.id, record]));
    } catch {
        database = null;
        saved = new Map();
    }
    tell('downloads');
}

// openFiles
// Reads a finished download's files, so they play at once. It runs before a tap on Play, since a phone only starts sound inside the tap.
export async function openFiles(id) {
    const record = saved.get(id);
    if (!record?.complete) return;
    for (const file of record.files) {
        if (files.has(file.id)) continue;
        const chunks = await store('chunks', 'readonly', s => s.getAll(chunkRange(file.id)));
        if (chunks.length) files.set(file.id, URL.createObjectURL(new Blob(chunks, { type: file.type })));
    }
}

// clearDevice
// Deletes everything this viewer keeps on the device.
export async function clearDevice() {
    waiting = [];
    running?.abort.abort();
    localStorage.removeItem(marksKey());
    if (!database) return;
    const { name } = database;
    database.close();
    database = null;
    await new Promise(resolve => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = request.onerror = request.onblocked = resolve;
    });
}

// ---- Downloading

// download
// Puts downloads in line, and starts on the first.
//
// Inputs
// jobs [Array<object>]: Records to download: id, kind, item, work, image, subtitles, and files, each with its id.
export function download(jobs) {
    if (!database) {
        toast(t('NoRoom'));
        return;
    }
    waiting.push(...jobs.filter(job => !isRunning(job.id) && !isWaiting(job.id) && !saved.get(job.id)?.complete));
    tell('downloads');
    if (!running) work();
}

export const resumeDownload = id => download([saved.get(id)]);

// work
// Downloads what is waiting, one at a time.
async function work() {
    navigator.storage?.persist?.();
    let lock = null;
    while (waiting.length) {
        const job = waiting.shift();
        const abort = new AbortController();
        running = { id: job.id, abort };
        const record = saved.get(job.id) || { cover: null, bytes: 0, total: 0, complete: false, ...job };
        saved.set(job.id, record);
        tell('downloads');
        // The screen stays on, since a phone stops an app it puts away. The lock is lost whenever the app is left, so each download takes a new one.
        if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen').catch(() => null);
        try {
            await fetchRecord(record, abort.signal);
        } catch (error) {
            if (!abort.signal.aborted) {
                waiting = [];
                toast(t(error.name === 'QuotaExceededError' ? 'NoRoom' : 'DownloadFailed'));
            }
        }
        running = null;
        tell('downloads');
    }
    lock?.release().catch(() => undefined);
}

// fetchRecord
// Saves a download piece by piece, and continues with the first piece it does not have.
async function fetchRecord(record, signal) {
    // A download deleted meanwhile must not be written again.
    const keepIt = () => {
        signal.throwIfAborted();
        return keep(record);
    };
    if (!record.cover && record.image) record.cover = await server.own(record.image, { responseType: 'blob', signal }).then(fit).catch(() => null);
    for (const subtitle of record.subtitles || []) {
        subtitle.text ??= await server.text(subtitle.path, signal);
    }
    for (const file of record.files) {
        if (!file.size) Object.assign(file, await server.fileInfo(file.id, record.kind === 'film' ? 'Video' : 'Audio', signal));
    }
    record.total = record.files.reduce((sum, file) => sum + file.size, 0);
    const room = await navigator.storage?.estimate?.();
    if (room?.quota && room.quota - room.usage < record.total - record.bytes) throw new DOMException('', 'QuotaExceededError');
    await keepIt();
    let bytes = 0;
    const put = async (file, index, blob) => {
        signal.throwIfAborted();
        const kept = await fit(blob);
        await store('chunks', 'readwrite', s => s.put(kept, chunkKey(file.id, index)));
    };
    const moved = async count => {
        signal.throwIfAborted();
        bytes += count;
        record.bytes = bytes;
        await keepIt();
        tell('downloads');
    };
    for (const file of record.files) await fetchFile(file, signal, put, moved);
    signal.throwIfAborted();
    record.complete = true;
    await keepIt();
}

// fetchFile
// Saves the original file through Jellyfin's own download, from the first piece that is not here yet.
async function fetchFile(file, signal, put, moved) {
    const have = new Set(await store('chunks', 'readonly', s => s.getAllKeys(chunkRange(file.id))));
    let index = 0;
    for (; index * CHUNK < file.size && have.has(chunkKey(file.id, index)); index++) await moved(Math.min(CHUNK, file.size - index * CHUNK));
    const start = index * CHUNK;
    if (start >= file.size) return;
    const abort = new AbortController();
    const stop = () => abort.abort();
    signal.addEventListener('abort', stop);
    let timer = setTimeout(stop, PATIENCE);
    try {
        const { body, partial } = await server.openDownload(file.id, start, abort.signal);
        // Without ranges the whole file would follow the pieces that are here.
        if (start && !partial) throw new Error('The server sent no range.');
        const reader = body.getReader();
        let [parts, held, total] = [[], 0, start];
        for (;;) {
            const { done, value } = await reader.read();
            clearTimeout(timer);
            if (value) {
                parts.push(value);
                held += value.length;
            }
            while (held >= CHUNK || (done && held)) {
                const all = new Blob(parts);
                const piece = all.slice(0, CHUNK);
                await put(file, index++, piece);
                await moved(piece.size);
                total += piece.size;
                held -= piece.size;
                parts = held ? [all.slice(CHUNK)] : [];
            }
            if (done) break;
            timer = setTimeout(stop, PATIENCE);
        }
        if (total !== file.size) throw new Error('The file was cut off.');
    } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        abort.abort();
    }
}

// deleteAll
// Deletes every download and stops what waits.
export async function deleteAll() {
    waiting = [];
    for (const id of [...saved.keys()]) await deleteDownload(id);
}

// deleteDownload
// Deletes a download with its files and its cover.
export async function deleteDownload(id) {
    waiting = waiting.filter(job => job.id !== id);
    if (running?.id === id) running.abort.abort();
    const record = saved.get(id);
    saved.delete(id);
    if (covers.has(id)) URL.revokeObjectURL(covers.get(id));
    covers.delete(id);
    // A song can be in an album and in a playlist, and its file stays while either is kept.
    const shared = new Set([...saved.values()].flatMap(other => other.files.map(file => file.id)));
    for (const file of record?.files || []) {
        if (shared.has(file.id)) continue;
        if (files.has(file.id)) URL.revokeObjectURL(files.get(file.id));
        files.delete(file.id);
        await store('chunks', 'readwrite', s => s.delete(chunkRange(file.id)));
    }
    await store('saved', 'readwrite', s => s.delete(id));
    tell('downloads');
}

// ---- What to download

// workJob
// A download of a book, an album, a playlist, or a song.
export function workJob(work, item) {
    return { id: work.id, kind: work.kind, item, work, image: work.image, files: work.parts.map(part => ({ id: part.id })) };
}

// filmJob
// A download of a film.
//
// Inputs
// item [object]: The film.
// source [object]: The media source, as Jellyfin describes it for this device.
// image [string]: The address of its image.
//
// Output
// [object]: The record to download, where plays says whether the device plays the file as it is.
export function filmJob(item, source, image) {
    const names = trackNames(source.MediaStreams.filter(s => s.Type === 'Subtitle'));
    return {
        id: item.Id, kind: 'film', item, image, files: [{ id: item.Id }], plays: source.SupportsDirectPlay,
        subtitles: source.MediaStreams.filter(s => s.Type === 'Subtitle' && s.DeliveryMethod === 'External')
            .map(s => ({ path: s.DeliveryUrl.replace(/^\//, '').replace(/[?&]ApiKey=[^&]*/i, ''), label: names.get(s.Index), language: s.Language || '', index: s.Index }))
    };
}

// stateOf
// Says how a download is doing, for a list.
export function stateOf(record) {
    if (isRunning(record.id)) return t('Downloading', percentOf(record));
    if (isWaiting(record.id)) return t('DownloadWaiting');
    return record.complete ? size(record.bytes) : t('DownloadPaused', percentOf(record));
}

// ---- Watched without the server

const marksKey = () => 'necto_apps_marks_' + session.userId;

// keepMark
// Keeps where a film was left, until the server can be told.
export function keepMark(id, mark) {
    localStorage.setItem(marksKey(), JSON.stringify({ ...readJson(marksKey()), [id]: mark }));
}

// dropMark
// Forgets a mark once the server has it.
export function dropMark(id) {
    const marks = readJson(marksKey());
    if (!marks?.[id]) return;
    delete marks[id];
    localStorage.setItem(marksKey(), JSON.stringify(marks));
}

// withMark
// Puts a kept mark on an item, so a film continues from it.
export function withMark(item) {
    const mark = (readJson(marksKey()) || {})[item.Id];
    if (!mark) return item;
    return { ...item, UserData: { ...item.UserData, ...mark, PlayedPercentage: item.RunTimeTicks ? mark.PlaybackPositionTicks / item.RunTimeTicks * 100 : 0 } };
}

// syncMarks
// Sends the kept marks. A film watched later somewhere else keeps the server's.
export async function syncMarks() {
    for (const [id, mark] of Object.entries(readJson(marksKey()) || {})) {
        try {
            const there = await server.userData(id);
            if (!there?.LastPlayedDate || Date.parse(there.LastPlayedDate) < Date.parse(mark.LastPlayedDate)) await server.saveUserData(id, mark);
            dropMark(id);
        } catch (error) {
            if (!(error instanceof HttpError)) return;
            // The film left the server, so there is nothing to tell it.
            if (error.status === 404) dropMark(id);
        }
    }
}
