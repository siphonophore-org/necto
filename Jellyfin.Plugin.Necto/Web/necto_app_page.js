// necto_app_page.js
// An app's page: signing in, its screens and their blocks, and the way from one view to the next.
// The builder shows the same page in a frame and sends it the app being edited.

import { APP, PREVIEW, ROOT, HttpError, ask, bus, connect, deviceId, h, icon, isStill, keepSession, layout, menuSheet, openSession, readJson, readRights, saveSettings, server, session, setLayout, settings, size, t } from './core.js?v={{VERSION}}';
import { drawBlock } from './blocks.js?v={{VERSION}}';
import { hasBookmarks, syncBookmarks } from './bookmarks.js?v={{VERSION}}';
import { bookView, itemView, personView } from './details.js?v={{VERSION}}';
import { clearDevice, deleteAll, hasMarks, openDownloads, saved, syncMarks } from './downloads.js?v={{VERSION}}';
import { forgetFades } from './fade.js?v={{VERSION}}';
import { addSymbols, textOn } from './icons.js?v={{VERSION}}';
import { blank, failed, isOffline, notice, setOffline } from './items.js?v={{VERSION}}';
import { listView } from './listing.js?v={{VERSION}}';
import { playsIn } from './media.js?v={{VERSION}}';
import { clearPlaces, hasPlaces, syncPlaces } from './places.js?v={{VERSION}}';
import { SKIPS, backBy, closePlayer, drawMini, forwardBy, isPlaying, leave, playerView, revive, stop } from './player.js?v={{VERSION}}';
import { frame } from './poster.js?v={{VERSION}}';
import { blockOf } from './query.js?v={{VERSION}}';
import { closeReader, openLook, readerView, saveReading } from './reader.js?v={{VERSION}}';
import { allTold } from './report.js?v={{VERSION}}';
import { clearReading } from './shelf.js?v={{VERSION}}';
import { lowerSplash, raiseSplash } from './splash.js?v={{VERSION}}';
import { applyStyle } from './style.js?v={{VERSION}}';
import { speak } from './template.js?v={{VERSION}}';
import { moving, setMoving, top, view } from './view.js?v={{VERSION}}';
import { QUALITIES, forgetPrepared, leaveFilm, stopFilm, watchView, watching } from './watch.js?v={{VERSION}}';

const MOST_KEPT = 12;
const CATCH_UP = 30000;

const tabs = document.getElementById('tabs');
const opener = document.getElementById('screens');
opener.title = t('Menu');
opener.setAttribute('aria-label', t('Menu'));
opener.append(icon('menu'));
tabs.setAttribute('aria-label', t('Screens'));

let shown = null;
let swiped = false;
// The first view that shows, which the splash waits for.
let seen = null;
const first = new Promise(resolve => { seen = resolve; });

// signOut
// Ends the sign-in and deletes everything this viewer keeps on the device.
async function signOut() {
    if (PREVIEW || !await ask(t('AskFirst', t('SignOut')), saved.size ? t('SignOutDownloads') : '', t('SignOut'))) return;
    stop();
    await Promise.all([syncPlaces(), syncMarks(), allTold()]);
    if (!session.borrowed) await server.signOut().catch(() => undefined);
    await clearDevice();
    clearPlaces();
    clearReading();
    localStorage.removeItem('necto_apps_bookmarks_' + session.userId);
    forgetFades();
    Object.keys(localStorage).filter(key => key.startsWith('necto_apps_layout_')).forEach(key => localStorage.removeItem(key));
    localStorage.removeItem('necto_apps_session');
    localStorage.setItem('necto_apps_signed_out', '1');
    location.replace('./');
    location.reload();
}

// ---- Views

// Each view is kept with its place, so going back shows it as it was left.
const kept = new Map();

// avatarButton
// The viewer's picture, or their initial, which opens the menu.
function avatarButton() {
    const button = h('button', { type: 'button', className: 'icon account', title: t('Account'), 'aria-label': t('Account'), 'aria-haspopup': 'menu', onclick: () => openMenu(button) }, h('span', { className: 'avatar' }));
    drawAvatars(button);
    return button;
}

// drawAvatars
// Draws the viewer's picture on every account button in a view.
function drawAvatars(root = view) {
    root.querySelectorAll('.avatar').forEach(avatar => {
        frame(avatar, {}, session?.image && ROOT + 'UserImage?userId=' + session.userId + '&tag=' + session.image, { words: session?.name ? [...session.name][0].toUpperCase() : icon('person'), colors: false });
    });
}

// openMenu
// The menu under the viewer's picture, which closes on a tap anywhere else.
function openMenu(button) {
    const row = (name, label, select) => h('button', { type: 'button', role: 'menuitem', onclick: () => {
        menu.remove();
        // What opens next gives the keyboard back to what had it, and the row is gone by then.
        button.focus({ preventScroll: true, focusVisible: false });
        select();
    } }, icon(name), label);
    const walk = event => {
        const rows = [...menu.querySelectorAll('button')];
        const at = rows.indexOf(document.activeElement);
        const to = { ArrowDown: (at + 1) % rows.length, ArrowUp: (at - 1 + rows.length) % rows.length, Home: 0, End: rows.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        rows[to].focus();
    };
    const menu = h('div', { className: 'menu', role: 'menu', popover: 'auto', 'aria-label': t('Account'), onkeydown: walk, ontoggle: event => event.newState === 'closed' && menu.remove() },
        session.name && h('p', { className: 'quiet small' }, session.name),
        row('tune', t('Settings'), openSettings),
        row('out', t('SignOut'), signOut));
    document.body.append(menu);
    menu.style.top = button.getBoundingClientRect().bottom + 'px';
    menu.showPopover();
    menu.querySelector('button').focus({ focusVisible: false });
}

// openSettings
// What the viewer can set for every app on this device.
function openSettings() {
    const { megabits } = settings();
    const pick = value => () => { saveSettings({ megabits: value }); forgetPrepared(); };
    const used = [...saved.values()].reduce((sum, record) => sum + record.bytes, 0);
    const named = m => (m ? m + ' Mbps' : t('Auto'));
    const plays = playsIn(layout);
    const skip = (symbol, label, key, now) => ({ icon: symbol, label: t(label), value: t('Seconds', now), options: SKIPS.map(n => [t('Seconds', n), n === now, () => saveSettings({ [key]: n })]) });
    menuSheet(t('Settings'), [
        plays.books && skip('back', 'SkipBackBy', 'back', backBy()),
        plays.books && skip('forward', 'SkipForwardBy', 'forward', forwardBy()),
        plays.reading && { icon: 'text', label: t('ReadingOptions'), select: openLook },
        (plays.films || !(plays.books || plays.reading)) && { icon: 'quality', label: t('VideoQuality'), value: named(megabits), options: [null, ...QUALITIES].map(m => [named(m), (megabits || null) === m, pick(m)]) },
        saved.size > 0 && { icon: 'trash', label: t('DeleteAll'), value: t('SpaceUsed', size(used)), select: async () => { if (await ask(t('AskFirst', t('DeleteAll')), t('DeleteAllDownloads'), t('DeleteAll'))) deleteAll(); } }
    ].filter(Boolean));
}

// screenView
// One screen with its blocks. One message stands for all of them when every block is empty or none could be read.
function screenView(screen) {
    const blocks = screen.Blocks.map(drawBlock);
    // A banner at the top of a screen runs up behind its title.
    if (screen.Blocks[0]?.Type === 'Featured' && !screen.Blocks[0].Title) blocks[0].element.classList.add('under');
    const instead = h('div', { className: 'problem', hidden: blocks.length > 0 }, !blocks.length && blank('empty', t('EmptyScreen')));
    async function refresh() {
        await Promise.all(blocks.map(b => b.refresh()));
        arrange();
    }
    function arrange() {
        if (!blocks.length || blocks.some(b => b.state === 'waiting')) return;
        const all = state => blocks.every(b => b.state === state);
        const none = all('empty') || (blocks.length > 1 && all('failed'));
        // A block with nothing to show is passed over, heading and all.
        blocks.forEach(b => { if (b.state) b.element.hidden = none || b.state === 'empty'; });
        instead.hidden = !none;
        instead.replaceChildren(...none ? [all('empty') ? blank('empty', t('EmptyScreen'), t('EmptyScreenHint')) : failed(blocks[0].error, refresh)] : []);
    }
    const wide = screen.Blocks.some(block => block.Width && block.Width !== 'Full');
    const element = h('div', { className: 'page' + (wide ? ' columns' : '') }, top(screen.Title, false, avatarButton()), notice(), blocks.map(b => b.element), instead);
    screen.Blocks.forEach((block, i) => { if (block.Width) blocks[i].element.dataset.width = block.Width; });
    // A block that reads itself again can become empty, or stop being so, at any time.
    element.addEventListener('blockchange', arrange);
    return {
        blocks: new Map(screen.Blocks.map((block, i) => [block.Id, blocks[i].element])),
        element,
        refresh,
        update: () => blocks.forEach(b => b.update?.())
    };
}

// leaveViews
// Ends the players and the reader on screen, before something else takes their place.
function leaveViews() {
    stopFilm();
    closePlayer();
    closeReader();
}

// drawSignIn
// Shows Stolon's sign-in in the app's look. It is only read here, so an app someone is signed in to stays light and opens offline.
async function drawSignIn() {
    leaveViews();
    shown = null;
    kept.clear();
    tabs.hidden = true;
    if (PREVIEW) {
        view.replaceChildren(h('div', { className: 'page' }, blank('person', t('PreviewSignIn'))));
        return;
    }
    view.replaceChildren();
    // The sign-in is the same on every app, and comes in Jellyfin's dark theme.
    applyStyle(null, APP.color, textOn);
    document.title = APP.name;
    setLayout(null);
    try {
        const shared = ROOT + 'web/configurationpage?name=necto_stolon.';
        const style = h('link', { rel: 'stylesheet', href: shared + 'css' });
        const styled = new Promise((resolve, reject) => { style.onload = resolve; style.onerror = reject; });
        document.head.append(style);
        const [{ createSignIn, loadTranslations }, info] = await Promise.all([
            import(shared + 'js'),
            connect({ root: ROOT }).publicInfo(),
            styled
        ]);
        await loadTranslations(ROOT + 'Necto/Translations', { language: document.documentElement.lang });
        const screen = createSignIn({
            serverId: info.Id,
            serverName: info.ServerName,
            root: ROOT,
            title: APP.name,
            icon: APP.icon,
            color: APP.color,
            client: APP.name,
            version: APP.version,
            deviceId: deviceId(),
            keepSignIn: false,
            onSignedIn: answer => {
                screen.destroy();
                style.remove();
                keepSession(answer.AccessToken, answer.User.Id);
                begin();
            }
        });
        view.replaceChildren(h('div', { className: 'signin' }, screen.element));
        seen();
    } catch {
        drawMessage('offline', t('NoServer'), t('Retry'), () => location.reload());
    }
}

// drawMessage
// Fills the page with one sentence and what the reader can do about it.
function drawMessage(symbol, text, label, action) {
    leaveViews();
    seen();
    shown = null;
    kept.clear();
    tabs.hidden = true;
    view.replaceChildren(h('div', { className: 'page' }, blank(symbol, text, APP.name, { label, select: action })));
    document.title = APP.name;
}

// ---- Routing

// markStale
// Has every other view read its items again when it is next opened.
function markStale() {
    kept.forEach(entry => { if (entry !== shown) entry.stale = true; });
}

// textOf
// Reads a name from an address, which anyone may have typed.
function textOf(part) {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}

// findView
// Reads the address and answers with the view's name, its screen, and how to build it.
function findView() {
    const [, kind, id] = /^#\/(screen|list|item|book|person)\/([\w-]+)$/.exec(location.hash) || [];
    const [, inside, rest] = /^#\/(in|author)\/(.+)$/.exec(location.hash) || [];
    const all = [...layout.Screens.flatMap(s => s.Blocks), ...(layout.Components || []).flatMap(c => c.Pieces.map(p => p.Block).filter(Boolean))];
    if (inside === 'author') {
        const name = textOf(rest);
        return { key: location.hash, build: () => listView(blockOf({ ItemTypes: ['AudioBook'], Author: name, Title: name })) };
    }
    if (inside === 'in') {
        // A tile's address holds its block, what it stands for, its name, and the kind of item in it.
        const [from, value, name, type] = rest.split('/').map(textOf);
        const block = all.find(b => b.Id === from);
        const own = block?.BrowseBy === 'Libraries' ? { LibraryId: value, ItemTypes: type ? type.split(',') : [] } : { Genres: [value], ItemTypes: block?.ItemTypes || [], LibraryId: block?.LibraryId };
        if (block) return { key: location.hash, build: () => listView(blockOf({ ...own, Title: name })) };
    }
    if (kind === 'person') return { key: location.hash, build: () => personView(id) };
    if (kind === 'book') return { key: location.hash, build: () => bookView(id) };
    if (kind === 'item') return { key: location.hash, build: () => itemView(id) };
    const block = kind === 'list' && all.find(b => b.Id === id && (b.Type.startsWith('Poster') || b.Type === 'List'));
    if (block) return { key: location.hash, build: () => listView(block) };
    const screen = (kind === 'screen' && layout.Screens.find(s => s.Id === id)) || layout.Screens[0];
    return { key: '#/screen/' + screen.Id, screen, build: () => screenView(screen) };
}

// nameView
// Puts the open view's name in the page's title, which a screen reader and the browser's history read out.
function nameView() {
    // The bar over an item has an empty heading, and the item's own comes after it.
    const name = [...view.querySelectorAll('h1')].map(heading => heading.textContent.trim()).find(Boolean);
    document.title = name && name !== APP.name ? name + ' · ' + APP.name : APP.name;
}

// move
// Opens the view the address names. The player rises over the view under it and sinks back to the bar, and any other view fades into the next.
function move() {
    const opens = location.hash === '#/player' && !!isPlaying() && !shown?.full;
    const closes = !!shown?.player && !['#/player', '#/watch'].includes(location.hash);
    // A film starts at once.
    const film = location.hash === '#/watch' || (shown?.full && !shown.player);
    if (film || swiped || !document.startViewTransition || isStill()) {
        route();
        return;
    }
    // A quick second tap does not wait for the first to finish.
    moving?.skipTransition();
    const root = document.documentElement;
    root.dataset.moving = opens ? 'open' : closes ? 'close' : 'view';
    // Without the bar the cover has nowhere to come from or go to, so it moves with the player.
    root.toggleAttribute('data-carry', !!isPlaying() && (closes || (opens && !document.getElementById('mini').hidden)));
    const own = document.startViewTransition(route);
    setMoving(own);
    own.updateCallbackDone.catch(reportError);
    own.ready.catch(() => undefined);
    own.finished.catch(() => undefined).then(() => {
        if (moving !== own) return;
        setMoving(null);
        delete root.dataset.moving;
    });
}

// route
// Opens the view the address names.
function route() {
    if (!session || !layout?.Screens.length) return;
    document.querySelector('dialog[open]')?.close();
    if (shown) shown.scroll = view.scrollTop;
    if (location.hash !== '#/watch') stopFilm();
    // A player with nothing in it gives way to the first screen, and its address too, so the next one opens again.
    if ((location.hash === '#/player' && !isPlaying()) || (location.hash === '#/watch' && !watching())) history.replaceState(history.state, '', '#/');
    closePlayer();
    closeReader();
    const [, book] = /^#\/read\/([\w-]+)$/.exec(location.hash) || [];
    const full = book ? () => readerView(book) : { '#/player': isPlaying() && playerView, '#/watch': watching() && watchView }[location.hash];
    if (full) {
        // Its own controls follow what plays, so it has nothing to read again.
        shown = { full: true, player: location.hash === '#/player', refresh: async () => undefined };
        tabs.hidden = true;
        view.replaceChildren(full());
        view.scrollTo(0, 0);
        if (book && !PREVIEW) view.firstChild.focus({ preventScroll: true });
        drawMini();
        nameView();
        seen();
        return;
    }
    const next = findView();
    let entry = kept.get(next.key);
    const fresh = !entry;
    if (fresh) entry = { ...next.build(), key: next.key, screen: next.screen, scroll: 0 };
    kept.delete(next.key);
    kept.set(next.key, entry);
    for (const key of kept.keys()) {
        if (kept.size <= MOST_KEPT) break;
        if (!kept.get(key).screen) kept.delete(key);
    }
    shown = entry;
    view.replaceChildren(entry.element);
    // The bars take their room first, since the place in a view depends on how wide it is.
    drawTabs(next.screen);
    drawMini();
    // A new item opens at its top, and a view that was open before returns to where it was.
    view.scrollTo(0, entry.scroll);
    // The arrow keys scroll the view. The preview never takes the keyboard from the builder.
    if (!PREVIEW) view.focus({ preventScroll: true });
    if (fresh || entry.stale) {
        entry.stale = false;
        entry.ready = entry.refresh();
    } else entry.update?.();
    nameView();
    // An item's name is known once it is read.
    Promise.resolve(entry.ready).then(() => shown === entry && nameView(), () => undefined);
    seen(entry.ready);
}

// drawTabs
// Draws the app's screens as tabs, with the open one marked. In a menu they open from its button, and close on a choice.
function drawTabs(current) {
    if (current) tabs.dataset.screen = current.Id;
    tabs.hidden = layout.Screens.length < 2;
    tabs.popover = document.documentElement.dataset.wideTabs === 'Menu' ? 'auto' : null;
    tabs.replaceChildren(...layout.Screens.map(screen => h('a', {
        href: '#/screen/' + screen.Id,
        'aria-current': screen.Id === tabs.dataset.screen ? 'page' : null,
        // The tab that is open returns to its top.
        onclick: event => {
            if (tabs.popover) tabs.hidePopover();
            if (shown?.screen !== screen) return;
            event.preventDefault();
            view.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }, icon(screen.Symbol || 'grid'), h('span', {}, screen.Title))));
}

// ---- Start

// useLayout
// Shows an app's screens, starting over only when they changed.
function useLayout(next) {
    if (JSON.stringify(next) === JSON.stringify(layout) && shown) return;
    setLayout(next);
    addSymbols(next.Symbols);
    kept.clear();
    document.documentElement.dataset.art = next.PlayerArt || 'Auto';
    applyStyle(next.Style, next.Color, textOn);
    // Drawing the player again would stop the film in it.
    if (shown?.full) return;
    shown = null;
    if (!next.Screens.length) {
        tabs.hidden = true;
        view.replaceChildren(h('div', { className: 'page' }, blank('empty', t('EmptyScreen'))));
        seen();
        return;
    }
    route();
}

// readLayout
// Reads the screens, from the server or from the copy this browser keeps.
async function readLayout() {
    const key = 'necto_apps_layout_' + APP.app + '_' + session.userId;
    const last = readJson(key);
    if (last && !layout) useLayout(last);
    try {
        const next = await server.own('app/' + location.pathname.split('/').at(-2) + '/layout');
        localStorage.setItem(key, JSON.stringify(next));
        setOffline(false);
        useLayout(next);
        syncPlaces();
        syncMarks();
        syncBookmarks().catch(() => undefined);
        readRights().then(() => { drawAvatars(); shown?.update?.(); }).catch(() => undefined);
    } catch (error) {
        if (!session) return;
        if (error instanceof HttpError && (error.status === 403 || error.status === 404)) {
            localStorage.removeItem(key);
            setLayout(null);
            if (error.status === 403) drawMessage('person', t('NoAccess'), t('SignOut'), signOut);
            else drawMessage('nothing', t('AppGone'), t('Retry'), () => location.reload());
        } else if (layout) {
            setOffline(true);
        } else {
            drawMessage('offline', t('NoServer'), t('Retry'), () => location.reload());
        }
    }
}

// begin
// Opens the app once the viewer is signed in.
async function begin() {
    // A phone can open the app where it was, and nothing plays by itself.
    if (['#/player', '#/watch'].includes(location.hash)) history.replaceState(null, '', '#/');
    if (!PREVIEW) {
        await openDownloads();
        await readLayout();
        return;
    }
    readRights().then(() => { drawAvatars(); shown?.update?.(); }).catch(() => undefined);
    // The builder is on the same server, and nothing else may send this page an app.
    let followed = null;
    let opened = null;
    addEventListener('message', async event => {
        if (event.origin !== location.origin || event.source !== window.parent || !event.data?.nectoApp) return;
        const { app, screenId, blockId } = event.data.nectoApp;
        const before = view.scrollTop;
        // An item opened in the preview stays open until another screen is edited.
        const same = opened === screenId;
        opened = screenId;
        if (screenId && !same) history.replaceState(null, '', '#/screen/' + screenId);
        useLayout(app);
        if (same) view.scrollTo(0, before);
        else if (screenId) route();
        // The block just opened comes into view once its items have given it its height.
        if (blockId === followed) return;
        followed = blockId;
        await shown?.ready;
        if (blockId && followed === blockId) shown?.blocks?.get(blockId)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    window.parent.postMessage({ nectoReady: true }, location.origin);
}

document.addEventListener('click', event => {
    // A page opened from inside the app can go back to it. One opened from outside goes to the first screen.
    if (event.target.closest?.('a[href^="#/"]')) sessionStorage.setItem('necto_apps_inside', '1');
});
addEventListener('hashchange', () => {
    if (sessionStorage.getItem('necto_apps_inside') && !history.state) history.replaceState({ inside: true }, '');
    sessionStorage.removeItem('necto_apps_inside');
    move();
});
// A phone moves the page to make room for its keyboard, and does not always move it back.
document.addEventListener('focusout', () => window.scrollTo(0, 0));
// A swipe back that the browser animates itself is not animated again.
addEventListener('popstate', event => { swiped = !!event.hasUAVisualTransition; });
addEventListener('online', () => session && !PREVIEW && readLayout());
// What was played away from the server is sent as soon as it answers again.
setInterval(() => {
    if (session && !PREVIEW && navigator.onLine && (isOffline() || hasPlaces() || hasMarks() || hasBookmarks())) readLayout();
}, CATCH_UP);
addEventListener('pagehide', () => {
    if (!session) return;
    leave(true);
    leaveFilm(true);
    saveReading();
});
bus.addEventListener('signedOut', () => {
    stop();
    drawSignIn();
    drawMini();
});
bus.addEventListener('playing', () => shown?.update?.());
bus.addEventListener('downloads', () => shown?.update?.());
bus.addEventListener('marked', markStale);
bus.addEventListener('played', () => {
    forgetPrepared();
    markStale();
    shown?.refresh();
});

// putAway
// Saves every place as the app goes out of sight.
function putAway() {
    if (!session || PREVIEW) return;
    leave(false);
    leaveFilm(false);
    saveReading();
    // A film can go on in its own small window.
    if (!watching()) raiseSplash();
}

// comeBack
// Reads again what is on screen, since something may have been played elsewhere.
function comeBack() {
    if (!session || PREVIEW) {
        lowerSplash(null, 'back');
        return;
    }
    revive();
    forgetPrepared();
    kept.forEach(entry => { entry.stale = true; });
    if (shown) {
        shown.stale = false;
        shown.ready = shown.refresh();
    }
    lowerSplash(shown?.ready, 'back');
    readLayout();
}
document.addEventListener('visibilitychange', () => (document.hidden ? putAway() : comeBack()));
// A page the browser kept whole is shown again without a word of its visibility on some phones.
addEventListener('pageshow', event => { if (event.persisted && !document.hidden) comeBack(); });
addEventListener('focus', () => { if (!document.hidden) lowerSplash(shown?.ready, 'back'); });

speak(document.documentElement.lang);
history.scrollRestoration = 'manual';
if (!PREVIEW) navigator.serviceWorker?.register('sw.js', { scope: './' }).catch(() => undefined);
applyStyle(null, APP.color, textOn);
if (openSession()) begin();
else drawSignIn();
lowerSplash(first, 'open');
