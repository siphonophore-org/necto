// necto_app_player.js
// Plays books and music inside the app, with their own player, a bar over the tabs, and the lock screen.

import { HttpError, IS_IOS, ROOT, bus, choices, clock, go, goBack, h, icon, iconButton, isStill, layout, length, menuSheet, pop, progressBar, readJson, saveSettings, server, session, settings, sheet, shown, t, tell, toast } from './core.js?v={{VERSION}}';
import { artworkOf, frame } from './poster.js?v={{VERSION}}';
import { bookmarkList, bookmarksOf, saveBookmark } from './bookmarks.js?v={{VERSION}}';
import { createForm } from './form.js?v={{VERSION}}';
import { coverOf, fileOf } from './downloads.js?v={{VERSION}}';
import { TICKS, chapterAt, laterPlace, partAt, rewindAfter, shuffled } from './media.js?v={{VERSION}}';
import { stopFilm, watching } from './watch.js?v={{VERSION}}';

const SAVE_EVERY = 10000;
export const SPEEDS = [0.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
// How long what plays may stay silent before it loads again, for a slow network too.
const REVIVES = 10000;
const SLOWEST = 0.5;
const FASTEST = 3;
const SLEEPS = [5, 10, 15, 30, 45, 60, 90, 120];
// The sound fades away over the last seconds of the sleep timer.
const FADES = 15000;
// How far the buttons in a book skip, in seconds, which the listener picks.
export const SKIPS = [10, 15, 30, 45, 60];
export const backBy = () => settings().back || 15;
export const forwardBy = () => settings().forward || 30;
const mini = document.getElementById('mini');
const audio = new Audio();
audio.preload = 'metadata';

// ---- The place in a book

const placesKey = () => 'necto_apps_places_' + session.userId;

// placeOf
// Picks the later of the server's place in a book and this device's own.
export function placeOf(id, server) {
    return laterPlace((readJson(placesKey()) || {})[id], server);
}

// keepPlace
// Keeps a place in this browser, and notes whether the server still has to get it.
function keepPlace(id, place, waiting) {
    localStorage.setItem(placesKey(), JSON.stringify({ ...readJson(placesKey()), [id]: { ...place, waiting } }));
}

export const clearPlaces = () => localStorage.removeItem(placesKey());

// syncPlaces
// Sends every place the server does not have yet. It keeps the later one, so listening on another device is never undone.
export async function syncPlaces() {
    for (const [id, place] of Object.entries(readJson(placesKey()) || {})) {
        if (!place.waiting) continue;
        const { waiting, late, ...body } = place;
        try {
            const kept = await server.own('Necto/Books/' + id + '/Place', { method: 'PUT', data: body, params: late ? { late } : undefined, ...server.last });
            if ((readJson(placesKey()) || {})[id]?.At === place.At) keepPlace(id, kept, false);
        } catch (error) {
            if (error instanceof HttpError && error.status === 404) keepPlace(id, body, false);
            else {
                // Jellyfin heard nothing of this listening, so the server passes it on once it is back.
                if ((readJson(placesKey()) || {})[id]?.At === place.At) keepPlace(id, { ...body, late: true }, true);
                return;
            }
        }
    }
}

// hasPlaces
// Tells whether the server still has to get a place.
export const hasPlaces = () => Object.values(readJson(placesKey()) || {}).some(place => place.waiting);

// markBook
// Marks a book as played or not on the server. A book in the player is closed first, so its place does not undo the mark.
//
// Inputs
// id [string]: The book.
// on [boolean]: Whether it was played.
//
// Output
// [Promise<object>]: The place the server keeps.
export async function markBook(id, on) {
    if (isPlaying(id)) stop();
    await syncPlaces();
    const place = await server.own('Necto/Books/' + id + '/Played', { method: on ? 'PUT' : 'DELETE' });
    keepPlace(id, place, false);
    return place;
}

// ---- Books and music

const nothing = () => ({ work: null, part: -1, target: null, last: 0, speed: 1, started: false, broken: false, chapter: -1, sleepAt: 0, sleepChapter: -1, reported: null, converted: new Set(), pausedAt: 0 });
const now = { savedAt: 0, retriedAt: 0, ...nothing() };
// The books and albums that play after this one.
let queue = [];
// What an album does at its end: Off, All, or One for the song.
let repeats = 'Off';

// has
// Tells whether the app's player offers a tool.
export const has = tool => !layout?.Player?.Hidden?.includes(tool);

const total = () => now.work.ticks / TICKS;
const startsAt = part => part.start / TICKS;
const isBook = () => now.work?.kind === 'book';

export const playing = () => !!now.work && !audio.paused;
// isPlaying
// Tells whether a work is the one in the player, playing or paused, or whether anything is.
export const isPlaying = id => (id === undefined ? !!now.work : now.work?.id === id);

// position
// Says where playback is in the whole work, in seconds.
export function position() {
    return now.target ?? now.last;
}

// sourceOf
// Finds the address a part plays from, its download first.
function sourceOf(part) {
    if (!now.converted.has(part.id)) return fileOf(part.id) || server.mediaAddress('Audio/' + part.id + '/stream', { static: true });
    // The browser does not know the file's format, so Jellyfin converts it.
    const hls = audio.canPlayType('application/vnd.apple.mpegurl');
    return server.mediaAddress('Audio/' + part.id + '/universal', {
        container: 'mp3', audioCodec: 'aac', transcodingContainer: hls ? 'ts' : 'aac', transcodingProtocol: hls ? 'hls' : 'http', maxStreamingBitrate: 320000, userId: session.userId
    });
}

// playWork
// Makes a book or an album the one that plays, from a place in seconds. One that plays already moves there, or goes on.
export function playWork(work, at) {
    if (now.work?.id === work.id && at === undefined) {
        resume();
        return;
    }
    if (now.work?.id === work.id && now.work.parts.every((part, i) => part.id === work.parts[i]?.id)) {
        seek(at);
        resume();
        return;
    }
    stop(true);
    stopFilm();
    const place = work.kind === 'book' && placeOf(work.id, work.place);
    Object.assign(now, { work, speed: place?.Speed || 1 });
    // A listener who comes back to a book hears a little of what came before.
    const back = place && at > 0 && Math.abs(place.Position / TICKS - at) < 2 ? rewinding(Date.now() - Date.parse(place.At)) : 0;
    audio.volume = loudness();
    loadPart(Math.max((at || 0) - back, 0), true);
}

const rewinding = away => (isBook() && layout?.Player?.Rewind !== false ? rewindAfter(away) : 0);
const loudness = () => settings().volume ?? 1;

// queueWork
// Puts a book or an album after what plays, or plays it when nothing does.
export function queueWork(work) {
    if (!now.work) {
        playWork(work, 0);
        return;
    }
    queue = [...queue.filter(next => next.id !== work.id), work];
    toast(t('Queued', work.title));
    drawPlaying();
}

// playQueued
// Plays the next book or album in line, a book from where the listener was.
function playQueued(index = 0) {
    const [next] = queue.splice(0, index + 1).slice(-1);
    if (!next) return;
    const place = next.kind === 'book' && placeOf(next.id, next.place);
    playWork(next, place && !place.Finished ? place.Position / TICKS : 0);
}

// loadPart
// Loads the file that holds a place, and plays it when asked.
function loadPart(at, play) {
    const index = partAt(now.work.parts, at);
    if (now.part !== index && now.part >= 0) report('Stopped');
    Object.assign(now, { part: index, target: at, last: at, broken: false });
    audio.src = sourceOf(now.work.parts[index]);
    audio.defaultPlaybackRate = now.speed;
    audio.playbackRate = now.speed;
    if (play) resume();
    tick();
}

// resume
// Continues what plays.
export function resume() {
    if (!now.work) return;
    if (now.broken) {
        loadPart(position(), true);
        return;
    }
    // Past its end, a book or an album starts over.
    if (audio.ended && now.part === now.work.parts.length - 1) {
        loadPart(0, true);
        return;
    }
    const back = now.pausedAt ? rewinding(Date.now() - now.pausedAt) : 0;
    now.pausedAt = 0;
    if (back && audio.readyState) audio.currentTime = Math.max(audio.currentTime - back, 0);
    audio.play().catch(() => drawPlaying());
    revive();
}

let reviving = 0;
// revive
// Loads what plays again when no sound comes, since a phone can lose it while the app is out of sight.
export function revive() {
    const { work } = now;
    const at = audio.currentTime;
    clearTimeout(reviving);
    reviving = setTimeout(() => {
        if (now.work !== work || !playing() || !navigator.onLine || audio.currentTime !== at || Date.now() - now.retriedAt < 30000) return;
        now.retriedAt = Date.now();
        loadPart(position(), true);
    }, REVIVES);
}

// pause
// Pauses what plays.
export function pause() {
    audio.pause();
}

// toggle
// Plays or pauses.
function toggle() {
    if (playing()) pause();
    else resume();
}

// seek
// Moves to a place in the whole work, into another file when it is there.
function seek(at) {
    if (!now.work) return;
    const to = Math.min(Math.max(at, 0), Math.max(total() - 1, 0));
    if (partAt(now.work.parts, to) === now.part && audio.readyState > 0 && !now.broken) {
        now.target = to;
        now.last = to;
        audio.currentTime = to - startsAt(now.work.parts[now.part]);
        tick();
    } else {
        loadPart(to, playing());
    }
    if (now.sleepChapter >= 0) now.sleepChapter = chapterAt(now.work.chapters, to);
    save();
}

// skipChapter
// Moves to the next or the previous chapter.
function skipChapter(step) {
    if (!now.work) return;
    const { chapters } = now.work;
    const at = position();
    const index = chapterAt(chapters, at);
    // Going back first returns to the start of this one, as music players do.
    const to = step < 0 && at - chapters[index].start > 4 ? index : index + step;
    if (chapters[to]) seek(chapters[to].start);
    else if (step < 0) seek(0);
}

// advance
// Goes on to the next file, or finishes after the last one.
function advance() {
    if (!isBook() && repeats === 'One') {
        report('Stopped');
        loadPart(startsAt(now.work.parts[now.part]), true);
        return;
    }
    const next = now.work.parts[now.part + 1] || (!isBook() && repeats === 'All' && now.work.parts[0]);
    if (next) {
        now.last = startsAt(next);
        loadPart(now.last, true);
        return;
    }
    now.last = total();
    now.target = null;
    save(true);
    report('Stopped');
    // A sleep timer that waits for the end of the chapter ends here too.
    if (queue.length && now.sleepChapter < 0) {
        now.started = false;
        playQueued();
        return;
    }
    pause();
    drawPlaying();
}

// stop
// Stops, saves the place, and closes the player.
//
// Inputs
// keeps [boolean]: Whether what waits in line stays, since something else plays next.
export function stop(keeps = false) {
    if (keeps !== true) queue = [];
    if (!now.work) return;
    if (now.started) save();
    report('Stopped');
    Object.assign(now, nothing());
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    setHandlers(NO_CONTROLS);
    drawPlaying();
}

// leave
// Saves the place as the app goes out of sight. A phone can end an app it no longer shows, so what is paused stops on
// the server, and starts again once it plays.
//
// Inputs
// closes [boolean]: Whether the page closes, which ends what plays too.
export function leave(closes) {
    if (!now.work) return;
    save();
    if (closes || audio.paused) report('Stopped', true);
}

// failed
// Asks Jellyfin to convert a file the browser cannot read. A stream that breaks, such as after a change of network, loads again once, and then waits paused at its place.
function failed() {
    if (!now.work || now.broken) return;
    const part = now.work.parts[now.part];
    now.target = position();
    const plays = playing();
    if (audio.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED && !now.converted.has(part.id)) {
        now.converted.add(part.id);
        loadPart(now.target, plays);
        return;
    }
    now.broken = true;
    // What is paused stays quiet, and loads again when it is played.
    if (!plays) return;
    if (now.started && Date.now() - now.retriedAt > 30000) {
        now.retriedAt = Date.now();
        loadPart(now.target, true);
        return;
    }
    pause();
    report('Stopped');
    toast(t('PlayFailed'));
    drawPlaying();
}

// save
// Keeps the place in a book on this device at once, and sends it to the server.
export function save(finished = false) {
    if (!session || !isBook() || !now.started) return;
    now.savedAt = Date.now();
    keepPlace(now.work.id, { Position: Math.round(position() * TICKS), Finished: finished, Speed: now.speed, At: new Date().toISOString() }, true);
    syncPlaces();
}

// send
// Tells Jellyfin what is playing, so its dashboard and other apps follow along. One is told after the other, since a
// place that arrives after the end would have Jellyfin count on. A page that closes cannot wait for its turn.
//
// Inputs
// kind [string]: Started, Progress, or Stopped.
// body [object]: What plays and where.
// closing [boolean]: Whether the page may be gone in a moment.
//
// Output
// [Promise]: Settles once the server answered.
export function send(kind, body, closing = false) {
    const to = server;
    if (!to) return Promise.reject(new Error('No session'));
    const tellIt = () => ({ Started: to.started, Progress: to.progress, Stopped: to.stopped })[kind]({ CanSeek: true, ...line.body });
    // Of the places that wait their turn, only the last one matters.
    if (kind === 'Progress' && waiting && !closing) {
        waiting.body = body;
        return waiting.told;
    }
    const line = { body };
    if (closing && waiting) waiting.dropped = true;
    waiting = kind === 'Progress' && !closing ? line : null;
    line.told = closing ? tellIt() : lastTold.then(() => {
        if (waiting === line) waiting = null;
        if (line.dropped) throw new Error('Told already');
        return tellIt();
    });
    lastTold = Promise.allSettled([lastTold, line.told]);
    return line.told;
}
let waiting = null;
let lastTold = Promise.resolve();

// allTold
// Waits until the server heard everything about what played.
export const allTold = () => lastTold;

// report
// Tells Jellyfin what plays and where.
function report(kind, closing) {
    const part = now.work?.parts[now.part];
    if (!part || (kind !== 'Started' && now.reported !== part.id)) return;
    now.reported = kind === 'Stopped' ? null : part.id;
    const at = Math.min(Math.max(Math.round(position() * TICKS) - part.start, 0), part.ticks);
    send(kind, { ItemId: part.id, MediaSourceId: part.id, PositionTicks: at, IsPaused: audio.paused, PlayMethod: now.converted.has(part.id) ? 'Transcode' : 'DirectPlay' }, closing)
        .then(() => kind === 'Stopped' && tell('played')).catch(() => undefined);
}

// tick
// Follows playback: the clock on screen, the lock screen, the sleep timer, and the saved place.
function tick() {
    if (!now.work) return;
    const chapter = chapterAt(now.work.chapters, position());
    if (chapter !== now.chapter) {
        const passed = now.sleepChapter >= 0 && chapter > now.sleepChapter;
        now.chapter = chapter;
        markChapter();
        describe();
        tell('playing');
        if (passed) sleep();
    }
    if (now.sleepAt) {
        const left = now.sleepAt - Date.now();
        if (left <= 0) sleep();
        else if (left < FADES) audio.volume = loudness() * left / FADES;
    }
    if (playing() && Date.now() - now.savedAt > SAVE_EVERY) {
        now.savedAt = Date.now();
        save();
        report('Progress');
    }
    drawClock();
}

// sleep
// Pauses because the sleep timer ran out.
function sleep() {
    now.sleepAt = 0;
    now.sleepChapter = -1;
    pause();
    audio.volume = loudness();
    drawPlaying();
}

// ---- The lock screen

const coverSource = work => coverOf(work.id) || (work.image && ROOT + work.image);
const lineOf = () => (isBook() ? now.work.title : now.work.parts[now.part].line || now.work.title);

let artwork = {};
export const forgetArtwork = () => { artwork = {}; };

// announce
// Gives the lock screen what plays and its cover, which follows once it is ready.
export function announce(details, source) {
    const show = () => { navigator.mediaSession.metadata = new MediaMetadata({ ...details, artwork: artwork.address ? [{ src: artwork.address }] : [] }); };
    if (artwork.source !== source) {
        artwork = { source };
        const mine = artwork;
        if (source) artworkOf(source).then(address => { mine.address = address; if (artwork === mine) mine.show(); });
    }
    artwork.show = show;
    show();
}

// describe
// Names what plays on the lock screen, with its own chapter or song as the length to seek in.
function describe() {
    if (!('mediaSession' in navigator)) return;
    const { work } = now;
    announce({ title: work.chapters[now.chapter].name, artist: isBook() ? work.line || work.title : now.work.parts[now.part].line, album: work.title }, coverSource(work));
    describePosition();
}

// describePosition
// Gives the phone's own controls the length and the place.
function describePosition() {
    if (!navigator.mediaSession?.setPositionState || !now.work || now.chapter < 0) return;
    const { start, end } = now.work.chapters[now.chapter];
    const duration = Math.max(end - start, 0.1);
    navigator.mediaSession.setPositionState({ duration, playbackRate: now.speed, position: Math.min(Math.max(position() - start, 0), duration) });
}

// The phone's own controls, with nothing for them to do.
export const NO_CONTROLS = { play: null, pause: null, seekbackward: null, seekforward: null, seekto: null, previoustrack: null, nexttrack: null };

// takeControls
// Answers the lock screen, headphones, and car buttons. An iPhone ignores handlers set before sound starts, so this runs each time it does.
function takeControls() {
    if (!('mediaSession' in navigator)) return;
    // An iPhone shows either skip or track buttons. Skipping matters more in a book, and the next song more in an album.
    const skips = isBook();
    const tracks = !skips || !IS_IOS;
    const handlers = {
        play: resume,
        pause,
        seekbackward: skips ? details => seek(position() - (details.seekOffset || backBy())) : null,
        seekforward: skips ? details => seek(position() + (details.seekOffset || forwardBy())) : null,
        seekto: details => seek(now.work.chapters[now.chapter].start + details.seekTime),
        previoustrack: tracks ? () => skipChapter(-1) : null,
        nexttrack: tracks ? () => skipChapter(1) : null
    };
    setHandlers(handlers);
}

// setHandlers
// Connects the phone's own controls.
export function setHandlers(handlers) {
    for (const [action, handler] of Object.entries(handlers)) {
        try {
            navigator.mediaSession?.setActionHandler(action, handler);
        } catch {
            // The browser does not know this action.
        }
    }
}

audio.addEventListener('loadedmetadata', () => {
    if (!now.work || now.target === null) return;
    const inside = now.target - startsAt(now.work.parts[now.part]);
    audio.playbackRate = now.speed;
    if (inside > 0.05) audio.currentTime = inside;
    else now.target = null;
});
audio.addEventListener('seeked', () => {
    now.target = null;
    describePosition();
});
audio.addEventListener('timeupdate', () => {
    if (!now.work || audio.readyState === 0) return;
    const part = now.work.parts[now.part];
    if (now.target !== null) {
        // An iPhone can drop a move to a place, which is then asked for again.
        if (audio.seeking || !playing()) return;
        const inside = now.target - startsAt(part);
        if (Math.abs(audio.currentTime - inside) > 2 && inside < audio.duration - 1) {
            audio.currentTime = inside;
            return;
        }
        now.target = null;
    }
    // A file can run a little longer than Jellyfin measured, and still belongs to its own chapter.
    now.last = startsAt(part) + Math.min(audio.currentTime, Math.max(part.ticks / TICKS - 0.1, 0));
    // An iPhone in the background can end the app's sound with the file, so the next file starts just before.
    if (IS_IOS && document.hidden && playing() && now.work.parts[now.part + 1] && audio.duration - audio.currentTime < 0.35) advance();
    else tick();
});
audio.addEventListener('playing', () => {
    now.started = true;
    now.pausedAt = 0;
    takeControls();
    describe();
    report(now.reported === now.work?.parts[now.part].id ? 'Progress' : 'Started');
    drawPlaying();
});
audio.addEventListener('pause', () => {
    if (!now.work || audio.ended) return;
    now.pausedAt = Date.now();
    save();
    report(document.hidden ? 'Stopped' : 'Progress', document.hidden);
    describePosition();
    drawPlaying();
});
audio.addEventListener('ended', () => now.work && advance());
audio.addEventListener('error', () => audio.getAttribute('src') && failed());

// ---- The player on screen

// cover
// A work's cover, or its title without one. The full player takes on the cover's own shape.
function cover(work) {
    return frame(h('div', { className: 'art square' }), { Id: work.id, Name: work.title }, [coverOf(work.id), work.image && ROOT + work.image], { words: work.title, own: work.ratio, loading: 'eager', decoding: 'sync' });
}

// chapterList
// The chapters of a book or the songs of an album, each with its length.
//
// Inputs
// work [object]: The book or album.
// select [function]: Takes the start of the row that is tapped, in seconds.
// at [number]: The place that marks a row, or null for none.
//
// Output
// [HTMLElement]: The list.
export function chapterList(work, select, at = isPlaying(work.id) ? position() : null) {
    const current = at === null ? -1 : chapterAt(work.chapters, at);
    return h('ol', { className: 'chapters' }, work.chapters.map((c, i) => h('li', {}, h('button', { type: 'button', 'aria-current': i === current && 'true', onclick: () => select(c.start) },
        h('span', {}, c.name, work.kind === 'music' && work.parts[i].line && work.parts[i].line !== work.line && h('small', { className: 'quiet' }, work.parts[i].line)),
        h('span', { className: 'quiet small' }, clock(c.end - c.start))))));
}

let parts = null;
let dragging = false;

// chapterBar
// The whole book as one piece for each chapter, as wide as the chapter is long. Many chapters sit closer together, so they fit a phone.
function chapterBar(chapters) {
    const fit = chapters.length > 80 ? ' joined' : chapters.length > 40 ? ' close' : '';
    return h('div', { className: 'chapter-bar' + fit, 'aria-hidden': 'true' }, chapters.map(({ start, end }) => {
        const piece = h('i');
        piece.style.flexGrow = Math.max(end - start, 1);
        return piece;
    }));
}

// drawChapterBar
// Marks the chapters before the one that plays, and the one that plays. Only a new chapter changes it.
function drawChapterBar(bar, count, chapter) {
    if (bar.chapter === chapter) return;
    bar.chapter = chapter;
    [...bar.children].forEach((piece, i) => { piece.className = i < chapter ? 'done' : i === chapter ? 'on' : ''; });
    count.textContent = t('ChapterOf', chapter + 1, bar.children.length);
}

// playerView
// The full screen player for what is playing.
export function playerView() {
    const { work } = now;
    const book = isBook();
    const tool = (name, act) => has(name) && h('button', { type: 'button', onclick: act });
    parts = {
        work, chapter: h('h1'), line: h('p', { className: 'quiet' }), at: h('span'), left: h('span'), whole: h('p', { className: 'quiet small' }),
        all: book && work.chapters.length > 1 && chapterBar(work.chapters), count: h('span'),
        slider: h('input', {
            type: 'range', min: 0, step: 1, 'aria-label': t('Seek'),
            oninput: event => { dragging = true; parts.at.textContent = clock(Number(event.target.value)); paintSlider(parts.slider); },
            onchange: event => { dragging = false; seek(now.work.chapters[now.chapter].start + Number(event.target.value)); }
        }),
        play: iconButton(playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'), toggle, 'play'),
        favorite: has('Favorite') && iconButton('heart', t('AddFavorite'), toggleFavorite),
        speed: book && tool('Speed', openSpeed), sleep: tool('Sleep', openSleep),
        mark: book && tool('Bookmarks', openBookmarks), repeat: !book && tool('Repeat', () => { repeats = { Off: 'All', All: 'One', One: 'Off' }[repeats]; drawPlaying(); }),
        volume: has('Volume') && !IS_IOS && volumeSlider(() => audio.volume, value => { audio.volume = value; })
    };
    dragging = false;
    const chapters = has('Chapters') && h('button', { type: 'button', onclick: openChapters }, icon('list'), t(book ? 'Chapters' : 'Songs'));
    const element = h('div', { className: 'player' },
        frame(h('div', { className: 'glow' }), {}, coverSource(work), { loading: 'eager', colors: false }),
        h('div', { className: 'top' }, iconButton('down', t('Close'), goBack), h('span', { className: 'gap' }), parts.favorite, iconButton('more', t('More'), openMore)),
        h('div', { className: 'cover' }, cover(work)),
        h('div', { className: 'titles' }, parts.chapter, parts.line),
        h('div', { className: 'seeking' }, parts.slider, h('div', { className: 'times small quiet' }, parts.at, !parts.all && parts.whole, parts.left),
            parts.all, parts.all && h('div', { className: 'times small quiet' }, parts.count, parts.whole)),
        h('div', { className: 'controls' },
            has('Skip') && iconButton('previous', t(book ? 'PreviousChapter' : 'Previous'), () => skipChapter(-1)),
            book && skipButton('back', t('SkipBack', backBy()), backBy(), () => seek(position() - backBy())), parts.play, book && skipButton('forward', t('SkipForward', forwardBy()), forwardBy(), () => seek(position() + forwardBy())),
            has('Skip') && iconButton('next', t(book ? 'NextChapter' : 'Next'), () => skipChapter(1))),
        parts.volume,
        h('div', { className: 'tools' }, parts.speed, parts.repeat, parts.sleep, parts.mark, chapters));
    closeOnSwipe(element);
    drawPlaying();
    // What is paused has no clock of its own to fill in the title and the times.
    drawClock();
    return element;
}

// volumeSlider
// A volume for a device whose own buttons do not set it for the page.
export function volumeSlider(read, write) {
    const input = h('input', { type: 'range', min: 0, max: 1, step: 0.05, className: 'volume', 'aria-label': t('Volume'), value: read(), oninput: () => { write(Number(input.value)); saveSettings({ volume: Number(input.value) }); paintSlider(input); } });
    paintSlider(input);
    return h('div', { className: 'loudness' }, icon('volume'), input);
}

const PULL = 110;

// closeOnSwipe
// Has the player follow a finger that pulls it down, and close when it is let go far enough.
function closeOnSwipe(element) {
    let from = null;
    let pulled = 0;
    const move = by => { element.style.translate = by ? '0 ' + by + 'px' : ''; };
    element.addEventListener('touchstart', event => { from = event.touches.length === 1 && !event.target.closest('input') ? [event.touches[0].clientX, event.touches[0].clientY] : null; pulled = 0; }, { passive: true });
    element.addEventListener('touchmove', event => {
        if (!from) return;
        const [across, down] = [event.touches[0].clientX - from[0], event.touches[0].clientY - from[1]];
        // A finger that goes sideways first is not pulling.
        if (!pulled && Math.abs(across) > Math.max(down, 8)) from = null;
        else if (down > 8 || pulled) move(pulled = Math.max(down, 0));
    }, { passive: true });
    for (const name of ['touchend', 'touchcancel']) element.addEventListener(name, () => {
        if (from && name === 'touchend' && pulled > PULL) goBack();
        else if (pulled) {
            if (!isStill()) element.animate([{ translate: '0 ' + pulled + 'px' }, { translate: '0 0' }], { duration: 200, easing: 'ease-out' });
            move(0);
        }
        from = null;
    });
}

// ---- Favorites

const songNow = () => now.work.parts[now.part];
const isFavorite = () => !!(isBook() ? now.work.favorite : songNow()?.favorite);

// toggleFavorite
// Makes the book or the song that plays a favorite, or no longer one.
async function toggleFavorite() {
    const [book, on, what] = [isBook(), !isFavorite(), isBook() ? now.work : songNow()];
    try {
        if (book) await server.own('Necto/Books/' + what.id + '/Favorite', { method: on ? 'PUT' : 'DELETE' });
        else await server.setFavorite(what.id, on);
        what.favorite = on;
        drawPlaying();
        tell('marked');
    } catch {
        if (session) toast(t('SaveFailed'));
    }
}

// ---- Bookmarks

// openBookmarks
// The bookmarks in the book that plays, with a way to add one where it is.
function openBookmarks() {
    const { work } = now;
    const at = position();
    sheet(t('Bookmarks'), close => {
        const list = h('div', {});
        const draw = () => list.replaceChildren(bookmarkList(bookmarksOf(work.id), false, draw, mark => seek(mark.Position / TICKS)));
        const fields = createForm([{ Key: 'note', Label: t('BookmarkNote', clock(at)), Kind: 'Text', Value: '', Options: [] }], {});
        draw();
        return h('div', { className: 'sheet-form' }, h('form', {
            onsubmit: event => {
                event.preventDefault();
                saveBookmark({ BookId: work.id, Position: Math.round(at * TICKS), Note: fields.values().note || '' });
                close();
                toast(t('BookmarkAdded'));
                tell('playing');
            }
        }, fields.element, h('div', { className: 'actions' }, h('button', { type: 'submit', className: 'button primary' }, icon('mark'), h('span', {}, t('AddBookmark'))))), list);
    }, true);
}

// ---- More

// openMore
// What the player offers besides its buttons.
function openMore() {
    const { work } = now;
    const book = isBook();
    const song = !book && songNow();
    menuSheet(book ? work.title : song.name || work.title, [
        { icon: book ? 'book' : 'music', label: t(book ? 'BookPage' : 'AlbumPage'), select: () => go((book ? '#/book/' : '#/item/') + work.id) },
        has('Queue') && queue.length > 0 && { icon: 'queue', label: t('UpNext'), value: String(queue.length), select: openQueue },
        !book && work.parts.length > 1 && { icon: 'shuffle', label: t('Shuffle'), select: shuffleRest },
        song && { icon: 'lyrics', label: t('Lyrics'), select: () => openLyrics(song) },
        book && { icon: 'back', label: t('SkipBackBy'), value: t('Seconds', backBy()), options: SKIPS.map(n => [t('Seconds', n), n === backBy(), () => setSkip({ back: n })]) },
        book && { icon: 'forward', label: t('SkipForwardBy'), value: t('Seconds', forwardBy()), options: SKIPS.map(n => [t('Seconds', n), n === forwardBy(), () => setSkip({ forward: n })]) },
        has('Stop') && { icon: 'stop', label: t('StopPlaying'), select: () => { stop(); if (location.hash === '#/player') goBack(); } }
    ].filter(Boolean));
}

// setSkip
// Changes how far a button skips, and draws the player with it.
function setSkip(changed) {
    saveSettings(changed);
    bar = null;
    takeControls();
    if (parts) document.querySelector('.player')?.replaceWith(playerView());
}

// openQueue
// What plays after this, each with a way to play it now or take it out.
function openQueue() {
    sheet(t('UpNext'), close => {
        const list = h('div', { className: 'entries lines' });
        const draw = () => list.replaceChildren(...queue.map((next, i) => h('div', { className: 'entry-row' },
            h('button', { type: 'button', className: 'open', onclick: () => { close(); playQueued(i); if (parts) document.querySelector('.player')?.replaceWith(playerView()); } }, h('div', { className: 'text' }, h('b', {}, next.title), h('span', { className: 'quiet small' }, [next.line, length(next.ticks / TICKS)].filter(Boolean).join(' · ')))),
            h('div', { className: 'row-tools' }, i > 0 && iconButton('up', t('MoveUp'), () => { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; draw(); }), iconButton('close', t('Remove'), () => { queue.splice(i, 1); if (queue.length) draw(); else close(); })))));
        draw();
        return list;
    }, true);
}

// shuffleRest
// Mixes the songs that have not played yet, behind the one that does.
function shuffleRest() {
    const { work, part } = now;
    const order = [...work.parts.slice(0, part + 1), ...shuffled(work.parts.slice(part + 1))];
    let start = 0;
    work.parts = order.map(song => { const placed = { ...song, start }; start += song.ticks; return placed; });
    work.chapters = work.parts.map(song => ({ name: song.name, start: song.start / TICKS, end: (song.start + song.ticks) / TICKS }));
    toast(t('Shuffled'));
}

// openLyrics
// The words of a song. The line that is sung is marked, and a tap goes to it.
async function openLyrics(song) {
    const lines = await server.lyrics(song.id).catch(() => []);
    if (!lines.length) {
        toast(t('NoLyrics'));
        return;
    }
    const timed = lines.some(line => line.Start > 0);
    const rows = lines.map(line => (timed && line.Text ? h('button', { type: 'button', onclick: () => seek(song.start / TICKS + line.Start / TICKS) }, line.Text) : h('p', {}, line.Text || '\u00a0')));
    const body = h('div', { className: 'lyrics' + (timed ? ' timed' : '') }, rows);
    let last = -1;
    const follow = () => {
        if (!body.isConnected) {
            audio.removeEventListener('timeupdate', follow);
            return;
        }
        const at = songNow()?.id === song.id ? lines.findLastIndex(line => line.Start <= audio.currentTime * TICKS + 2000000) : -1;
        if (at === last) return;
        rows[last]?.removeAttribute('aria-current');
        rows[at]?.setAttribute('aria-current', 'true');
        rows[at]?.scrollIntoView({ block: 'center', behavior: isStill() ? 'auto' : 'smooth' });
        last = at;
    };
    sheet(song.name || t('Lyrics'), () => body, true);
    if (timed) {
        audio.addEventListener('timeupdate', follow);
        follow();
    }
}

// closePlayer
// Lets go of the full player on screen. What plays goes on.
export function closePlayer() {
    parts = null;
}

// setSpeed
// Changes how fast a book is read, which it keeps.
function setSpeed(speed) {
    now.speed = Math.round(Math.min(Math.max(speed, SLOWEST), FASTEST) * 20) / 20;
    audio.defaultPlaybackRate = now.speed;
    audio.playbackRate = now.speed;
    describePosition();
    drawPlaying();
}

// openSpeed
// The speed, in small steps or one of the usual ones.
function openSpeed() {
    sheet(t('Speed'), () => {
        const shownSpeed = h('b', { className: 'figure' });
        const slider = h('input', { type: 'range', min: SLOWEST, max: FASTEST, step: 0.05, 'aria-label': t('Speed'), oninput: () => pick(Number(slider.value)), onchange: () => save() });
        const chips = SPEEDS.map(speed => h('button', { type: 'button', className: 'chip', onclick: () => { pick(speed); save(); } }, speed + '×'));
        const draw = () => {
            shownSpeed.textContent = now.speed + '×';
            slider.value = now.speed;
            slider.style.setProperty('--fill', (now.speed - SLOWEST) / (FASTEST - SLOWEST) * 100 + '%');
            chips.forEach((chip, i) => chip.classList.toggle('on', SPEEDS[i] === now.speed));
        };
        const pick = speed => { setSpeed(speed); draw(); };
        draw();
        return h('div', { className: 'speeds' }, shownSpeed, slider, h('div', { className: 'chips' }, chips));
    }, true);
}

// openSleep
// Lists the sleep timers.
function openSleep() {
    const set = (minutes, chapter) => {
        now.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
        now.sleepChapter = chapter ? now.chapter : -1;
        audio.volume = loudness();
        drawPlaying();
    };
    sheet(t('SleepTimer'), close => choices([
        [t('Off'), !now.sleepAt && now.sleepChapter < 0, () => set(0, false)],
        [t(isBook() ? 'SleepChapter' : 'SleepSong'), now.sleepChapter >= 0, () => set(0, true)],
        ...SLEEPS.map(minutes => [t('SleepMinutes', minutes), false, () => set(minutes, false)])
    ], close));
}

// markChapter
// Marks the chapter that plays in the open list.
function markChapter() {
    document.querySelectorAll('dialog[open] .chapters button').forEach((row, i) => {
        if (i === now.chapter) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
    });
}

// openChapters
// Lists the chapters, and stays open so one can be tried after another.
function openChapters() {
    sheet(t(isBook() ? 'Chapters' : 'Songs'), () => chapterList(now.work, seek), true);
}

// skipButton
// A round arrow with the seconds it skips inside it.
export function skipButton(name, label, seconds, onclick) {
    const button = iconButton(name, label, () => {
        onclick();
        if (!isStill()) button.querySelector('svg').animate([{ rotate: (name === 'back' ? -50 : 50) + 'deg' }, { rotate: '0deg' }], { duration: 350, easing: 'ease-out' });
    }, 'skip');
    button.append(h('small', { 'aria-hidden': 'true' }, String(seconds)));
    return button;
}

// paintSlider
// Fills a slider up to its value.
export function paintSlider(slider) {
    slider.style.setProperty('--fill', (slider.max > 0 ? slider.value / slider.max * 100 : 0) + '%');
}

// swapIcon
// Gives a button another symbol and name, and leaves it alone when they are the ones it has.
export function swapIcon(button, name, label) {
    if (button.title === label) return;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(icon(name));
    pop(button.firstChild);
}

// drawClock
// Moves the times and the slider, wherever playback shows.
function drawClock() {
    if (!now.work || now.chapter < 0) return;
    const at = position();
    const { name, start, end } = now.work.chapters[now.chapter];
    const line = mini.querySelector('.name');
    if (line) {
        line.textContent = name;
        line.nextSibling.textContent = lineOf();
        mini.querySelector('.bar i').style.width = (isBook() ? at / total() : (at - start) / Math.max(end - start, 0.1)) * 100 + '%';
    }
    if (!parts) return;
    parts.chapter.textContent = name;
    parts.line.textContent = lineOf();
    parts.left.textContent = '-' + clock(Math.ceil((end - Math.floor(at)) / now.speed));
    parts.whole.textContent = !isBook() ? '' : total() - at < 1 ? t('Finished') : t('LeftInBook', length((total() - at) / now.speed));
    if (!dragging) {
        parts.at.textContent = clock(at - start);
        parts.slider.max = Math.max(1, Math.floor(end - start));
        parts.slider.value = Math.floor(at - start);
        parts.slider.setAttribute('aria-valuetext', clock(at - start));
        paintSlider(parts.slider);
    }
    const minutes = now.sleepAt ? Math.max(1, Math.ceil((now.sleepAt - Date.now()) / 60000)) : 0;
    const chapter = now.sleepChapter >= 0;
    if (parts.all) drawChapterBar(parts.all, parts.count, now.chapter);
    if (parts.sleep) setTool(parts.sleep, 'moon', minutes ? t('SleepMinutes', minutes) : t(!chapter ? 'SleepTimer' : isBook() ? 'SleepChapter' : 'SleepSong'), minutes || chapter);
}

// setTool
// Writes the state of one of the buttons under the controls.
function setTool(button, name, label, on) {
    if (button.dataset.label === label) return;
    button.dataset.label = label;
    button.classList.toggle('on', !!on);
    button.replaceChildren(icon(name), label);
}

// drawPlaying
// Shows whether something plays, on the player, in the bar, and to the view that is open.
function drawPlaying() {
    if ('mediaSession' in navigator && !watching()) navigator.mediaSession.playbackState = !now.work ? 'none' : playing() ? 'playing' : 'paused';
    // The next book or album in line brings its own cover, chapters, and buttons.
    if (parts && now.work && parts.work !== now.work) {
        document.querySelector('.player')?.replaceWith(playerView());
        return;
    }
    if (parts && now.work) {
        swapIcon(parts.play, playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'));
        if (parts.speed) setTool(parts.speed, 'speed', now.speed + '×', now.speed !== 1);
        if (parts.mark) setTool(parts.mark, 'mark', t('Bookmark'), false);
        if (parts.repeat) setTool(parts.repeat, repeats === 'One' ? 'once' : 'repeat', t({ Off: 'Repeat', All: 'RepeatAll', One: 'RepeatOne' }[repeats]), repeats !== 'Off');
        if (parts.favorite) {
            parts.favorite.classList.toggle('on', isFavorite());
            swapIcon(parts.favorite, isFavorite() ? 'favorite' : 'heart', t(isFavorite() ? 'RemoveFavorite' : 'AddFavorite'));
        }
    }
    drawMini();
    tell('playing');
}

let bar = null;

// drawMini
// The bar over the tabs that shows what plays, on every view but the players.
export function drawMini() {
    mini.hidden = !now.work || !session || ['#/player', '#/watch'].includes(location.hash) || location.hash.startsWith('#/read/');
    // What it shows stays while it slides away.
    if (mini.hidden) return;
    // It is built once for what plays, so no button is replaced under a finger.
    if (bar?.work !== now.work) {
        const book = isBook();
        bar = { work: now.work, play: iconButton(playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'), toggle, 'play') };
        mini.replaceChildren(progressBar(0), h('div', { className: 'line' },
            h('button', { type: 'button', className: 'open', 'aria-label': t('OpenPlayer'), onclick: () => go('#/player') }, cover(now.work), h('div', { className: 'text' }, h('b', { className: 'name' }), h('span', { className: 'quiet small' }))),
            ...shown([book && iconButton('back', t('SkipBack', backBy()), () => seek(position() - backBy())), bar.play, !book && iconButton('next', t('Next'), () => skipChapter(1)), iconButton('stop', t('StopPlaying'), stop)])));
    }
    swapIcon(bar.play, playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'));
    drawClock();
}

// ---- Keys

document.addEventListener('keydown', event => {
    if (!now.work || !parts || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
    const { key, target } = event;
    // A focused button or slider answers these keys itself.
    if (target.closest('input, textarea, select') || (key === ' ' && target.closest('button, a'))) return;
    const [back, forward] = isBook() ? [backBy(), forwardBy()] : [10, 10];
    const act = {
        ' ': toggle, k: toggle, ArrowLeft: () => seek(position() - back), ArrowRight: () => seek(position() + forward), n: () => skipChapter(1), p: () => skipChapter(-1),
        '[': () => isBook() && setSpeed(now.speed - 0.05), ']': () => isBook() && setSpeed(now.speed + 0.05), m: () => { audio.muted = !audio.muted; }, Escape: goBack
    }[key];
    if (!act) return;
    event.preventDefault();
    act();
});
bus.addEventListener('signedOut', () => { queue = []; });
