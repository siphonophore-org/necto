// necto_app_system.js
// The blocks about the server itself: who is watching, its health, its tasks, and its activity, and a clock.

import { PREVIEW, ask, h, icon, iconButton, menuSheet, progressBar, server, session, sheet, t, toast } from './core.js?v={{VERSION}}';
import { bookmarkList, readBookmarks } from './bookmarks.js?v={{VERSION}}';
import { createForm } from './form.js?v={{VERSION}}';
import { art } from './poster.js?v={{VERSION}}';
import { captionOf } from './query.js?v={{VERSION}}';
import { live } from './services.js?v={{VERSION}}';
import { fill } from './template.js?v={{VERSION}}';

// How long ago a device was last heard from and still counts as here, in seconds.
const RECENT = 960;
const count = number => (number || 0).toLocaleString(document.documentElement.lang || undefined);
const ago = date => fill('{date|ago}', { date });
const bytes = value => fill('{value|bytes}', { value });

// act
// Asks the server for something, says when it cannot, and has the block read itself again.
async function act(run, done, label) {
    if (PREVIEW) {
        toast(t('CallInPreview'));
        return;
    }
    try {
        await run();
        if (label) toast(label);
        setTimeout(done, 400);
    } catch {
        if (session) toast(t('SaveFailed'));
    }
}

// empty
// A line for a block that stays when it has nothing, which its text asks for.
const empty = block => h('p', { className: 'quiet' }, block.Text);

// ---- Sessions

// sendMessage
// Writes a message that shows on someone's screen.
function sendMessage(to) {
    sheet(t('MessageTo', to.UserName || to.DeviceName), close => {
        const fields = createForm([{ Key: 'text', Label: t('Message'), Kind: 'LongText', Required: true, Value: '', Options: [] }], {});
        return h('form', {
            className: 'sheet-form', noValidate: true,
            onsubmit: event => {
                event.preventDefault();
                const values = fields.values();
                if (!values) return;
                close();
                act(() => server.message(to.Id, { Header: session.name, Text: values.text, TimeoutMs: 8000 }), () => undefined, t('MessageSent'));
            }
        }, fields.element, h('div', { className: 'actions' }, h('button', { type: 'submit', className: 'button primary' }, icon('send'), h('span', {}, t('Send')))));
    }, true);
}

// howPlayed
// Says how something is sent, and why the server converts it.
function howPlayed({ PlayState, TranscodingInfo }) {
    if (PlayState?.PlayMethod !== 'Transcode') return PlayState?.PlayMethod ? t('Direct') : '';
    const parts = [t('Converting'), TranscodingInfo?.VideoCodec && !TranscodingInfo.IsVideoDirect && [TranscodingInfo.VideoCodec.toUpperCase(), TranscodingInfo.Height && TranscodingInfo.Height + 'p'].filter(Boolean).join(' '), TranscodingInfo?.Bitrate && fill('{rate|round:1}', { rate: TranscodingInfo.Bitrate / 1e6 }) + ' Mbps'];
    return parts.filter(Boolean).join(' · ');
}

// createSession
// Draws one session. Its picture and its buttons stay while only its place moves.
function createSession(refresh) {
    const element = h('div', { className: 'session', role: 'listitem' });
    let last = '';
    let bar = null;
    let one = null;
    const control = command => act(() => server.control(one.Id, command), refresh);
    return {
        element,
        update: next => {
            one = next;
            const item = one.NowPlayingItem;
            const paused = !!one.PlayState?.IsPaused;
            const now = JSON.stringify([item?.Id, paused, one.UserName, one.SupportsMediaControl, howPlayed(one)]);
            if (now !== last) {
                last = now;
                const [title, line] = item ? captionOf(item) : [one.UserName || one.DeviceName, ''];
                const who = [item && one.UserName, one.Client, one.DeviceName].filter(Boolean).join(' · ');
                bar = item && progressBar(0);
                const more = () => menuSheet(title, [
                    item && { icon: 'stop', label: t('StopPlaying'), select: async () => { if (await ask(t('AskFirst', t('StopPlaying')), title, t('StopPlaying'))) control('Stop'); } },
                    { icon: 'send', label: t('SendMessage'), select: () => sendMessage(one) }
                ].filter(Boolean));
                element.replaceChildren(...[
                    item ? art({ ...item, UserData: null }, ['Audio', 'AudioBook'].includes(item.Type) ? 'square' : 'poster') : h('span', { className: 'emblem' }, icon('devices')),
                    h('div', { className: 'text' }, h('b', {}, title), line && h('span', { className: 'quiet small' }, line), h('span', { className: 'quiet small' }, who), item && h('span', { className: 'quiet small' }, howPlayed(one)), !item && h('span', { className: 'quiet small' }, ago(one.LastActivityDate)), bar),
                    one.SupportsMediaControl && h('div', { className: 'row-tools' }, item && iconButton(paused ? 'play' : 'pause', t(paused ? 'Play' : 'Pause'), () => control('PlayPause')), iconButton('more', t('More'), more))
                ].filter(Boolean));
            }
            if (bar) bar.firstChild.style.width = Math.min((one.PlayState?.PositionTicks || 0) / (item.RunTimeTicks || Infinity), 1) * 100 + '%';
        }
    };
}

// drawSessions
// What is playing on the server, or everyone who is on it.
export function drawSessions(block, head) {
    const host = h('div', { className: 'sessions', role: 'list' });
    const note = h('div', {});
    const known = new Map();
    const made = live(block, [head, host, note], async () => {
        const all = await server.sessions({ activeWithinSeconds: RECENT });
        const found = all.filter(one => (block.Show === 'Playing' ? one.NowPlayingItem : one.UserId || one.NowPlayingItem)).slice(0, block.Limit);
        const ids = new Set(found.map(one => one.Id));
        for (const [id, entry] of known) if (!ids.has(id)) { entry.element.remove(); known.delete(id); }
        for (const one of found) {
            if (!known.has(one.Id)) known.set(one.Id, createSession(() => made.refresh()));
            const entry = known.get(one.Id);
            entry.update(one);
            if (!entry.element.isConnected || entry.element.parentNode !== host) host.append(entry.element);
        }
        note.replaceChildren(...!found.length && block.Text ? [empty(block)] : []);
        return found.length > 0 || !!block.Text;
    });
    return made;
}

// ---- The server

// drivesOf
// Puts the folders on one drive together, so its room is counted once.
export function drivesOf(storage) {
    const folders = [...(storage?.Libraries || []).flatMap(library => (library.Folders || []).map(folder => ({ ...folder, name: library.Name }))), ...storage?.ProgramDataFolder ? [{ ...storage.ProgramDataFolder, name: 'Jellyfin' }] : []];
    const drives = new Map();
    for (const { DeviceId, Path, FreeSpace, UsedSpace, name } of folders) {
        if (!(FreeSpace >= 0) || !(UsedSpace >= 0) || !(FreeSpace + UsedSpace)) continue;
        const key = DeviceId || Path;
        if (!drives.has(key)) drives.set(key, { names: [], free: FreeSpace, used: UsedSpace });
        const { names } = drives.get(key);
        if (!names.includes(name)) names.push(name);
    }
    return [...drives.values()];
}

// drawServer
// The server's version, what it holds, and the room on its drives.
export function drawServer(block, head) {
    const host = h('div', { className: 'server' });
    let last = '';
    return live(block, [head, host], async () => {
        const [info, counts, storage] = await Promise.all([server.systemInfo(), server.counts(), server.storage().catch(() => null)]);
        const held = [['Movies', counts.MovieCount], ['Shows', counts.SeriesCount], ['Episodes', counts.EpisodeCount], ['Songs', counts.SongCount], ['Books', counts.BookCount]].filter(([, number]) => number > 0);
        const now = JSON.stringify([info.ServerName, info.Version, info.HasPendingRestart, counts, storage]);
        if (now === last) return true;
        last = now;
        host.replaceChildren(...[
            h('div', { className: 'light' }, icon('dns'), h('b', {}, info.ServerName), h('span', { className: 'quiet small' }, info.HasPendingRestart ? t('RestartNeeded') : 'Jellyfin ' + info.Version), h('i', { className: 'dot ' + (info.HasPendingRestart ? 'bad' : 'good') })),
            held.length > 0 && h('div', { className: 'figures' }, held.map(([name, number]) => h('div', { className: 'figure-tile' }, h('span', { className: 'quiet small' }, t(name)), h('b', { className: 'figure' }, count(number))))),
            ...drivesOf(storage).map(({ names, free, used }) => h('div', { className: 'drive' }, h('b', {}, names.join(', ')), h('span', { className: 'quiet small' }, t('FreeOf', bytes(free), bytes(free + used))), progressBar(used / (free + used))))
        ].filter(Boolean));
        return true;
    });
}

// drawTasks
// The server's scheduled tasks, the ones that run first, each with a button that starts or stops it.
export function drawTasks(block, head) {
    const host = h('div', { className: 'entries lines', role: 'list' });
    let last = '';
    const made = live(block, [head, host], async () => {
        const rank = task => (task.State === 'Running' ? 0 : task.LastExecutionResult?.Status === 'Failed' ? 1 : 2);
        const ended = task => Date.parse(task.LastExecutionResult?.EndTimeUtc) || 0;
        const tasks = (await server.tasks()).sort((a, b) => rank(a) - rank(b) || ended(b) - ended(a)).slice(0, block.Limit);
        const now = JSON.stringify(tasks.map(task => [task.Id, task.State, task.CurrentProgressPercentage, task.LastExecutionResult?.EndTimeUtc]));
        if (now !== last) host.replaceChildren(...tasks.map(task => {
            const running = task.State !== 'Idle';
            const failed = !running && task.LastExecutionResult?.Status === 'Failed';
            const line = running ? t('TaskRunning', Math.round(task.CurrentProgressPercentage || 0)) : failed ? t('TaskFailed', ago(task.LastExecutionResult.EndTimeUtc)) : task.LastExecutionResult ? t('TaskRan', ago(task.LastExecutionResult.EndTimeUtc)) : t('TaskNever');
            return h('div', { className: 'entry-row', role: 'listitem' },
                h('div', { className: 'open' }, h('div', { className: 'text' }, h('b', {}, task.Name), h('span', { className: 'quiet small' + (failed ? ' failed' : '') }, line), running && progressBar((task.CurrentProgressPercentage || 0) / 100))),
                h('div', { className: 'row-tools' }, iconButton(running ? 'stop' : 'play', t(running ? 'StopTask' : 'RunTask', task.Name), () => act(() => (running ? server.stopTask(task.Id) : server.startTask(task.Id)), () => made.refresh()))));
        }));
        last = now;
        return tasks.length > 0;
    });
    return made;
}

// drawActivity
// What happened on the server last.
export function drawActivity(block, head) {
    const host = h('div', { className: 'entries lines', role: 'list' });
    let last = '';
    return live(block, [head, host], async () => {
        const entries = (await server.activity({ limit: block.Limit })).Items || [];
        const now = JSON.stringify(entries.map(entry => [entry.Id, ago(entry.Date)]));
        if (now !== last) host.replaceChildren(...entries.map(entry => h('div', { className: 'entry-row', role: 'listitem' }, h('div', { className: 'open' },
            ['Error', 'Critical', 'Warning'].includes(entry.Severity) && h('span', { className: 'emblem bad' }, icon('problem')),
            h('div', { className: 'text' }, h('b', { className: 'whole' }, entry.Name), h('span', { className: 'quiet small' }, [ago(entry.Date), entry.ShortOverview].filter(Boolean).join(' · ')))))));
        last = now;
        return entries.length > 0;
    });
}

// ---- A clock and bookmarks

// daysUntil
// Counts the days from one day to another by the calendar, so a change of the clocks never moves it.
export function daysUntil(until, today = new Date()) {
    const [year, month, day] = until.split('-').map(Number);
    return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
}

// drawClock
// The time and the day, or the days left until one.
export function drawClock(block, head) {
    const big = h('b', { className: 'big' });
    const line = h('span', { className: 'quiet' });
    const language = document.documentElement.lang || undefined;
    const element = h('section', { className: 'block' }, head, h('div', { className: 'clock-face' }, big, line));
    let timer = 0;
    function write() {
        clearTimeout(timer);
        const now = new Date();
        if (block.Until) {
            const left = daysUntil(block.Until, now);
            big.textContent = left > 1 ? t('DaysLeft', count(left)) : left === 1 ? t('Tomorrow') : left === 0 ? t('Today') : t('DaysAgo', count(-left));
            line.textContent = block.Text || new Date(block.Until + 'T12:00').toLocaleDateString(language, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        } else {
            big.textContent = now.toLocaleTimeString(language, { hour: 'numeric', minute: '2-digit' });
            line.textContent = now.toLocaleDateString(language, { weekday: 'long', month: 'long', day: 'numeric' });
        }
        // It stops with its screen, and goes on when that opens again.
        timer = setTimeout(() => element.isConnected && write(), 60000 - now % 60000 + 50);
    }
    write();
    return { element, refresh: async () => write(), update: write, state: 'shown' };
}

// drawBookmarks
// The listener's bookmarks in every book, the latest first.
export function drawBookmarks(block, head) {
    const host = h('div', {});
    let last = '';
    const made = live(block, [head, host], async () => {
        const marks = (await readBookmarks()).slice(0, block.Limit);
        const now = JSON.stringify(marks);
        if (now !== last) host.replaceChildren(marks.length ? bookmarkList(marks, true, () => made.refresh()) : block.Text ? empty(block) : '');
        last = now;
        return marks.length > 0 || !!block.Text;
    });
    return made;
}

