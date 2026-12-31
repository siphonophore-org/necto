// necto_app_page.js
// An app's page: signing in, its screens and their blocks, a block's full list, and an item's own page.
// The builder shows the same page in a frame and sends it the app being edited.

import { addSymbols, textOn } from './icons.js?v={{VERSION}}';
import { APP, HttpError, PREVIEW, ROOT, appear, ask, bus, choices, connect, deviceId, go, goBack, h, icon, iconButton, isStill, keepSession, layout, length, menuSheet, openSession, pop, progressBar, readJson, readRights, saveSettings, server, session, setLayout, settings, sheet, shown as present, size, t, toast } from './core.js?v={{VERSION}}';
import { lowerSplash, raiseSplash } from './splash.js?v={{VERSION}}';
import { clearDevice, coverOf, deleteAll, deleteDownload, download, filmJob, hasMarks, isRunning, isWaiting, openDownloads, openFiles, percentOf, readJob, resumeDownload, saved, syncMarks, withMark, workJob } from './downloads.js?v={{VERSION}}';
import { playsIn, TICKS, bookItem, isBooks, isFilm, isMixed, isRead, musicWork, shuffled, startOf } from './media.js?v={{VERSION}}';
import { SKIPS, allTold, backBy, chapterList, clearPlaces, closePlayer, drawMini, forwardBy, has, hasPlaces, isPlaying, leave, markBook, placeOf, playWork, playerView, queueWork, revive, stop, syncPlaces } from './player.js?v={{VERSION}}';
import { QUALITIES, forgetPrepared, jellyfinLink, leaveFilm, playFilm, prepareFilm, readOwnFile, stopFilm, watchView, watching } from './watch.js?v={{VERSION}}';
import { clearReading, closeReader, keepReader, openLook, readBookNow, readerView, saveReading } from './reader.js?v={{VERSION}}';
import { applyStyle } from './style.js?v={{VERSION}}';
import { forgetFades, learnPosters } from './fade.js?v={{VERSION}}';
import { art, frame, logoOf } from './poster.js?v={{VERSION}}';
import { appButton, askDelete, filled, stackWhenTight } from './buttons.js?v={{VERSION}}';
import { blank, card, failed, loading, notice, personCard, placeIn, placeName, portrait, readBook, readItem, isOffline, setOffline, settle, targetOf, waiting } from './items.js?v={{VERSION}}';
import { bookmarkList, bookmarksOf, hasBookmarks, syncBookmarks } from './bookmarks.js?v={{VERSION}}';
import { speak } from './template.js?v={{VERSION}}';
import { drawBlock, readBooks, readMixed } from './blocks.js?v={{VERSION}}';
import { IMAGES, PAGE_SIZE, authorsOf, backdropOf, blockOf, captionOf, fittedShape, imageOf, itemsQuery, progressOf, shapeOf } from './query.js?v={{VERSION}}';

const MOST_KEPT = 12;
const CATCH_UP = 30000;
const MOST_PEOPLE = 24;
const HAS_SIMILAR = ['Movie', 'Series', 'MusicAlbum'];

const view = document.getElementById('view');
const tabs = document.getElementById('tabs');
const opener = document.getElementById('screens');
opener.title = t('Menu');
opener.setAttribute('aria-label', t('Menu'));
opener.append(icon('menu'));

let shown = null;
let swiped = false;
let moving = null;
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
    const row = (name, label, select) => h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.remove(); select(); } }, icon(name), label);
    const menu = h('div', { className: 'menu', role: 'menu', popover: 'auto', 'aria-label': t('Account'), ontoggle: event => event.newState === 'closed' && menu.remove() },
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

// top
// A view's title bar, with a way back unless it is a screen. The way back stays in reach while the view scrolls.
function top(title, back) {
    return h('header', { className: 'top' + (back ? ' pinned' : '') + (back && title ? ' solid' : '') },
        back && iconButton('left', t('Back'), goBack),
        h('h1', {}, title),
        !back && avatarButton());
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
    const element = h('div', { className: 'page' + (wide ? ' columns' : '') }, top(screen.Title), notice(), blocks.map(b => b.element), instead);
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

// What a full list can be sorted by, each with its name and whether it starts at the newest or the highest.
const ORDERS = {
    SortName: ['SortTitle', false], DateCreated: ['SortDateCreated', true], PremiereDate: ['SortPremiereDate', true], CommunityRating: ['SortCommunityRating', true],
    DatePlayed: ['SortDatePlayed', true], PlayCount: ['SortPlayCount', true], Runtime: ['SortRuntime', false]
};
const BOOK_ORDERS = ['SortName', 'DateCreated', 'DatePlayed', 'Runtime'];
const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
// A list this long gets the letters along its edge.
const LONG = 40;
// A list of audiobooks and other things is put in order here, so it is read whole up to this many.
const MOST_MIXED = 5000;

// listView
// Every item a block matches, read as the reader scrolls. The reader sorts it, narrows it, and jumps to a letter. What the block itself narrows stays so.
function listView(block) {
    const asked = { Sort: block.Sort === 'Random' ? 'SortName' : block.Sort, Descending: block.Descending, Watched: block.Watched, FavoritesOnly: block.FavoritesOnly, Genres: block.Genres, Letter: '' };
    const now = { ...asked };
    let shape = shapeOf(block);
    const items = h('div', { className: 'grid ' + shape }, waiting(9, block.ShowTitles));
    const problem = h('div', { className: 'problem' });
    const end = h('div', {});
    const tools = h('div', { className: 'sorting' });
    const letters = h('nav', { className: 'letters', 'aria-label': t('JumpToLetter'), hidden: true });
    const page = h('div', { className: 'page' }, top(block.Title || t('AllItems'), true), tools, h('section', { className: 'block' }, items, problem), end, letters);
    let genres = null;
    let turn = 0;
    let total = Infinity;
    let books = null;
    let start = 0;
    let busy = false;
    let near = false;
    let broken = false;
    let long = false;

    // change
    // Reads the list from its start again after the reader changed it. The old items stay until the new ones are in.
    function change(next) {
        Object.assign(now, next);
        turn++;
        [start, total, books, busy] = [0, Infinity, null, false];
        drawTools();
        view.scrollTo({ top: 0 });
        more();
    }

    function drawTools() {
        const own = isBooks(block) || isMixed(block);
        const narrowed = [now.Watched !== asked.Watched, now.FavoritesOnly !== asked.FavoritesOnly, now.Genres !== asked.Genres].filter(Boolean).length;
        const orders = own ? BOOK_ORDERS : Object.keys(ORDERS);
        tools.replaceChildren(
            h('button', { type: 'button', className: 'chip', onclick: () => sheet(t('SortBy'), close => choices(orders.map(name => [t(ORDERS[name][0]), now.Sort === name, () => change({ Sort: name, Descending: ORDERS[name][1], Letter: '' })]), close)) }, icon('list'), h('span', {}, t(ORDERS[now.Sort][0]))),
            h('button', { type: 'button', className: 'chip round', title: t(now.Descending ? 'Descending' : 'Ascending'), 'aria-label': t(now.Descending ? 'Descending' : 'Ascending'), onclick: () => change({ Descending: !now.Descending }) }, icon(now.Descending ? 'down' : 'up')),
            h('button', { type: 'button', className: 'chip' + (narrowed ? ' on' : ''), onclick: openFilters }, icon('tune'), h('span', {}, narrowed ? t('FiltersOn', narrowed) : t('Filters'))),
            ...narrowed ? [h('button', { type: 'button', className: 'chip', onclick: () => change({ Watched: asked.Watched, FavoritesOnly: asked.FavoritesOnly, Genres: asked.Genres }) }, icon('close'), h('span', {}, t('Clear')))] : []);
        letters.hidden = now.Sort !== 'SortName' || !(long || now.Letter);
        page.classList.toggle('lettered', !letters.hidden);
        letters.replaceChildren(...LETTERS.map(letter => h('button', { type: 'button', 'aria-pressed': String(letter === now.Letter), onclick: () => change({ Letter: letter === now.Letter ? '' : letter }) }, letter)));
    }

    async function openFilters() {
        // A block that names its genres offers only those, since Jellyfin matches any of the ones it is asked for.
        genres ??= block.Genres.length ? block.Genres : ((await server.filters({ recursive: true, includeItemTypes: block.ItemTypes.length ? block.ItemTypes : ['Movie', 'Series'], parentId: block.LibraryId || undefined }).catch(() => ({}))).Genres || []).map(genre => genre.Name);
        const watched = { All: 'All', Played: 'Watched', Unplayed: 'Unwatched', Resumable: 'Resumable' };
        const one = now.Genres !== asked.Genres && now.Genres[0];
        menuSheet(t('Filters'), [
            asked.Watched === 'All' && { icon: 'done', label: t('Watched'), value: t(watched[now.Watched]), options: Object.keys(watched).map(key => [t(watched[key]), now.Watched === key, () => change({ Watched: key })]) },
            !asked.FavoritesOnly && { icon: 'heart', label: t('Favorites'), value: t(now.FavoritesOnly ? 'Only' : 'All'), options: [false, true].map(only => [t(only ? 'Only' : 'All'), now.FavoritesOnly === only, () => change({ FavoritesOnly: only })]) },
            genres.length > 1 && { icon: 'folder', label: t('Genre'), value: one || t('All'), options: [[t('All'), !one, () => change({ Genres: asked.Genres })], ...genres.map(genre => [genre, one === genre, () => change({ Genres: [genre] })])] }
        ].filter(Boolean));
    }

    async function more() {
        if (busy || start >= total) return;
        const mine = turn;
        const wanted = { ...block, ...now };
        busy = true;
        broken = false;
        problem.replaceChildren();
        try {
            let answer;
            if (isBooks(block) || isMixed(block)) {
                books ??= isBooks(block) ? await readBooks(wanted) : await readMixed(wanted, { limit: MOST_MIXED });
                if (mine !== turn) return;
                answer = { Items: books.slice(start, start + PAGE_SIZE), TotalRecordCount: books.length };
            } else {
                answer = await server.items(itemsQuery(wanted, { start, limit: PAGE_SIZE, whole: true }));
            }
            if (mine !== turn) return;
            // The first page picks the shape, and the rest keep to it.
            if (!start && answer.Items.length) shape = fittedShape(block, answer.Items);
            items.className = 'grid ' + shape;
            learnPosters(answer.Items);
            const cards = answer.Items.map(item => card(item, shape, block.ShowTitles));
            if (start) items.append(...cards);
            else {
                items.replaceChildren(...cards);
                appear(items);
                if (!long && answer.TotalRecordCount > LONG) {
                    long = true;
                    drawTools();
                }
            }
            start += answer.Items.length;
            total = answer.Items.length ? answer.TotalRecordCount : start;
            if (!start) problem.replaceChildren(blank('empty', t('EmptyScreen'), t('NothingMatches')));
            busy = false;
            // A tall screen can still show the end after a page, and the observer only reports a change.
            if (near) requestAnimationFrame(() => near && more());
        } catch (error) {
            if (mine !== turn) return;
            busy = false;
            if (!session) return;
            if (!start) items.replaceChildren();
            problem.replaceChildren(failed(error, more));
            broken = true;
        }
    }
    drawTools();
    new IntersectionObserver(entries => {
        near = entries.at(-1).isIntersecting;
        if (near && !broken) more();
    }, { root: view, rootMargin: '800px' }).observe(end);
    return { element: page, refresh: async () => undefined };
}

// personView
// Someone in a cast: their picture, their life, and what they are in on this server.
function personView(id) {
    const body = h('div', {}, loading());
    let drawn = false;
    async function refresh() {
        try {
            const [person, films] = await Promise.all([server.item(id), server.items({ personIds: [id], recursive: true, includeItemTypes: ['Movie', 'Series', 'Book'], sortBy: ['PremiereDate', 'SortName'], sortOrder: ['Descending'], fields: ['PrimaryImageAspectRatio'], enableImageTypes: IMAGES, limit: 200 })]);
            const day = date => new Date(date).toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
            const dates = [person.PremiereDate && t('Born', day(person.PremiereDate)), person.EndDate && t('Died', day(person.EndDate)), person.ProductionLocations?.[0]].filter(Boolean);
            learnPosters(films.Items);
            body.replaceChildren(...present([
                h('div', { className: 'about someone' }, portrait({ Id: person.Id, Name: person.Name, PrimaryImageTag: person.ImageTags?.Primary }), h('div', { className: 'facts' }, h('h1', {}, person.Name), dates.map(line => h('p', { className: 'quiet small' }, line))),
                    person.Overview && h('p', { className: 'overview' }, person.Overview)),
                films.Items.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('AppearsIn'))), h('div', { className: 'grid poster' }, films.Items.map(film => card(film, 'poster', true))))]));
            if (!drawn) appear(body);
            drawn = true;
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!drawn) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element: h('div', { className: 'page' }, top('', true), body), refresh };
}

// itemView
// One item: its images, facts, what is inside it, and what it can do here. A download opens without the server.
function itemView(id) {
    const body = h('div', {}, loading());
    const element = h('div', { className: 'page' }, top('', true), body);
    const more = h('div', {});
    let update = () => undefined;
    let drawn = false;
    function draw(item, found) {
        const first = !drawn;
        drawn = true;
        const actions = stackWhenTight(h('div', { className: 'actions' }));
        const inside = h('section', { className: 'block', hidden: true });
        const target = targetOf(item, found);
        const marks = marksOf(item, server.setFavorite, server.setPlayed);
        update = () => {
            settle(actions, [playButtons(item, target), downloadButtons(item, target, found), marks].flat(2));
            fillInside(item, found, inside, target);
        };
        update();
        body.replaceChildren(...present([...itemParts(item, actions), inside, more]));
        if (first) appear(body);
    }
    // drawMore
    // The cast and what is like the item, which only the server knows.
    async function drawMore(item) {
        await still();
        const shows = document.documentElement.dataset;
        const people = shows.showCast === 'false' ? [] : (item.People || []).slice(0, MOST_PEOPLE);
        const cast = people.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t(isRead(item) ? 'Authors' : 'Cast'))), h('div', { className: 'row people' }, people.map(personCard)));
        const similar = h('section', { className: 'block', hidden: true });
        more.replaceChildren(...present([cast, similar]));
        if (shows.showSimilar === 'false' || !HAS_SIMILAR.includes(item.Type)) return;
        const found = await server.similar(item.Id, 12).catch(() => []);
        if (!found.length) return;
        const shape = item.Type === 'MusicAlbum' ? 'square' : 'poster';
        learnPosters(found);
        similar.replaceChildren(h('div', { className: 'head' }, h('h2', {}, t('Similar'))), h('div', { className: 'row ' + shape }, found.map(other => card(other, shape, true))));
        similar.hidden = false;
        appear(similar);
    }
    async function refresh() {
        const record = saved.get(id);
        if (record?.complete) {
            await openFiles(id);
            if (!drawn) draw(withMark(record.item), null);
        }
        try {
            const { item, found } = await readItem(id);
            if (item.Type === 'AudioBook') {
                if (history.state?.inside) sessionStorage.setItem('necto_apps_inside', '1');
                location.replace('#/book/' + id);
                return;
            }
            if (item.Type === 'Person') {
                location.replace('#/person/' + id);
                return;
            }
            draw(withMark(item), found);
            drawMore(item);
            if (isFilm(item) && item.PartCount !== undefined) prepareFilm(withMark(item)).catch(() => undefined);
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!drawn) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element, refresh, update: () => update() };
}

// itemParts
// An item's image, title, facts, buttons, and description.
function itemParts(item, actions) {
    const [title, line] = item.Type === 'Episode' || item.Type === 'Season' ? [item.Name, item.SeriesName] : captionOf(item);
    const writers = isRead(item) ? authorsOf(item) : [];
    const wide = ['Episode', 'Video', 'MusicVideo'].includes(item.Type);
    const shape = wide ? 'wide' : ['MusicAlbum', 'Audio', 'Playlist'].includes(item.Type) ? 'square' : 'poster';
    const facts = [placeName(item), item.Type !== 'Episode' && line !== String(item.ProductionYear) && item.ProductionYear, item.RunTimeTicks && !item.IsFolder && !isRead(item) && length(item.RunTimeTicks / TICKS), item.OfficialRating, item.CommunityRating && '★ ' + item.CommunityRating.toFixed(1)].filter(Boolean);
    const named = writers.length ? h('p', {}, writers.flatMap((person, i) => [i > 0 && ', ', h('a', { href: '#/person/' + person.Id }, person.Name)])) : line && h('p', {}, line);
    const lines = [named, h('p', { className: 'quiet small' }, facts.join(' · ')), item.Genres?.length > 0 && h('p', { className: 'quiet small' }, item.Genres.join(', '))];
    return about(item, shape, title, lines, actions, item.Overview);
}

// about
// The head of an item's page, in the layout the style gives it.
//
// Inputs
// item [object]: The item.
// shape [string]: The shape of its image.
// title [string]: Its title.
// lines [Array<HTMLElement>]: What stands under the title.
// actions [HTMLElement]: Its buttons.
// overview [string]: Its description, or nothing.
//
// Output
// [Array<HTMLElement>]: What the page starts with.
function about(item, shape, title, lines, actions, overview) {
    const text = overview && h('p', { className: 'overview' }, overview);
    if (document.documentElement.dataset.itemPage?.startsWith('Cinematic')) return [cinema(item, shape, title, lines, actions, text)];
    const backdrop = backdropOf(item) && frame(h('div', { className: 'backdrop' }), item, ROOT + backdropOf(item), { loading: 'eager', colors: false });
    return [backdrop, h('div', { className: 'about' }, art(item, shape), h('div', { className: 'facts' }, h('h1', {}, title), lines), actions, text)];
}

// cinema
// The cinematic head: the artwork across the top, fading into the page under the title. An item without a picture
// behind it, such as a book, fills the top with its cover, and has the cover beside the title on a wide screen. The
// layouts with a poster stand it over the artwork, or over nothing but its colors.
function cinema(item, shape, title, lines, actions, text) {
    const cover = coverOf(item.Id);
    const own = imageOf(item, shape, shape === 'wide' ? 1920 : 1000);
    const colors = document.documentElement.dataset.itemPage === 'CinematicColors';
    const scene = !colors && (shape === 'wide' ? own : backdropOf(item));
    // A wide image is already the artwork, so it is not shown twice.
    const posed = colors || (document.documentElement.dataset.itemPage === 'CinematicPoster' && shape !== 'wide');
    const sources = colors ? [] : scene ? [ROOT + scene, cover] : [cover, own && ROOT + own];
    const heard = progressOf(item);
    const logo = document.documentElement.dataset.tone !== 'light' && logoOf(item, title);
    const element = h('div', { className: 'cinema ' + (scene ? 'scene' : 'cover') + (posed ? ' posed' : '') + (colors ? ' colors' : '') },
        // The top takes the shape of a cover, so it shows whole on a phone.
        frame(h('div', { className: 'hero' }), item, sources, { loading: 'eager', onShape: shape => !scene && element.style.setProperty('--own', shape) }),
        (posed || !scene) && art(item, shape),
        h('div', { className: 'words' },
            h('div', { className: 'facts' }, h('h1', {}, logo || title), lines),
            heard > 0 && h('div', { className: 'heard' }, progressBar(heard)),
            actions, text));
    if (item.PrimaryImageAspectRatio) element.style.setProperty('--own', item.PrimaryImageAspectRatio);
    return element;
}

// playButtons
// The buttons on an item's page, in the order the app keeps them.
function playButtons(item, target) {
    if (!target) return item.IsFolder ? null : jellyfinLink(item);
    if (target.film) {
        const film = withMark(target.film);
        const at = startOf(film);
        const label = t(at > 0 ? 'Resume' : 'Play') + (target.named && placeName(film) ? ' ' + placeName(film) : '');
        const play = appButton('Play', 'play', label, () => playFilm(film, at, [...target.queue]));
        return [
            at > 0 ? filled(play, progressOf(film)) : play,
            at > 0 && appButton('StartOver', 'replay', t('StartOver'), () => playFilm(film, 0, [...target.queue]))
        ];
    }
    if (target.book) {
        const { UserData } = withMark(item);
        const going = !UserData?.Played && UserData?.PlaybackPositionTicks > 0;
        const read = appButton('Play', 'book', t(going ? 'Resume' : 'Read'), () => readBookNow(item.Id));
        return [
            going ? filled(read, progressOf(withMark(item))) : read,
            going && appButton('StartOver', 'replay', t('StartOver'), () => readBookNow(item.Id, true))
        ];
    }
    const { work, songs } = target;
    return [
        appButton('Play', 'play', t('Play'), () => { playWork(work, isPlaying(work.id) ? undefined : 0); go('#/player'); }),
        songs?.length > 1 && appButton('Shuffle', 'shuffle', t('Shuffle'), () => { playWork(musicWork(item, shuffled(songs), work.image), 0); go('#/player'); }),
        queueButton(work)
    ];
}

// queueButton
// Puts a book or an album after the one that plays. Nothing plays before it when there is none, or when this is it.
function queueButton(work) {
    return isPlaying() && !isPlaying(work.id) && has('Queue') && appButton('Queue', 'queue', t('AddToQueue'), () => queueWork(work));
}

// downloadButtons
// Starts, follows, or deletes the download of a film, an album, a book, or a season's episodes.
function downloadButtons(item, target, found) {
    const record = saved.get(item.Id);
    if (isRunning(item.Id) || isWaiting(item.Id)) {
        // How far it is shows whatever the look.
        const progress = appButton('Download', 'download', isRunning(item.Id) ? t('Downloading', percentOf(record)) : t('DownloadWaiting'), null, 'text', (isRunning(item.Id) ? percentOf(record) : 0) + '%');
        progress.classList.add('count');
        progress.disabled = true;
        return progress;
    }
    if (record) {
        return [
            !record.complete && appButton('Download', 'download', t('ResumeDownload'), () => resumeDownload(item.Id), 'both'),
            appButton('Download', 'trash', t('DeleteDownload'), () => askDelete(record, deleteDownload))
        ];
    }
    if (!session.canDownload || !target) return null;
    const button = onclick => appButton('Download', 'download', t('Download'), PREVIEW ? () => toast(t('DownloadInPreview')) : onclick);
    if (target.work) {
        return button(() => {
            download([workJob(target.work, item)]);
            toast(t('KeepOpen'));
        });
    }
    if (target.book) {
        return button(() => {
            download([readJob(item, imageOf(item, 'poster'))]);
            keepReader();
            toast(t('KeepOpen'));
        });
    }
    if (item.Type === 'Season') {
        const episodes = found.filter(i => isFilm(i) && !saved.has(i.Id) && !isWaiting(i.Id));
        return episodes.length ? button(() => downloadFilms(episodes)) : null;
    }
    // A film in several files would be kept without its later parts.
    return isFilm(item) && !(item.PartCount > 1) ? button(() => downloadFilms([item])) : null;
}

// downloadFilms
// Puts films in line, and says when one of them is converted first.
async function downloadFilms(films) {
    const jobs = [];
    for (const film of films) {
        try {
            const [item, { source }] = await Promise.all([server.item(film.Id), readOwnFile(film)]);
            jobs.push(filmJob(item, source, imageOf(item, 'wide')));
        } catch {
            toast(t('LoadFailed'));
            return;
        }
    }
    download(jobs);
    const other = jobs.find(job => !job.plays);
    toast(other ? t('Converts', other.item.Name) : t('KeepOpen'));
}

// mark
// A button that turns one of the viewer's marks on an item on or off.
function mark(item, kind, set, on, name, label) {
    const button = appButton(kind, name(on), label(on), async () => {
        button.disabled = true;
        try {
            await set(item.Id, !on);
            on = !on;
            draw();
            // A view that drew itself again has a new button in its place.
            pop(view.querySelector('.toggle[data-mark="' + kind + '"] svg'));
            markStale();
        } catch {
            if (session) toast(t('SaveFailed'));
        }
        button.disabled = false;
    });
    button.classList.add('toggle');
    button.dataset.mark = kind;
    function draw() {
        button.classList.toggle('on', !!on);
        button.title = label(on);
        button.setAttribute('aria-label', label(on));
        button.replaceChildren(icon(name(on)), h('span', {}, label(on)));
    }
    draw();
    return button;
}

// marksOf
// The buttons that make an item a favorite and mark it as played.
//
// Inputs
// item [object]: The item.
// setFavorite [function]: Saves whether it is a favorite, from its id and the new answer.
// setPlayed [function]: Saves whether it was played, in the same way.
//
// Output
// [Array<HTMLElement>]: The buttons.
function marksOf(item, setFavorite, setPlayed) {
    return [
        mark(item, 'Favorite', setFavorite, item.UserData?.IsFavorite, on => on ? 'favorite' : 'heart', on => t(on ? 'RemoveFavorite' : 'AddFavorite')),
        mark(item, 'Played', setPlayed, item.UserData?.Played, () => 'done', on => t(on ? 'MarkUnplayed' : 'MarkPlayed'))
    ];
}

// fillInside
// Shows what is inside an item: songs as a list that plays from the one tapped, and everything else as cards.
function fillInside(item, found, section, target) {
    if (target?.work) {
        section.hidden = target.work.parts.length < 2;
        settle(section, chapterList(target.work, at => { playWork(target.work, at); go('#/player'); }));
        return;
    }
    // The cards never change with what plays, so they are drawn once.
    if (!found?.length || section.childElementCount) return;
    section.hidden = false;
    const shape = item.Type === 'Season' ? 'wide' : 'poster';
    section.replaceChildren(h('div', { className: 'grid ' + shape }, found.map(i => card(item.Type === 'Season' ? { ...i, SeriesName: null } : i, shape, true))));
}

// bookView
// One audiobook, with the listener's place and marks, its chapters, and its download.
function bookView(id) {
    const body = h('div', {}, loading());
    const more = h('div', {});
    const element = h('div', { className: 'page' }, top('', true), body, more);
    let work = null;
    // drawMore
    // The other books of the same author.
    async function drawMore() {
        if (!work.line || document.documentElement.dataset.showSimilar === 'false') return;
        const books = await server.own('Necto/Books').catch(() => []);
        await still();
        const others = books.filter(book => book.Author === work.line && book.Id !== work.id).map(book => bookItem({ ...book, Place: placeOf(book.Id, book.Place) }));
        if (!others.length) return;
        const shape = fittedShape(blockOf({ ItemTypes: ['AudioBook'] }), others);
        more.replaceChildren(h('section', { className: 'block' }, h('a', { className: 'head', href: '#/author/' + encodeURIComponent(work.line) }, h('h2', {}, t('MoreBy', work.line)), icon('right')),
            h('div', { className: 'row ' + shape }, others.slice(0, 20).map(book => card(book, shape, true)))));
    }
    async function setFavorite(book, on) {
        await server.own('Necto/Books/' + book + '/Favorite', { method: on ? 'PUT' : 'DELETE' });
        work.item = { ...work.item, UserData: { ...work.item.UserData, IsFavorite: on } };
        update();
    }
    async function setPlayed(book, on) {
        work.place = await markBook(book, on);
        update();
    }
    function update() {
        if (!work) return;
        const place = placeOf(work.id, work.place);
        const own = isPlaying(work.id);
        const at = placeIn(work);
        const marks = bookmarksOf(work.id);
        const whole = work.ticks / TICKS;
        const item = { ...work.item, UserData: { ...work.item.UserData, Played: !own && !!place?.Finished, PlayedPercentage: at / whole * 100 } };
        const listen = to => {
            playWork(work, to);
            go('#/player');
        };
        const play = appButton('Play', 'play', t(at > 0 ? 'Resume' : 'Play'), () => listen(isPlaying(work.id) ? undefined : placeIn(work)));
        settle(body, [
            ...about(item, 'square', work.title, [
                work.line && h('p', {}, h('a', { href: '#/author/' + encodeURIComponent(work.line) }, work.line)), work.narrator && h('p', { className: 'quiet' }, t('ReadBy', work.narrator)),
                h('p', { className: 'quiet small' }, [work.year, length(whole), item.UserData.Played ? t('Finished') : at > 0 && t('Left', length(whole - at))].filter(Boolean).join(' · '))],
                stackWhenTight(h('div', { className: 'actions' },
                    at > 0 ? filled(play, at / whole) : play,
                    at > 0 && appButton('StartOver', 'replay', t('StartOver'), () => listen(0)),
                    queueButton(work),
                    downloadButtons({ ...work.item, Id: work.id }, { work }),
                    marksOf(item, setFavorite, setPlayed))), work.overview),
            marks.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('Bookmarks'))), bookmarkList(marks, false, update, mark => listen(mark.Position / TICKS))),
            h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('Chapters'))), chapterList(work, listen, at || null))]);
    }
    async function refresh() {
        const record = saved.get(id);
        if (record?.complete) {
            await openFiles(id);
            work ??= { ...record.work, item: record.item };
            update();
        }
        try {
            const first = !work;
            work = await readBook(id);
            await openFiles(work.id);
            update();
            if (first) appear(body);
            drawMore();
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!work) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element, refresh, update };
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
}

// ---- Routing

// markStale
// Has every other view read its items again when it is next opened.
function markStale() {
    kept.forEach(entry => { if (entry !== shown) entry.stale = true; });
}

// still
// Waits until the page stands still, so what is under the fold never slows its opening.
const still = () => moving?.finished.catch(() => undefined);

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
    const own = moving = document.startViewTransition(route);
    own.updateCallbackDone.catch(reportError);
    own.ready.catch(() => undefined);
    own.finished.catch(() => undefined).then(() => {
        if (moving !== own) return;
        moving = null;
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
