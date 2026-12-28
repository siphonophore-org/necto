// necto_app_player.js
// Plays inside the app: books and music with their own player and the lock screen, and films with one set of controls on every device.

import { HttpError, IS_IOS, ROOT, choices, clock, go, goBack, h, icon, iconButton, isStill, length, menuSheet, pop, progressBar, readJson, server, session, settings, sheet, shown, t, tell, toast } from './core.js?v={{VERSION}}';
import { fade, fillFrame } from './fade.js?v={{VERSION}}';
import { coverOf, dropMark, fileOf, keepMark, openFiles, saved, withMark } from './downloads.js?v={{VERSION}}';
import { TICKS, chapterAt, deviceProfile, laterPlace, markOf, partAt, startOf, trackNames } from './media.js?v={{VERSION}}';

const SAVE_EVERY = 10000;
const STEP = 10;
const HIDE_AFTER = 3000;
const SPEEDS = [0.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5];
const SLEEPS = [5, 10, 15, 30, 45, 60];
export const QUALITIES = [8, 4, 2, 1];
// How far the buttons in a book skip, in seconds, which the listener picks.
export const SKIPS = [10, 15, 30, 45, 60];
export const backBy = () => settings().back || 15;
export const forwardBy = () => settings().forward || 30;
const FRESH = 600000;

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

const nothing = () => ({ work: null, part: -1, target: null, last: 0, speed: 1, started: false, broken: false, chapter: -1, sleepAt: 0, sleepChapter: -1, reported: null, converted: new Set() });
const now = { savedAt: 0, retriedAt: 0, ...nothing() };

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
    if (now.work?.id === work.id && now.work.parts.every((part, i) => part.id === work.parts[i]?.id)) {
        if (at !== undefined) seek(at);
        resume();
        return;
    }
    stop();
    Object.assign(now, { work, speed: (work.kind === 'book' && placeOf(work.id, work.place)?.Speed) || 1 });
    loadPart(at || 0, true);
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
    audio.play().catch(() => drawPlaying());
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
    const next = now.work.parts[now.part + 1];
    if (next) {
        now.last = startsAt(next);
        loadPart(now.last, true);
        return;
    }
    now.last = total();
    now.target = null;
    save(true);
    report('Stopped');
    pause();
    drawPlaying();
}

// stop
// Stops, saves the place, and closes the player.
export function stop() {
    if (!now.work) return;
    if (now.started) save();
    report('Stopped');
    Object.assign(now, nothing());
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    drawPlaying();
}

// failed
// Asks Jellyfin to convert a file the browser cannot read. A stream that breaks, such as after a change of network, loads again once, and then waits paused at its place.
function failed() {
    if (!now.work || now.broken) return;
    const part = now.work.parts[now.part];
    now.target = position();
    if (audio.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED && !now.converted.has(part.id)) {
        now.converted.add(part.id);
        loadPart(now.target, true);
        return;
    }
    now.broken = true;
    if (now.started && Date.now() - now.retriedAt > 30000) {
        now.retriedAt = Date.now();
        loadPart(now.target, true);
        return;
    }
    pause();
    toast(t('PlayFailed'));
    drawPlaying();
}

// save
// Keeps the place in a book on this device at once, and sends it to the server.
export function save(finished = false) {
    if (!isBook() || !now.started) return;
    now.savedAt = Date.now();
    keepPlace(now.work.id, { Position: Math.round(position() * TICKS), Finished: finished, Speed: now.speed, At: new Date().toISOString() }, true);
    syncPlaces();
}

// send
// Tells Jellyfin what is playing, so its dashboard and other apps follow along.
function send(kind, body) {
    const tellIt = { Started: server.started, Progress: server.progress, Stopped: server.stopped }[kind];
    return tellIt({ CanSeek: true, ...body });
}

// report
// Tells Jellyfin what plays and where.
function report(kind) {
    const part = now.work?.parts[now.part];
    if (!part || (kind !== 'Started' && now.reported !== part.id)) return;
    now.reported = kind === 'Stopped' ? null : part.id;
    const at = Math.min(Math.max(Math.round(position() * TICKS) - part.start, 0), part.ticks);
    send(kind, { ItemId: part.id, MediaSourceId: part.id, PositionTicks: at, IsPaused: audio.paused, PlayMethod: now.converted.has(part.id) ? 'Transcode' : 'DirectPlay' })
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
    if (now.sleepAt && Date.now() >= now.sleepAt) sleep();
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
    drawPlaying();
}

// ---- The lock screen

const coverSource = work => coverOf(work.id) || (work.image && ROOT + work.image);
const lineOf = () => (isBook() ? now.work.title : now.work.parts[now.part].line || now.work.title);

// describe
// Names what plays on the lock screen, with its own chapter or song as the length to seek in.
function describe() {
    if (!('mediaSession' in navigator)) return;
    const { work } = now;
    const cover = coverSource(work);
    navigator.mediaSession.metadata = new MediaMetadata({
        title: work.chapters[now.chapter].name,
        artist: isBook() ? work.line || work.title : now.work.parts[now.part].line,
        album: work.title,
        artwork: cover ? [{ src: cover, sizes: '600x600' }] : []
    });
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
function setHandlers(handlers) {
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
    if (!now.work || now.target !== null || audio.readyState === 0) return;
    const part = now.work.parts[now.part];
    // A file can run a little longer than Jellyfin measured, and still belongs to its own chapter.
    now.last = startsAt(part) + Math.min(audio.currentTime, Math.max(part.ticks / TICKS - 0.1, 0));
    // An iPhone in the background can end the app's sound with the file, so the next file starts just before.
    if (IS_IOS && document.hidden && playing() && now.work.parts[now.part + 1] && audio.duration - audio.currentTime < 0.35) advance();
    else tick();
});
audio.addEventListener('playing', () => {
    now.started = true;
    takeControls();
    describe();
    report(now.reported === now.work?.parts[now.part].id ? 'Progress' : 'Started');
    drawPlaying();
});
audio.addEventListener('pause', () => {
    if (!now.work || audio.ended) return;
    save();
    report('Progress');
    describePosition();
    drawPlaying();
});
audio.addEventListener('ended', () => now.work && advance());
audio.addEventListener('error', () => audio.getAttribute('src') && failed());

// ---- The player on screen

// The shapes of the covers drawn so far, so one drawn again has its own from the start.
const shapes = new Map();

// cover
// A work's cover, or its title without one.
function cover(work) {
    const src = coverSource(work);
    const element = fade(h('div', { className: 'art square' }, work.title, src && h('img', {
        src, alt: '', decoding: 'sync',
        // The full player takes on the cover's own shape.
        onload: event => {
            shapes.set(src, event.target.naturalWidth / event.target.naturalHeight || 1);
            event.target.parentElement?.style.setProperty('--own', shapes.get(src));
            if (work.kind === 'book') fillFrame(event.target);
        },
        onerror: event => event.target.remove()
    })), { Id: work.id, Name: work.title }, !src);
    const own = src && (shapes.get(src) || work.ratio);
    if (own) element.style.setProperty('--own', own);
    return element;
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

// playerView
// The full screen player for what is playing.
export function playerView() {
    const { work } = now;
    const book = isBook();
    parts = {
        chapter: h('h1'), line: h('p', { className: 'quiet' }), at: h('span'), left: h('span'), whole: h('p', { className: 'quiet small' }),
        slider: h('input', {
            type: 'range', min: 0, step: 1, 'aria-label': t('Seek'),
            oninput: event => { dragging = true; parts.at.textContent = clock(Number(event.target.value)); paintSlider(parts.slider); },
            onchange: event => { dragging = false; seek(now.work.chapters[now.chapter].start + Number(event.target.value)); }
        }),
        play: iconButton(playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'), toggle, 'play'),
        speed: h('button', { type: 'button', onclick: openSpeed }), sleep: h('button', { type: 'button', onclick: openSleep })
    };
    dragging = false;
    const glow = coverSource(work);
    const element = h('div', { className: 'player' },
        h('div', { className: 'glow' }, glow && h('img', { src: glow, alt: '', onerror: event => event.target.remove() })),
        h('div', { className: 'top' }, iconButton('down', t('Close'), goBack), h('span', { className: 'gap' }), iconButton('stop', t('StopPlaying'), () => { stop(); goBack(); })),
        h('div', { className: 'cover' }, cover(work)),
        h('div', { className: 'titles' }, parts.chapter, parts.line),
        h('div', {}, parts.slider, h('div', { className: 'times small quiet' }, parts.at, parts.whole, parts.left)),
        h('div', { className: 'controls' },
            iconButton('previous', t(book ? 'PreviousChapter' : 'Previous'), () => skipChapter(-1)),
            book && skipButton('back', t('SkipBack', backBy()), backBy(), () => seek(position() - backBy())), parts.play, book && skipButton('forward', t('SkipForward', forwardBy()), forwardBy(), () => seek(position() + forwardBy())),
            iconButton('next', t(book ? 'NextChapter' : 'Next'), () => skipChapter(1))),
        h('div', { className: 'tools' }, book && parts.speed, parts.sleep, h('button', { type: 'button', onclick: openChapters }, icon('list'), t(book ? 'Chapters' : 'Songs'))));
    drawPlaying();
    return element;
}

// closePlayer
// Lets go of the full player on screen. What plays goes on.
export function closePlayer() {
    parts = null;
}

// openSpeed
// Lists the speeds.
function openSpeed() {
    sheet(t('Speed'), close => choices(SPEEDS.map(speed => [speed + '×', speed === now.speed, () => {
        now.speed = speed;
        audio.defaultPlaybackRate = speed;
        audio.playbackRate = speed;
        describePosition();
        save();
        drawPlaying();
    }]), close));
}

// openSleep
// Lists the sleep timers.
function openSleep() {
    const set = (minutes, chapter) => {
        now.sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
        now.sleepChapter = chapter ? now.chapter : -1;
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
function skipButton(name, label, seconds, onclick) {
    const button = iconButton(name, label, () => {
        onclick();
        if (!isStill()) button.querySelector('svg').animate([{ rotate: (name === 'back' ? -50 : 50) + 'deg' }, { rotate: '0deg' }], { duration: 350, easing: 'ease-out' });
    }, 'skip');
    button.append(h('small', { 'aria-hidden': 'true' }, String(seconds)));
    return button;
}

// paintSlider
// Fills a slider up to its value.
function paintSlider(slider) {
    slider.style.setProperty('--fill', (slider.max > 0 ? slider.value / slider.max * 100 : 0) + '%');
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
    setTool(parts.sleep, 'moon', minutes ? t('SleepMinutes', minutes) : t(!chapter ? 'SleepTimer' : isBook() ? 'SleepChapter' : 'SleepSong'), minutes || chapter);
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
    if ('mediaSession' in navigator && !film) navigator.mediaSession.playbackState = !now.work ? 'none' : playing() ? 'playing' : 'paused';
    if (parts && now.work) {
        swapIcon(parts.play, playing() ? 'pause' : 'play', t(playing() ? 'Pause' : 'Play'));
        setTool(parts.speed, 'speed', now.speed + '×', now.speed !== 1);
    }
    drawMini();
    tell('playing');
}

let bar = null;

// drawMini
// The bar over the tabs that shows what plays, on every view but the players.
export function drawMini() {
    mini.hidden = !now.work || !session || ['#/player', '#/watch'].includes(location.hash);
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

// ---- Films

const video = h('video', { playsInline: true, preload: 'auto', 'x-webkit-airplay': 'allow' });
let film = null;
let prepared = null;

const can = type => !!video.canPlayType(type);

// readSource
// Asks Jellyfin how this device plays a film, or finds its download. A download the device cannot play only opens when the server is out of reach.
//
// Inputs
// item [object]: The film.
// options [object]: The sound track, the subtitles, and the most megabits a second that the viewer picked, and convert after the file itself failed.
// at [number]: Where it starts, in seconds.
//
// Output
// [Promise<object>]: Its address, its media source, its subtitles, and the play session.
async function readSource(item, options, at) {
    const record = saved.get(item.Id);
    if (record?.complete && !options.convert && (record.plays || !await server.publicInfo().catch(() => null))) {
        await openFiles(item.Id);
        const source = { Id: item.Id, MediaStreams: [] };
        return { url: fileOf(item.Id), local: true, source, subtitle: options.subtitle ?? -1, tracks: record.subtitles.map(s => ({ index: s.index, label: s.label, language: s.language, url: URL.createObjectURL(new Blob([s.text], { type: 'text/vtt' })) })) };
    }
    const answer = await server.playbackInfo(item.Id, {
        DeviceProfile: deviceProfile(can, IS_IOS, options.megabits && options.megabits * 1000000), MaxStreamingBitrate: options.megabits ? options.megabits * 1000000 : 120000000,
        StartTimeTicks: Math.round(at * TICKS), AudioStreamIndex: options.audio, SubtitleStreamIndex: options.subtitle, MediaSourceId: options.audio === undefined && options.subtitle === undefined ? undefined : item.Id,
        EnableDirectPlay: !options.convert, EnableDirectStream: true, EnableTranscoding: true, AutoOpenLiveStream: false
    });
    const source = answer.MediaSources[0];
    const direct = source?.SupportsDirectPlay && !options.convert;
    const subtitles = source?.MediaStreams.filter(s => s.Type === 'Subtitle') || [];
    const names = trackNames(subtitles);
    return {
        source, play: answer.PlaySessionId, direct,
        subtitle: options.subtitle ?? source?.DefaultSubtitleStreamIndex ?? -1,
        url: direct ? server.mediaAddress('Videos/' + item.Id + '/stream', { static: true, mediaSourceId: source.Id }) : source?.TranscodingUrl ? server.address(source.TranscodingUrl.replace(/^\//, '')) : null,
        tracks: subtitles.filter(s => s.DeliveryMethod === 'External').map(s => ({ index: s.Index, label: names.get(s.Index), language: s.Language || '', url: server.address(s.DeliveryUrl.replace(/^\//, '')) }))
    };
}

// chosen
// How a film starts, in the quality the viewer chose.
const chosen = () => ({ megabits: settings().megabits });

// readOwnFile
// Reads a film's own file, whatever quality the viewer chose to play in.
export const readOwnFile = item => readSource(item, {}, 0);

// prepareFilm
// Reads how a film plays before it is tapped, since a phone only starts it inside the tap.
export function prepareFilm(item) {
    const at = startOf(item);
    if (prepared?.item.Id === item.Id && prepared.at === at && Date.now() - prepared.since < FRESH) return prepared.promise;
    const mine = { item, at, since: Date.now(), info: null };
    mine.promise = readSource(item, chosen(), at).then(info => { mine.info = info; return info; });
    mine.promise.catch(() => { if (prepared === mine) prepared = null; });
    prepared = mine;
    return mine.promise;
}

// forgetPrepared
// Drops the film that was made ready to play.
export function forgetPrepared() {
    prepared = null;
}

// playFilm
// Plays a film from a place in seconds, and what follows it.
//
// Inputs
// item [object]: The film.
// at [number]: Where it starts.
// queue [Array<object>]: The films after it. The next episode follows an episode without one.
export function playFilm(item, at, queue = []) {
    stop();
    stopFilm();
    film = { item, queue, options: chosen(), at, started: false, savedAt: 0, info: null, next: null, failed: false };
    video.defaultPlaybackRate = video.playbackRate = 1;
    setBusy(true);
    const mine = film;
    const ready = prepared?.item.Id === item.Id && prepared.info;
    if (ready) startFilm(ready, at);
    else prepareFilm(item).then(info => film === mine && startFilm(info, at)).catch(() => film === mine && filmFailed());
    prepared = null;
    findNext(mine);
    if (location.hash !== '#/watch') go('#/watch');
    else drawWatch();
}

// findNext
// Finds what follows: the film's other parts, the rest of its list, or the next episode.
async function findNext(mine) {
    const { item, queue } = mine;
    try {
        if (item.PartCount > 1) queue.unshift(...await server.parts(item.Id));
        else if (!queue.length && item.Type === 'Episode' && item.SeriesId) queue.push(...(await server.episodes({ seriesId: item.SeriesId, startItemId: item.Id, limit: 2, isMissing: false })).slice(1, 2));
    } catch {
        // Without the server, the film ends on its own.
    }
    mine.next = queue[0] || null;
    if (film === mine) drawWatch();
}

// startFilm
// Starts a film at a place, once the server has said how to play it.
function startFilm(info, at) {
    film.info = info;
    film.at = at;
    film.failed = !info.url;
    drawWatch();
    if (!info.url) return;
    film.target = at;
    video.replaceChildren(...info.tracks.map(track => h('track', { kind: 'subtitles', src: track.url, label: track.label, srclang: track.language, default: track.index === info.subtitle })));
    video.src = info.url;
    setBusy(true);
    // A phone may refuse to start on its own, and then the play button waits.
    video.play().catch(() => setBusy(false));
    if ('mediaSession' in navigator) {
        const { item } = film;
        const image = coverOf(item.Id);
        setHandlers({
            seekbackward: detail => seekFilm(filmAt() - (detail.seekOffset || STEP)), seekforward: detail => seekFilm(filmAt() + (detail.seekOffset || STEP)), seekto: detail => seekFilm(detail.seekTime),
            previoustrack: null, nexttrack: null, play: () => video.play(), pause: () => video.pause()
        });
        navigator.mediaSession.metadata = new MediaMetadata({ title: item.Name, artist: item.SeriesName || '', artwork: image ? [{ src: image }] : [] });
    }
}

// restartFilm
// Reads a film again with other options, at the same place.
async function restartFilm(options) {
    const mine = film;
    const at = film.at;
    tellFilm('Stopped');
    Object.assign(film.options, options);
    video.pause();
    try {
        const info = await readSource(film.item, film.options, at);
        if (film === mine) startFilm(info, at);
    } catch {
        if (film === mine) filmFailed();
    }
}

// filmFailed
// Says that a film could not play here.
function filmFailed() {
    film.failed = true;
    setBusy(false);
    drawWatch();
}

// tellFilm
// Tells Jellyfin where a film is, or keeps it on the device while the server is out of reach.
function tellFilm(kind) {
    if (!film?.started) return;
    const { item, info, at } = film;
    if (kind === 'Stopped') film.started = false;
    film.savedAt = Date.now();
    const whole = item.RunTimeTicks ? item.RunTimeTicks / TICKS : video.duration;
    const mark = markOf(at, whole, new Date().toISOString());
    // A phone can end the app at any time, so the place is kept here first and dropped once the server has it.
    keepMark(item.Id, mark);
    send(kind, {
        ItemId: item.Id, MediaSourceId: info.source.Id, PlaySessionId: info.play, PositionTicks: Math.round(at * TICKS), IsPaused: video.paused,
        PlayMethod: info.direct || info.local ? 'DirectPlay' : 'Transcode', AudioStreamIndex: film.options.audio ?? info.source.DefaultAudioStreamIndex, SubtitleStreamIndex: info.subtitle
    }).then(() => {
        dropMark(item.Id);
        if (kind === 'Stopped') tell('played');
    }).catch(() => kind === 'Stopped' && tell('played'));
}

// stopFilm
// Ends the film, when its view closes or another one starts.
export function stopFilm() {
    if (!film) return;
    tellFilm('Stopped');
    film.info?.local && film.info.tracks.forEach(track => URL.revokeObjectURL(track.url));
    film = null;
    clearTimeout(hideTimer);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    video.pause();
    video.replaceChildren();
    video.removeAttribute('src');
    video.load();
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
}

export const saveFilm = () => tellFilm('Progress');
export const watching = () => !!film;

// playNext
// Plays the next film in the queue.
function playNext() {
    const { next, queue } = film;
    playFilm(withMark(next), startOf(withMark(next)), queue.slice(1));
}

video.addEventListener('loadedmetadata', () => {
    if (film?.target > 0.5) video.currentTime = film.target;
    else if (film) film.target = null;
});
video.addEventListener('seeked', () => { if (film) film.target = null; setBusy(false); });
video.addEventListener('timeupdate', () => {
    if (!film?.started || film.target != null) return;
    film.at = video.currentTime;
    if (!video.paused && Date.now() - film.savedAt > SAVE_EVERY) tellFilm('Progress');
});
video.addEventListener('playing', () => {
    if (!film) return;
    setBusy(false);
    showPanel();
    const kind = film.started ? 'Progress' : 'Started';
    film.started = true;
    tellFilm(kind);
});
video.addEventListener('pause', () => film && !video.ended && tellFilm('Progress'));
video.addEventListener('ended', () => {
    if (!film) return;
    film.at = Number.isFinite(video.duration) ? video.duration : film.at;
    if (film.next) playNext();
    else goBack();
});
video.addEventListener('error', () => {
    if (!film || !video.getAttribute('src')) return;
    // The file itself can hold something the browser cannot play, and Jellyfin can still convert it.
    if (film.info.direct || film.info.local) restartFilm({ convert: true });
    else filmFailed();
});

// ---- The film's controls

const watch = h('div', { className: 'watch' });
const showsFull = document.fullscreenEnabled || IS_IOS;
let hideTimer = 0;
let draggingFilm = false;

const filmAt = () => film?.target ?? video.currentTime;
const filmLength = () => Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (film?.item.RunTimeTicks || 0) / TICKS;

// seekFilm
// Moves a film to a place.
function seekFilm(to) {
    if (!film?.info) return;
    film.target = Math.min(Math.max(to, 0), Math.max(filmLength() - 1, 0));
    // Without the film's details yet, it starts there once they arrive.
    if (video.readyState) video.currentTime = film.target;
    drawFilm();
}

// toggleFilm
// Plays or pauses a film.
function toggleFilm() {
    if (!film?.info?.url) return;
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
}

// toggleFull
// Fills the screen with the controls too, or with the phone's own player on an iPhone, which allows nothing else.
function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (watch.requestFullscreen) watch.requestFullscreen().catch(() => undefined);
    else video.webkitEnterFullscreen?.();
}

// togglePicture
// Moves a film into its own small window, or back.
function togglePicture() {
    if (video.webkitSetPresentationMode) video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
    else if (document.pictureInPictureElement) document.exitPictureInPicture();
    else video.requestPictureInPicture().catch(() => undefined);
}

const panel = {
    title: h('div', { className: 'text' }),
    next: iconButton('next', t('Next'), () => playNext()),
    tune: iconButton('tune', t('Settings'), () => openOptions()),
    play: iconButton('play', t('Play'), toggleFilm, 'play'),
    at: h('span'),
    whole: h('span', { className: 'quiet' }),
    slider: h('input', {
        type: 'range', min: 0, step: 1, 'aria-label': t('Seek'),
        oninput: () => { draggingFilm = true; drawFilm(); showPanel(); },
        onchange: event => { draggingFilm = false; seekFilm(Number(event.target.value)); }
    }),
    mute: iconButton('volume', t('Mute'), () => { video.muted = !video.muted; }),
    volume: h('input', { type: 'range', min: 0, max: 1, step: 0.05, className: 'volume', 'aria-label': t('Volume'), oninput: event => { video.muted = false; video.volume = Number(event.target.value); } }),
    airplay: iconButton('airplay', t('AirPlay'), () => video.webkitShowPlaybackTargetPicker()),
    picture: iconButton('picture', t('PictureInPicture'), togglePicture),
    full: iconButton('full', t('Fullscreen'), toggleFull)
};
panel.airplay.hidden = true;
panel.full.hidden = !showsFull;
watch.append(video, h('div', { className: 'panel' },
    h('div', { className: 'top' }, iconButton('close', t('Close'), goBack), panel.title, panel.next, panel.tune),
    h('div', { className: 'controls' },
        skipButton('back', t('SkipBack', STEP), STEP, () => seekFilm(filmAt() - STEP)), panel.play,
        skipButton('forward', t('SkipForward', STEP), STEP, () => seekFilm(filmAt() + STEP))),
    h('div', { className: 'under' }, panel.slider,
        h('div', { className: 'line' }, h('div', { className: 'clock small' }, panel.at, ' / ', panel.whole), panel.mute, panel.volume, panel.airplay, panel.picture, panel.full))));

// setBusy
// Shows or hides the mark that a film is loading.
function setBusy(busy) {
    watch.classList.toggle('busy', busy);
}

// swapIcon
// Gives a button another symbol and name, and leaves it alone when they are the ones it has.
function swapIcon(button, name, label) {
    if (button.title === label) return;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(icon(name));
    pop(button.firstChild);
}

// drawFilm
// Moves the clock and the slider, and matches the buttons to the film.
function drawFilm() {
    if (!film) return;
    const { slider } = panel;
    slider.max = Math.max(Math.floor(filmLength()), 1);
    if (!draggingFilm) slider.value = filmAt();
    paintSlider(slider);
    panel.at.textContent = clock(draggingFilm ? Number(slider.value) : filmAt());
    panel.whole.textContent = clock(filmLength());
    slider.setAttribute('aria-valuetext', panel.at.textContent);
    swapIcon(panel.play, video.paused ? 'play' : 'pause', t(video.paused ? 'Play' : 'Pause'));
    const silent = video.muted || !video.volume;
    swapIcon(panel.mute, silent ? 'muted' : 'volume', t(silent ? 'Unmute' : 'Mute'));
    panel.volume.value = video.muted ? 0 : video.volume;
    panel.volume.style.setProperty('--fill', panel.volume.value * 100 + '%');
    swapIcon(panel.full, document.fullscreenElement ? 'small' : 'full', t(document.fullscreenElement ? 'ExitFullscreen' : 'Fullscreen'));
}

// showPanel
// Shows the controls, and hides them again after a moment without a touch.
function showPanel() {
    watch.classList.remove('idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
        if (!film || video.paused) return;
        if (draggingFilm || document.querySelector('dialog[open]')) showPanel();
        else watch.classList.add('idle');
    }, HIDE_AFTER);
}

let pointer = 'mouse';
watch.addEventListener('pointerdown', event => { pointer = event.pointerType; });
watch.addEventListener('pointermove', event => event.pointerType === 'mouse' && showPanel());
watch.addEventListener('focusin', showPanel);
watch.addEventListener('click', event => {
    if (event.target.closest('button, input, a')) {
        showPanel();
    } else if (pointer === 'mouse') {
        toggleFilm();
        showPanel();
    } else if (watch.classList.contains('idle')) {
        showPanel();
    } else {
        // A tap beside the buttons clears them away, also while paused.
        clearTimeout(hideTimer);
        watch.classList.add('idle');
    }
});
document.addEventListener('keydown', event => {
    if (!film || !watch.isConnected || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
    showPanel();
    const { key, target } = event;
    // A focused button or slider answers these keys itself.
    if ((key === ' ' && target.closest('button, a')) || (key.startsWith('Arrow') && target.closest('input'))) return;
    const act = {
        ' ': toggleFilm, k: toggleFilm, ArrowLeft: () => seekFilm(filmAt() - STEP), ArrowRight: () => seekFilm(filmAt() + STEP),
        f: () => showsFull && toggleFull(), m: () => { video.muted = !video.muted; }, Escape: () => document.fullscreenElement || goBack()
    }[key];
    if (!act) return;
    event.preventDefault();
    act();
});
for (const name of ['timeupdate', 'durationchange', 'play', 'pause', 'seeking', 'seeked', 'volumechange']) video.addEventListener(name, drawFilm);
video.addEventListener('pause', showPanel);
video.addEventListener('waiting', () => setBusy(true));
video.addEventListener('webkitplaybacktargetavailabilitychanged', event => { panel.airplay.hidden = event.availability !== 'available'; });
document.addEventListener('fullscreenchange', drawFilm);

// watchView
// The full screen view a film plays in.
export function watchView() {
    drawWatch();
    showPanel();
    return watch;
}

// drawWatch
// Names the film and shows what it offers, or why it does not play. The video itself never moves, since that would stop it.
function drawWatch() {
    if (!film) return;
    const { item, info, next, failed } = film;
    const place = item.Type === 'Episode' && item.IndexNumber != null ? 'S' + item.ParentIndexNumber + ':E' + item.IndexNumber + ' ' : '';
    panel.title.replaceChildren(...shown([h('b', {}, item.SeriesName || item.Name), item.SeriesName && h('span', { className: 'quiet small' }, place + item.Name)]));
    panel.next.hidden = !next;
    panel.tune.hidden = !info?.url;
    panel.picture.hidden = !(document.pictureInPictureEnabled || video.webkitSupportsPresentationMode?.('picture-in-picture'));
    watch.classList.toggle('failed', failed);
    watch.querySelector('.problem')?.remove();
    if (failed) {
        watch.append(h('div', { className: 'problem' }, h('p', {}, t('FilmFailed')),
            h('div', { className: 'actions' },
                h('button', { type: 'button', className: 'button main', onclick: () => { film.failed = false; restartFilm({}); } }, t('Retry')),
                jellyfinLink(item))));
    }
    drawFilm();
}

// jellyfinLink
// A button that opens an item in Jellyfin itself.
export function jellyfinLink(item) {
    return h('a', { className: 'button', href: ROOT + 'web/#/details?id=' + item.Id + '&serverId=' + item.ServerId, target: '_blank', rel: 'noopener' }, t('OpenInJellyfin'));
}

// setSubtitle
// Shows other subtitles. Those Jellyfin draws into the picture need the film converted again.
function setSubtitle(index) {
    const { info } = film;
    const text = i => i < 0 || info.tracks.some(track => track.index === i);
    if (!text(index) || !text(info.subtitle)) {
        restartFilm({ subtitle: index });
        return;
    }
    info.subtitle = index;
    film.options.subtitle = index;
    [...video.textTracks].forEach((track, i) => { track.mode = info.tracks[i]?.index === index ? 'showing' : 'disabled'; });
}

// openOptions
// The sound track, the subtitles, the speed, and the quality of the film.
function openOptions() {
    const { info, options } = film;
    const streams = info.source.MediaStreams;
    const sounds = streams.filter(s => s.Type === 'Audio');
    const named = trackNames(sounds);
    const written = streams.filter(s => s.Type === 'Subtitle');
    const subtitles = info.local ? new Map(info.tracks.map(track => [track.index, track.label])) : trackNames(written);
    const sound = options.audio ?? info.source.DefaultAudioStreamIndex ?? sounds[0]?.Index;
    const setSpeed = speed => { video.defaultPlaybackRate = video.playbackRate = speed; };
    const megabits = m => (m ? m + ' Mbps' : t('Auto'));
    menuSheet(t('Settings'), [
        sounds.length > 1 && { icon: 'volume', label: t('Audio'), value: named.get(sound), options: [...named].map(([index, name]) => [name, index === sound, () => restartFilm({ audio: index })]) },
        subtitles.size > 0 && { icon: 'subtitles', label: t('Subtitles'), value: subtitles.get(info.subtitle) || t('Off'), options: [[t('Off'), !subtitles.has(info.subtitle), () => setSubtitle(-1)], ...[...subtitles].map(([index, name]) => [name, index === info.subtitle, () => setSubtitle(index)])] },
        { icon: 'speed', label: t('Speed'), value: video.playbackRate + '×', options: SPEEDS.map(speed => [speed + '×', speed === video.playbackRate, () => setSpeed(speed)]) },
        !info.local && { icon: 'quality', label: t('Quality'), value: megabits(options.megabits), options: [null, ...QUALITIES].map(m => [megabits(m), (options.megabits || null) === m, () => restartFilm({ megabits: m })]) }
    ].filter(Boolean));
}
