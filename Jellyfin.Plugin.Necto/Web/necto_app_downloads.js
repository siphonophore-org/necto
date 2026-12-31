// necto_app_downloads.js
// What is kept on the device: downloaded films, music, and books, and what was watched while the server was out of reach.

import { HttpError, PREVIEW, readJson, server, session, size, t, tell, toast } from './core.js?v={{VERSION}}';
import { KEPT_RATES, TICKS, keptProfile, playsSound, trackNames } from './media.js?v={{VERSION}}';

const CHUNK = 8 * 1024 * 1024;
const PATIENCE = 120000;
// Each id is part of the address, which a server takes only so long.
const ASKED_AT_ONCE = 50;
const can = type => !!document.createElement('video').canPlayType(type);

// saved
// Every download by the id of its film, album, song, or book, whether finished or not.
export let saved = new Map();

let database = null;
// What is being downloaded, by its id, with the way to stop it.
const running = new Map();
let working = false;
let waiting = [];
let keepsBlobs = true;
// The addresses of downloaded files and covers, made once and used until the download is deleted.
const files = new Map();
const covers = new Map();

export const fileOf = id => files.get(id) || null;
export const isRunning = id => running.has(id);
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
async function store(name, mode, step) {
    try {
        return await runStep(name, mode, step);
    } catch (error) {
        // An iPhone closes the database of an app it put away, and it opens again on the next use.
        if (error.name !== 'InvalidStateError' || !database) throw error;
        database = await openDatabase(database.name);
        return runStep(name, mode, step);
    }
}

function runStep(name, mode, step) {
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

// fit
// Copies a piece before it is kept. Safari keeps a slice of a blob with the wrong bytes, so a slice is never kept itself.
async function fit(blob) {
    const bytes = await blob.arrayBuffer();
    return keepsBlobs ? new Blob([bytes]) : bytes;
}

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
        await dropBroken();
    } catch {
        database = null;
        saved = new Map();
    }
    tell('downloads');
}

// dropBroken
// Empties the downloads Safari kept with the wrong bytes, which is every one from before pieces were copied. They stay listed, to download again.
async function dropBroken() {
    const broken = [...saved.values()].filter(record => !record.whole && record.bytes > 0);
    if (!broken.length || !navigator.vendor?.startsWith('Apple')) return;
    for (const record of broken) {
        for (const file of record.files) await store('chunks', 'readwrite', s => s.delete(chunkRange(file.id)));
        Object.assign(record, { whole: true, complete: false, bytes: 0 });
        await keep(record);
    }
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

// blobOf
// Reads a finished download's file as one blob, for a reader that opens it itself.
export async function blobOf(id) {
    const record = saved.get(id);
    return record?.complete ? new Blob(await store('chunks', 'readonly', s => s.getAll(chunkRange(record.files[0].id)))) : null;
}

// clearDevice
// Deletes everything this viewer keeps on the device.
export async function clearDevice() {
    waiting = [];
    running.forEach(job => job.abort.abort());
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
    if (!working) work();
}

export const resumeDownload = id => download([saved.get(id)]);

// work
// Downloads what is waiting, one at a time.
async function work() {
    working = true;
    navigator.storage?.persist?.();
    let lock = null;
    while (waiting.length) {
        const job = waiting.shift();
        // The screen stays on, since a phone stops an app it puts away. The lock is lost whenever the app is left, so each download takes a new one.
        if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen').catch(() => null);
        try {
            await run(job);
        } catch (error) {
            if (!error.stopped) {
                waiting = [];
                toast(error.name === 'NotSupportedError' ? t('CannotKeep', job.item.Name) : t(error.name === 'QuotaExceededError' ? 'NoRoom' : 'DownloadFailed'));
            }
        }
    }
    working = false;
    lock?.release().catch(() => undefined);
}

// run
// Downloads one thing. A second call for the same one waits for the first.
function run(job) {
    if (running.has(job.id)) return running.get(job.id).done;
    const abort = new AbortController();
    const record = saved.get(job.id) || { cover: null, bytes: 0, total: 0, complete: false, whole: true, ...job };
    saved.set(job.id, record);
    const done = fetchRecord(record, abort.signal).catch(error => {
        throw Object.assign(new Error(error.message, { cause: error }), { name: error.name, stopped: abort.signal.aborted });
    }).finally(() => {
        if (running.get(job.id)?.abort === abort) running.delete(job.id);
        tell('downloads');
    });
    running.set(job.id, { abort, done });
    tell('downloads');
    return done;
}

// canKeep
// Tells whether this viewer may download, and the browser keeps what they do.
export const canKeep = () => !!database && !!session.canDownload && !PREVIEW;

// fetchNow
// Downloads something at once, beside whatever else is downloading. One there is no room for leaves nothing behind.
export async function fetchNow(job) {
    waiting = waiting.filter(other => other.id !== job.id);
    navigator.storage?.persist?.();
    // One that lost its file is downloaded from the start.
    const record = saved.get(job.id);
    if (record?.complete) Object.assign(record, { complete: false, bytes: 0 });
    try {
        await run(record || job);
    } catch (error) {
        if (error.name === 'QuotaExceededError') {
            await deleteDownload(job.id);
            toast(t('NoRoom'));
        }
        throw error;
    }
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
        if (!file.size && !file.guess) Object.assign(file, await describe(record, file, signal));
    }
    const count = () => record.files.reduce((sum, file) => sum + (file.size || file.guess), 0);
    record.total = count();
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
    for (const file of record.files) {
        if (file.convert && !file.size) await fetchConverted(record, file, signal, put, moved);
        else await fetchFile(file, signal, put, moved);
        record.total = count();
    }
    if (record.kind === 'film') record.plays = true;
    signal.throwIfAborted();
    record.complete = true;
    await keepIt();
}

// describe
// Finds the size and the type of a file, or how big its copy will be when this device does not play it as it is.
async function describe(record, file, signal) {
    let { convert, ticks } = file;
    // A book is kept as it is, and only its bytes are read here.
    if (record.kind === 'read') return { size: (await server.readFile(file.id, 0, 1, signal)).total, type: 'application/octet-stream' };
    if (record.kind !== 'film') {
        const item = await server.item(file.id);
        convert = !playsSound(can, item.MediaSources?.[0]);
        ticks = item.RunTimeTicks;
    }
    if (!convert) return server.fileInfo(file.id, record.kind === 'film' ? 'Video' : 'Audio', signal);
    return { convert, ticks, guess: Math.max(Math.round((ticks || 0) / TICKS * KEPT_RATES[record.kind] / 8), 1), type: record.kind === 'film' ? 'video/mp4' : 'audio/mpeg' };
}

// fetchConverted
// Saves a copy Jellyfin converts to what every device plays. It is made while it is read, so a stopped one starts over.
async function fetchConverted(record, file, signal, put, moved) {
    await store('chunks', 'readwrite', s => s.delete(chunkRange(file.id)));
    const answer = await server.playbackInfo(file.id, {
        DeviceProfile: keptProfile(record.kind), MaxStreamingBitrate: KEPT_RATES[record.kind], MediaSourceId: file.id,
        EnableDirectPlay: false, EnableDirectStream: true, EnableTranscoding: true, AutoOpenLiveStream: false
    });
    const path = answer.MediaSources?.[0]?.TranscodingUrl;
    if (!path) throw new DOMException('', 'NotSupportedError');
    file.size = await readPieces(file, 0, signal, abort => server.openConverted(path, abort), put, moved);
    // Converting can stop early on the server, and only the copy's length tells.
    const seconds = await lengthOf(file);
    if (file.size && (seconds === null || !file.ticks || seconds >= file.ticks / TICKS * 0.95)) return;
    file.size = 0;
    throw new Error('The copy was cut off.');
}

// lengthOf
// Reads how long a kept file plays, in seconds: null when the browser does not say in time, and 0 when it cannot play it.
async function lengthOf(file) {
    const address = URL.createObjectURL(new Blob(await store('chunks', 'readonly', s => s.getAll(chunkRange(file.id))), { type: file.type }));
    const player = document.createElement(file.type.startsWith('video') ? 'video' : 'audio');
    const seconds = await new Promise(resolve => {
        const timer = setTimeout(() => resolve(null), 10000);
        const answer = value => { clearTimeout(timer); resolve(value); };
        player.onloadedmetadata = () => answer(Number.isFinite(player.duration) ? player.duration : null);
        player.onerror = () => answer(0);
        player.preload = 'metadata';
        player.src = address;
        player.load();
    });
    player.removeAttribute('src');
    player.load();
    URL.revokeObjectURL(address);
    return seconds;
}

// fetchFile
// Saves the original file through Jellyfin's own download, from the first piece that is not here yet.
async function fetchFile(file, signal, put, moved) {
    const have = new Set(await store('chunks', 'readonly', s => s.getAllKeys(chunkRange(file.id))));
    let index = 0;
    for (; index * CHUNK < file.size && have.has(chunkKey(file.id, index)); index++) await moved(Math.min(CHUNK, file.size - index * CHUNK));
    const start = index * CHUNK;
    if (start >= file.size) return;
    const total = await readPieces(file, start, signal, async abort => {
        const answer = await server.openDownload(file.id, start, abort);
        // Without ranges the whole file would follow the pieces that are here.
        if (start && !answer.partial) throw new Error('The server sent no range.');
        return answer;
    }, put, moved);
    if (total !== file.size) throw new Error('The file was cut off.');
}

// readPieces
// Reads a file to its end and keeps it piece by piece, from a byte on. It gives up when nothing arrives for a while.
//
// Inputs
// file [object]: The file.
// start [number]: The byte it starts at, which is where a piece does.
// signal [AbortSignal]: Ends it when the download is deleted.
// open [function]: Opens the file.
// put [function]: Keeps a piece.
// moved [function]: Counts what arrived.
//
// Output
// [Promise<number>]: How long the file is, in bytes.
async function readPieces(file, start, signal, open, put, moved) {
    let index = start / CHUNK;
    const abort = new AbortController();
    const stop = () => abort.abort();
    signal.addEventListener('abort', stop);
    let timer = setTimeout(stop, PATIENCE);
    try {
        const { body } = await open(abort.signal);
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
        return total;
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
    running.get(id)?.abort.abort();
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

// readJob
// A download of a book to read.
export function readJob(item, image) {
    return { id: item.Id, kind: 'read', item, image, files: [{ id: item.Id }] };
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
// [object]: The record to download. A film this device does not play as it is gets converted.
export function filmJob(item, source, image) {
    const names = trackNames(source.MediaStreams.filter(s => s.Type === 'Subtitle'));
    return {
        id: item.Id, kind: 'film', item, image, files: [{ id: item.Id, convert: !source.SupportsDirectPlay, ticks: item.RunTimeTicks }], plays: source.SupportsDirectPlay,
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

// placed
// Puts a viewer's marks on an item, with how far they are.
const placed = (item, data) => ({ ...item, UserData: { ...item.UserData, ...data, PlayedPercentage: item.RunTimeTicks ? (data.PlaybackPositionTicks || 0) / item.RunTimeTicks * 100 : 0 } });

// keepPlaced
// Puts what the server knows on a download, so it opens at the same place while the server is out of reach.
async function keepPlaced(id, data) {
    const record = saved.get(id);
    if (!record || !data) return;
    const { PlaybackPositionTicks: ticks, Played: played, LastPlayedDate: when } = record.item.UserData || {};
    if (ticks === data.PlaybackPositionTicks && played === data.Played && when === data.LastPlayedDate) return;
    record.item = placed(record.item, data);
    // A browser that cannot write it now learns it again the next time the server answers.
    await keep(record).catch(() => undefined);
}

// dropMark
// Forgets a mark once the server has it. A download keeps it.
//
// Inputs
// id [string]: The item.
// at [string]: When the mark that was sent was made, so a later one stays. Nothing drops any.
export function dropMark(id, at) {
    const marks = readJson(marksKey());
    if (!marks?.[id] || (at && marks[id].LastPlayedDate !== at)) return;
    keepPlaced(id, marks[id]);
    delete marks[id];
    localStorage.setItem(marksKey(), JSON.stringify(marks));
}

// hasMarks
// Tells whether the server still has to be told about a film.
export const hasMarks = () => Object.keys(readJson(marksKey()) || {}).length > 0;

// withMark
// Puts a kept mark on an item, so a film or a book continues from it. One the item was opened after, on another device, is out of date.
export function withMark(item) {
    const mark = (readJson(marksKey()) || {})[item.Id];
    return mark && !(Date.parse(item.UserData?.LastPlayedDate) > Date.parse(mark.LastPlayedDate)) ? placed(item, mark) : item;
}

// syncMarks
// Sends the kept marks. A film watched later somewhere else keeps the server's.
export async function syncMarks() {
    for (const [id, mark] of Object.entries(readJson(marksKey()) || {})) {
        try {
            const there = await server.userData(id);
            if (!there?.LastPlayedDate || Date.parse(there.LastPlayedDate) < Date.parse(mark.LastPlayedDate)) await server.saveUserData(id, mark);
            dropMark(id, mark.LastPlayedDate);
        } catch (error) {
            if (!(error instanceof HttpError)) return;
            // The film left the server, so there is nothing to tell it.
            if (error.status === 404) dropMark(id);
        }
    }
    await learnPlaces();
}

// learnPlaces
// Reads where the viewer is in every download, which they may have opened somewhere else since. A place still waiting to be sent goes before it.
async function learnPlaces() {
    const records = [...saved.values()].filter(record => ['film', 'read'].includes(record.kind));
    for (let i = 0; i < records.length; i += ASKED_AT_ONCE) {
        const asked = new Map(records.slice(i, i + ASKED_AT_ONCE).map(record => [record.id, record.item]));
        const answer = await server.items({ ids: [...asked.keys()], enableImages: false }).catch(() => null);
        if (!answer) return;
        // A place saved while the server was answering is newer than the answer.
        for (const item of answer.Items) if (saved.get(item.Id)?.item === asked.get(item.Id)) await keepPlaced(item.Id, item.UserData);
    }
}

let sending = Promise.resolve();

// sendMark
// Keeps a mark and sends it at once, after the ones before it, so the server ends with the last. Without the server it waits here.
export function sendMark(id, mark) {
    keepMark(id, mark);
    sending = sending.then(async () => {
        try {
            await server.saveUserData(id, mark);
            dropMark(id, mark.LastPlayedDate);
        } catch (error) {
            if (error instanceof HttpError && error.status === 404) dropMark(id);
        }
    });
    return sending;
}
