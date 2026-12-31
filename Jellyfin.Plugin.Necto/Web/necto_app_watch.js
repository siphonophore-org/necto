// necto_app_watch.js
// Plays films inside the app, with one set of controls on every device.

import { IS_IOS, ROOT, clock, go, goBack, h, icon, iconButton, isStill, layout, menuSheet, saveSettings, server, settings, sheet, shown, t, tell, toast } from './core.js?v={{VERSION}}';
import { appButton } from './buttons.js?v={{VERSION}}';
import { coverOf, dropMark, fileOf, keepMark, openFiles, saved, withMark } from './downloads.js?v={{VERSION}}';
import { TICKS, chapterAt, deviceProfile, markOf, skipAt, startOf, trackNames, trickplayOf } from './media.js?v={{VERSION}}';
import { NO_CONTROLS, SPEEDS, announce, forgetArtwork, has, paintSlider, send, setHandlers, skipButton, stop, swapIcon } from './player.js?v={{VERSION}}';
import { art, tilePicture } from './poster.js?v={{VERSION}}';
import { fill } from './template.js?v={{VERSION}}';

const SAVE_EVERY = 10000;
const STEP = 10;
const HIDE_AFTER = 3000;
const FRESH = 600000;
export const QUALITIES = [8, 4, 2, 1];
// How long the next film waits once the credits start, and how close to its end a film without marked credits offers it.
const NEXT_IN = 10;
const LAST_SECONDS = 20;
const DOUBLE_TAP = 300;
const HOLD = 500;
const LETTERS = ['Small', 'Medium', 'Large'];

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
    film = { item, queue, options: chosen(), at, started: false, savedAt: 0, info: null, next: null, failed: false, segments: [], chapters: [], trick: null, skipped: new Set(), held: false, broken: false, retriedAt: 0, nextAt: 0, offered: false };
    video.defaultPlaybackRate = video.playbackRate = 1;
    if (!IS_IOS) video.volume = settings().volume ?? 1;
    setBusy(true);
    readExtras(film);
    const mine = film;
    const ready = prepared?.item.Id === item.Id && prepared.info;
    if (ready) startFilm(ready, at);
    else prepareFilm(item).then(info => film === mine && startFilm(info, at)).catch(() => film === mine && filmFailed());
    prepared = null;
    findNext(mine);
    if (location.hash !== '#/watch') go('#/watch');
    else drawWatch();
}

// readExtras
// Reads what the film's own page may not have: its chapters, the pictures along its timeline, and its intro and credits.
async function readExtras(mine) {
    const [item, segments] = await Promise.all([server.item(mine.item.Id).catch(() => null), server.segments(mine.item.Id).catch(() => [])]);
    if (film !== mine) return;
    mine.segments = segments.map(segment => ({ id: segment.Id, type: segment.Type, start: segment.StartTicks / TICKS, end: segment.EndTicks / TICKS }));
    mine.chapters = (item?.Chapters || []).map(chapter => ({ name: chapter.Name, start: chapter.StartPositionTicks / TICKS }));
    mine.trick = item && trickplayOf(item);
    drawMarks();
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
    film.broken = false;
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
            previoustrack: null, nexttrack: null, play: () => { if (video.paused) toggleFilm(); }, pause: () => video.pause()
        });
        announce({ title: item.Name, artist: item.SeriesName || '' }, image);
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
    tellFilm('Stopped');
    film.failed = true;
    setBusy(false);
    drawWatch();
}

// tellFilm
// Tells Jellyfin where a film is, or keeps it on the device while the server is out of reach.
function tellFilm(kind, closing) {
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
    }, closing).then(() => {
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
    hideNext();
    panel.skip.hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    video.pause();
    video.replaceChildren();
    video.removeAttribute('src');
    video.load();
    forgetArtwork();
    setHandlers(NO_CONTROLS);
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
}

// leaveFilm
// Saves the place as the app goes out of sight, and stops on the server what is paused or closes, as in the audio player.
export const leaveFilm = closes => tellFilm(closes || video.paused ? 'Stopped' : 'Progress', true);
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
video.addEventListener('seeked', () => {
    if (film?.target != null) {
        film.at = video.currentTime;
        film.target = null;
    }
    setBusy(false);
});
video.addEventListener('timeupdate', () => {
    if (!film?.started || film.target != null) return;
    film.at = video.currentTime;
    followFilm();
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
video.addEventListener('pause', () => film && !video.ended && tellFilm(document.hidden ? 'Stopped' : 'Progress', document.hidden));
video.addEventListener('ended', () => {
    if (!film) return;
    film.at = Number.isFinite(video.duration) ? video.duration : film.at;
    if (film.next && !film.held && layout?.Player?.Next !== 'Off') playNext();
    else {
        tellFilm('Stopped');
        goBack();
    }
});
video.addEventListener('error', () => {
    if (!film || !video.getAttribute('src')) return;
    // A connection that broke is tried again as it was, once the film is meant to play.
    if (video.error?.code === MediaError.MEDIA_ERR_NETWORK) {
        film.broken = true;
        if (video.paused) return;
        if (film.started && Date.now() - film.retriedAt > 30000) {
            film.retriedAt = Date.now();
            restartFilm({});
            return;
        }
    }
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
    film.at = film.target = Math.min(Math.max(to, 0), Math.max(filmLength() - 1, 0));
    // Without the film's details yet, it starts there once they arrive.
    if (video.readyState) video.currentTime = film.target;
    drawFilm();
}

// toggleFilm
// Plays or pauses a film.
function toggleFilm() {
    if (!film?.info?.url) return;
    if (film.broken) restartFilm({});
    else if (video.paused) video.play().catch(() => undefined);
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

// The app's player can leave these out.
const TOOLS = { mute: 'Volume', volume: 'Volume', chapters: 'Chapters', list: 'Queue' };

const panel = {
    title: h('div', { className: 'text' }),
    next: iconButton('next', t('Next'), () => playNext()),
    list: iconButton('queue', t('Episodes'), () => openEpisodes()),
    chapters: iconButton('list', t('Chapters'), () => openFilmChapters()),
    skip: h('button', { type: 'button', className: 'button skip-part', hidden: true }),
    offer: h('div', { className: 'offer', hidden: true }),
    marks: h('div', { className: 'marks', 'aria-hidden': 'true' }),
    peek: h('div', { className: 'peek', hidden: true, 'aria-hidden': 'true' }),
    tune: iconButton('tune', t('Settings'), () => openOptions()),
    play: iconButton('play', t('Play'), toggleFilm, 'play'),
    at: h('span'),
    whole: h('span', { className: 'quiet' }),
    slider: h('input', {
        type: 'range', min: 0, step: 1, 'aria-label': t('Seek'),
        oninput: () => { draggingFilm = true; drawFilm(); showPanel(); peekAt(Number(panel.slider.value)); },
        onchange: event => { draggingFilm = false; panel.peek.hidden = true; seekFilm(Number(event.target.value)); }
    }),
    mute: iconButton('volume', t('Mute'), () => { video.muted = !video.muted; }),
    volume: h('input', { type: 'range', min: 0, max: 1, step: 0.05, className: 'volume', 'aria-label': t('Volume'), oninput: event => { video.muted = false; video.volume = Number(event.target.value); saveSettings({ volume: video.volume }); } }),
    airplay: iconButton('airplay', t('AirPlay'), () => video.webkitShowPlaybackTargetPicker()),
    picture: iconButton('picture', t('PictureInPicture'), togglePicture),
    full: iconButton('full', t('Fullscreen'), toggleFull)
};
panel.airplay.hidden = true;
panel.full.hidden = !showsFull;
watch.append(video, h('div', { className: 'panel' },
    h('div', { className: 'top' }, iconButton('close', t('Close'), goBack), panel.title, panel.list, panel.next, panel.tune),
    h('div', { className: 'controls' },
        skipButton('back', t('SkipBack', STEP), STEP, () => seekFilm(filmAt() - STEP)), panel.play,
        skipButton('forward', t('SkipForward', STEP), STEP, () => seekFilm(filmAt() + STEP))),
    h('div', { className: 'under' }, h('div', { className: 'timeline' }, panel.peek, panel.slider, panel.marks),
        h('div', { className: 'line' }, h('div', { className: 'clock small' }, panel.at, ' / ', panel.whole), panel.chapters, panel.mute, panel.volume, panel.airplay, panel.picture, panel.full))), panel.skip, panel.offer);
panel.slider.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || !film) return;
    const box = panel.slider.getBoundingClientRect();
    peekAt(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) * panel.slider.max);
});
panel.slider.addEventListener('pointerleave', () => { panel.peek.hidden = true; });
for (const name of Object.keys(TOOLS)) panel[name].dataset.tool = TOOLS[name];

// setBusy
// Shows or hides the mark that a film is loading.
function setBusy(busy) {
    watch.classList.toggle('busy', busy);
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
let lastTap = { at: 0, side: 0 };
let holding = 0;
let faster = null;

// sideOf
// Tells which side of the picture was touched: -1 for the left, 1 for the right, and 0 for the middle.
const sideOf = event => { const share = event.clientX / watch.clientWidth; return share < 0.35 ? -1 : share > 0.65 ? 1 : 0; };

// flash
// Says on the picture what a touch did.
function flash(text, side) {
    watch.querySelector('.flash')?.remove();
    const mark = h('div', { className: 'flash ' + (side < 0 ? 'before' : side > 0 ? 'after' : ''), 'aria-hidden': 'true' }, text);
    watch.append(mark);
    mark.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 700 }).finished.then(() => mark.remove(), () => mark.remove());
}

// letGo
// Returns to the usual speed after a finger held the picture.
function letGo() {
    clearTimeout(holding);
    if (faster === null) return;
    video.playbackRate = faster;
    faster = null;
}

watch.addEventListener('pointerdown', event => {
    pointer = event.pointerType;
    if (pointer !== 'touch' || event.target.closest('button, input, a')) return;
    holding = setTimeout(() => {
        if (!film || video.paused) return;
        faster = video.playbackRate;
        video.playbackRate = 2;
        flash('2×', 0);
    }, HOLD);
});
for (const name of ['pointerup', 'pointercancel']) watch.addEventListener(name, event => {
    // The tap that ends a hold does nothing else.
    if (faster !== null) lastTap = { at: event.timeStamp, side: 2 };
    letGo();
});
watch.addEventListener('contextmenu', event => pointer === 'touch' && event.preventDefault());
watch.addEventListener('pointermove', event => event.pointerType === 'mouse' && showPanel());
watch.addEventListener('focusin', showPanel);
watch.addEventListener('dblclick', event => pointer === 'mouse' && showsFull && !event.target.closest('button, input, a') && toggleFull());
watch.addEventListener('click', event => {
    if (event.target.closest('button, input, a')) {
        showPanel();
        return;
    }
    if (pointer === 'mouse') {
        toggleFilm();
        showPanel();
        return;
    }
    const side = sideOf(event);
    const quick = event.timeStamp - lastTap.at < DOUBLE_TAP;
    if (quick && lastTap.side === 2) return;
    if (quick && side && side === lastTap.side) {
        // Each further tap on the same side moves on.
        lastTap.at = event.timeStamp;
        lastTap.times++;
        seekFilm(filmAt() + side * STEP);
        flash((side < 0 ? '−' : '+') + t('Seconds', STEP * lastTap.times), side);
        watch.classList.add('idle');
        return;
    }
    lastTap = { at: event.timeStamp, side, times: 0 };
    if (watch.classList.contains('idle')) showPanel();
    else {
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
        j: () => seekFilm(filmAt() - STEP), l: () => seekFilm(filmAt() + STEP), n: () => film.next && playNext(), c: nextSubtitle,
        ArrowUp: () => turnUp(0.1), ArrowDown: () => turnUp(-0.1), '<': () => stepSpeed(-1), '>': () => stepSpeed(1),
        f: () => showsFull && toggleFull(), m: () => { video.muted = !video.muted; }, Escape: () => document.fullscreenElement || goBack()
    }[key] || (/^\d$/.test(key) && (() => seekFilm(filmLength() * key / 10)));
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
    panel.next.hidden = !next || !has('Skip');
    panel.list.hidden = !(item.Type === 'Episode' && item.SeriesId) || !has('Queue');
    panel.chapters.hidden = film.chapters.length < 2 || !has('Chapters');
    panel.mute.hidden = panel.volume.hidden = !has('Volume');
    watch.dataset.letters = settings().letters || 'Medium';
    fitFilm();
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
    return appButton('Jellyfin', 'outside', t('OpenInJellyfin'), ROOT + 'web/#/details?id=' + item.Id + '&serverId=' + item.ServerId);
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

// nextSubtitle
// Goes to the next subtitles, or to none after the last.
function nextSubtitle() {
    if (!film.info) return;
    const all = [-1, ...film.info.local ? film.info.tracks.map(track => track.index) : film.info.source.MediaStreams.filter(s => s.Type === 'Subtitle').map(s => s.Index)];
    if (all.length > 1) setSubtitle(all[(all.indexOf(film.info.subtitle) + 1) % all.length]);
}

// turnUp
// Changes the volume by a step.
function turnUp(by) {
    video.muted = false;
    video.volume = Math.min(Math.max(video.volume + by, 0), 1);
    saveSettings({ volume: video.volume });
}

const setSpeed = speed => { video.defaultPlaybackRate = video.playbackRate = speed; };

// stepSpeed
// Goes to the next slower or faster speed.
function stepSpeed(by) {
    const next = SPEEDS[Math.min(Math.max(SPEEDS.indexOf(video.playbackRate) + by, 0), SPEEDS.length - 1)];
    setSpeed(next);
    flash(next + '×', 0);
}

// ---- Along the film

// drawMarks
// Marks where the chapters start on the timeline.
function drawMarks() {
    if (!film) return;
    const whole = filmLength();
    panel.marks.replaceChildren(...!whole ? [] : film.chapters.filter(chapter => chapter.start > 0 && chapter.start < whole).map(chapter => {
        const mark = h('i');
        mark.style.left = chapter.start / whole * 100 + '%';
        return mark;
    }));
    panel.chapters.hidden = film.chapters.length < 2 || !has('Chapters');
}

// peekAt
// Shows the time, the chapter, and the picture at a place on the timeline.
function peekAt(at) {
    const { chapters, trick, item } = film;
    const name = chapters.length > 1 && chapters[chapterAt(chapters, at)].name;
    const scene = trick && !film.info?.local && tilePicture(trick, at, tile => server.mediaAddress('Videos/' + item.Id + '/Trickplay/' + trick.width + '/' + tile + '.jpg', { MediaSourceId: trick.source }));
    panel.peek.replaceChildren(...shown([scene, name && h('span', { className: 'small' }, name), h('b', { className: 'small' }, clock(at))]));
    panel.peek.hidden = false;
    // It stays inside the timeline at both ends.
    const [room, wide] = [panel.slider.clientWidth, panel.peek.offsetWidth];
    panel.peek.style.left = Math.min(Math.max(at / panel.slider.max * room - wide / 2, 0), Math.max(room - wide, 0)) + 'px';
}

const PART_NAMES = { Intro: 'SkipIntro', Recap: 'SkipRecap', Commercial: 'SkipCommercial', Preview: 'SkipPreview', Outro: 'SkipCredits' };

// followFilm
// Offers to skip the part that plays, and the next film once the credits start.
function followFilm() {
    const { Intros = 'Button', Next = 'Card' } = layout?.Player || {};
    const { at, segments, skipped, next } = film;
    const whole = filmLength();
    const part = Intros === 'Off' ? null : skipAt(segments, at);
    const credits = segments.find(segment => segment.type === 'Outro' && at >= segment.start && at < segment.end - 1);
    const offers = next && Next === 'Card' && !film.held && (credits || (whole > 120 && whole - at < LAST_SECONDS));
    if (part && Intros === 'Auto' && part.type !== 'Outro' && !skipped.has(part.id) && !video.paused) {
        skipped.add(part.id);
        seekFilm(part.end);
        toast(t('Skipped'));
    }
    const shows = part && !(part.type === 'Outro' && (offers || film.offered)) && PART_NAMES[part.type];
    if (shows && panel.skip.dataset.part !== part.id) {
        panel.skip.dataset.part = part.id;
        panel.skip.replaceChildren(icon('next'), h('span', {}, t(shows)));
        panel.skip.onclick = () => seekFilm(part.end);
    }
    panel.skip.hidden = !shows;
    if (offers) offerNext(credits, whole - at);
    else if (!credits && film.offered && whole - at > LAST_SECONDS) hideNext();
}

// offerNext
// Shows the next film with the seconds until it starts, and a way to stay.
function offerNext(credits, left) {
    const { next, item } = film;
    if (!film.offered) {
        film.offered = true;
        film.nextAt = film.at + (credits ? Math.min(NEXT_IN, left) : left);
        const place = next.IndexNumber != null && next.SeriesName ? next.IndexNumber + '. ' : '';
        panel.offer.replaceChildren(h('span', { className: 'quiet small' }, ''), art({ ...next, UserData: null }, 'wide'), h('b', {}, place + next.Name),
            h('div', { className: 'actions' }, h('button', { type: 'button', className: 'button', onclick: () => { film.held = true; hideNext(); } }, t('Cancel')), h('button', { type: 'button', className: 'button primary', onclick: playNext }, icon('play'), t('PlayNow'))));
        panel.offer.setAttribute('aria-label', next.Name);
    }
    // The clock is the film's own, so a pause holds it.
    const wait = Math.max(Math.ceil(film.nextAt - film.at), 0);
    panel.offer.firstChild.textContent = t(item.Type === 'Episode' ? 'NextEpisodeIn' : 'NextIn', wait);
    panel.offer.hidden = false;
    if (wait === 0 && credits && !video.paused) playNext();
}

function hideNext() {
    if (film) film.offered = false;
    panel.offer.hidden = true;
}

// openFilmChapters
// The chapters of a film, each with its start.
function openFilmChapters() {
    const now = chapterAt(film.chapters, filmAt());
    sheet(t('Chapters'), close => h('ol', { className: 'chapters' }, film.chapters.map((chapter, i) => h('li', {}, h('button', { type: 'button', 'aria-current': i === now && 'true', onclick: () => { close(); seekFilm(chapter.start); } }, h('span', {}, chapter.name), h('span', { className: 'quiet small' }, clock(chapter.start)))))));
}

// openEpisodes
// The episodes of the season, to go to another without leaving the film.
async function openEpisodes() {
    const { item } = film;
    const found = await server.episodes({ seriesId: item.SeriesId, seasonId: item.SeasonId, isMissing: false }).catch(() => []);
    if (!found.length || film?.item !== item) return;
    sheet(item.SeasonName || t('Episodes'), close => h('div', { className: 'saved' }, found.map((episode, i) => h('div', { className: 'line' },
        h('a', { href: '#/watch', 'aria-current': episode.Id === item.Id && 'true', onclick: event => { event.preventDefault(); close(); if (episode.Id !== item.Id) playFilm(withMark(episode), startOf(withMark(episode)), found.slice(i + 1)); } },
            art(episode, 'wide'), h('div', { className: 'text' }, h('b', {}, (episode.IndexNumber != null ? episode.IndexNumber + '. ' : '') + episode.Name), h('span', { className: 'quiet small' }, clock((episode.RunTimeTicks || 0) / TICKS))))))), true);
}

// fitFilm
// Zooms a film until it fills the screen, or shows all of it.
function fitFilm() {
    const shape = video.videoWidth / video.videoHeight;
    const room = watch.clientWidth / watch.clientHeight;
    video.style.scale = settings().filled && shape && room ? String(Math.max(shape / room, room / shape)) : '';
}
video.addEventListener('loadedmetadata', () => { fitFilm(); drawMarks(); });
new ResizeObserver(() => film && fitFilm()).observe(watch);

// openInfo
// How the film reaches this device, for someone who wonders why it looks as it does.
function openInfo() {
    const { info } = film;
    const { source } = info;
    const streams = source.MediaStreams || [];
    const picture = streams.find(s => s.Type === 'Video');
    const sound = streams.find(s => s.Index === (film.options.audio ?? source.DefaultAudioStreamIndex)) || streams.find(s => s.Type === 'Audio');
    const quality = video.getVideoPlaybackQuality?.();
    const lines = [
        [t('PlayMethod'), t(info.local ? 'FromDevice' : info.direct ? 'Direct' : 'Converting')], [t('Container'), source.Container?.toUpperCase()],
        [t('Video'), picture?.DisplayTitle], [t('Audio'), sound?.DisplayTitle], [t('Bitrate'), source.Bitrate && fill('{v|round:1}', { v: source.Bitrate / 1e6 }) + ' Mbps'],
        [t('OnScreen'), video.videoWidth && video.videoWidth + ' × ' + video.videoHeight], [t('DroppedFrames'), quality && quality.droppedVideoFrames + ' / ' + quality.totalVideoFrames]
    ];
    sheet(t('PlaybackInfo'), () => h('dl', { className: 'fact-list' }, lines.filter(([, value]) => value).map(([name, value]) => h('div', {}, h('dt', { className: 'quiet small' }, name), h('dd', {}, value)))), true);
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
    const megabits = m => (m ? m + ' Mbps' : t('Auto'));
    menuSheet(t('Settings'), [
        sounds.length > 1 && { icon: 'volume', label: t('Audio'), value: named.get(sound), options: [...named].map(([index, name]) => [name, index === sound, () => restartFilm({ audio: index })]) },
        subtitles.size > 0 && { icon: 'subtitles', label: t('Subtitles'), value: subtitles.get(info.subtitle) || t('Off'), options: [[t('Off'), !subtitles.has(info.subtitle), () => setSubtitle(-1)], ...[...subtitles].map(([index, name]) => [name, index === info.subtitle, () => setSubtitle(index)])] },
        subtitles.size > 0 && { icon: 'text', label: t('SubtitleSize'), value: t(settings().letters || 'Medium'), options: LETTERS.map(name => [t(name), (settings().letters || 'Medium') === name, () => { saveSettings({ letters: name }); watch.dataset.letters = name; }]) },
        has('Speed') && { icon: 'speed', label: t('Speed'), value: video.playbackRate + '×', options: SPEEDS.map(speed => [speed + '×', speed === video.playbackRate, () => setSpeed(speed)]) },
        !info.local && { icon: 'quality', label: t('Quality'), value: megabits(options.megabits), options: [null, ...QUALITIES].map(m => [megabits(m), (options.megabits || null) === m, () => restartFilm({ megabits: m })]) },
        { icon: 'fit', label: t('Picture'), value: t(settings().filled ? 'FillScreen' : 'WholePicture'), options: [false, true].map(on => [t(on ? 'FillScreen' : 'WholePicture'), !!settings().filled === on, () => { saveSettings({ filled: on }); fitFilm(); }]) },
        { icon: 'info', label: t('PlaybackInfo'), select: openInfo }
    ].filter(Boolean));
}
