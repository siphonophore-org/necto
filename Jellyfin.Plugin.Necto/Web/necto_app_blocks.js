// necto_app_blocks.js
// The blocks a screen is made of. Each is drawn from its settings, with a refresh that reads what it shows again.

import { PREVIEW, ROOT, HttpError, appear, bus, go, h, icon, iconButton, isStill, layout, length, progressBar, server, session, size, t } from './core.js?v={{VERSION}}';
import { appButton, askDelete, asking, filled } from './buttons.js?v={{VERSION}}';
import { deleteDownload, isRunning, isWaiting, resumeDownload, saved, stateOf } from './downloads.js?v={{VERSION}}';
import { learnPosters } from './fade.js?v={{VERSION}}';
import { blank, card, failed, letterOf, prepareToPlay, setOffline, waiting } from './items.js?v={{VERSION}}';
import { TICKS, bookItem, booksOf, isBooks, isMixed, isRead, mixed, shuffled } from './media.js?v={{VERSION}}';
import { placeOf } from './places.js?v={{VERSION}}';
import { art, frame, logoOf } from './poster.js?v={{VERSION}}';
import { plainOf } from './prose.js?v={{VERSION}}';
import { IMAGES, PAGE_SIZE, backdropOf, blockOf, captionOf, fittedShape, imageOf, itemsQuery, progressOf, safeLink, shapeOf, startsWith } from './query.js?v={{VERSION}}';
import { drawRequests } from './requests.js?v={{VERSION}}';
import { drawActions, drawChartBlock, drawFormBlock, drawLights, drawRows, drawValues } from './services.js?v={{VERSION}}';
import { drawActivity, drawBookmarks, drawClock, drawServer, drawSessions, drawTasks } from './system.js?v={{VERSION}}';

// blockHead
// A block's heading, which opens the full list when there is one. A block without a title has none.
function blockHead(block, more) {
    if (!block.Title) return null;
    const heading = h('h2', {}, block.Title);
    return more ? h('a', { className: 'head', href: '#/list/' + block.Id }, heading, icon('right')) : h('div', { className: 'head' }, heading);
}

// The blocks that are drawn under a heading of their own.
const HEADED = {
    Rows: drawRows, Form: drawFormBlock, Lights: drawLights, Values: drawValues, Chart: drawChartBlock, Actions: drawActions,
    Sessions: drawSessions, Server: drawServer, Tasks: drawTasks, Activity: drawActivity, Bookmarks: drawBookmarks, Clock: drawClock
};

// The preview's blocks by their settings.
const drawn = new Map();
const MOST_DRAWN = 60;

// drawBlock
// Draws a block and answers with its element and a refresh that reads its items again.
//
// Inputs
// block [object]: The block.
// owner [string]: Where a component's own block stands, so the preview draws one for each place that shows the component.
export function drawBlock(block, owner = '') {
    const component = block.Type === 'Component' && layout.Components?.find(entry => entry.Id === block.ComponentId);
    const key = PREVIEW && JSON.stringify([owner, block, component, block.Tiles?.length || block.CallId || block.Actions?.length ? layout.Whole?.Services : null]);
    if (key && drawn.has(key)) return drawn.get(key);
    const draw = { NowPlaying: drawNowPlaying, List: drawList, Surprise: drawSurprise, Progress: drawProgress, Upcoming: drawUpcoming, PosterGrid: drawItems, PosterRow: drawItems, Continue: drawItems, Search: drawSearch, Text: drawText, Links: drawLinks, Downloads: drawDownloads, Featured: drawFeatured, Browse: drawBrowse, Requests: drawRequests, Component: drawComponent }[block.Type];
    const made = HEADED[block.Type] ? HEADED[block.Type](block, blockHead(block)) : draw ? draw(block) : { element: h('section', { hidden: true }), refresh: async () => undefined };
    if (!key) return made;
    // An edit draws the whole screen again, so the blocks it left alone are used again and not read again.
    let ready = null;
    const once = {
        element: made.element, update: made.update,
        get state() { return made.state; },
        get error() { return made.error; },
        refresh: () => (ready && made.state !== 'failed' ? ready : ready = made.refresh())
    };
    if (drawn.size >= MOST_DRAWN) drawn.delete(drawn.keys().next().value);
    drawn.set(key, once);
    return once;
}

// drawText
// A heading and a text.
function drawText(block) {
    return { element: h('section', { className: 'block words' }, blockHead(block), block.Text && h('p', {}, block.Text)), refresh: async () => undefined };
}

// drawLinks
// A list of links that open in the browser.
function drawLinks(block) {
    const links = block.Links.filter(link => safeLink(link.Url));
    return {
        element: h('section', { className: 'block' }, blockHead(block), h('div', { className: 'links' },
            links.map(link => h('a', { href: safeLink(link.Url), target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, link.Title), icon('right'))))),
        refresh: async () => undefined
    };
}

// sayEmpty
// Says in the builder's preview that a block is empty, since the app would hide it.
//
// Output
// [boolean]: Whether the block shows.
function sayEmpty(problem, some) {
    const says = PREVIEW && !some;
    problem.hidden = !says;
    if (says) problem.replaceChildren(blank('empty', t('NothingHere'), t('HiddenWhenEmpty')));
    return some || says;
}

const SHARED = 2000;
let shelf = null;

// readShelf
// Reads every book with its place. The blocks of a screen that ask at the same time share one answer.
function readShelf() {
    if (!shelf || shelf.server !== server || Date.now() - shelf.at > SHARED) {
        const mine = shelf = { server, at: Date.now(), books: server.own('Necto/Books') };
        mine.books.catch(() => { if (shelf === mine) shelf = null; });
    }
    return shelf.books;
}
bus.addEventListener('played', () => { shelf = null; });

// readBooks
// Reads the audiobooks a block matches, with the files of a split book put together.
export async function readBooks(block, term) {
    const query = { ...itemsQuery({ ...block, ItemTypes: ['AudioBook'], Watched: 'All' }, { whole: true }), limit: undefined, enableImages: false, enableUserData: false };
    const [files, books] = await Promise.all([server.items(query), readShelf()]);
    return booksOf(block, files.Items, books.map(book => ({ ...book, Place: placeOf(book.Id, book.Place) })), term).filter(book => !block.Author || book.Author === block.Author).filter(book => !block.Letter || startsWith(book.Title, block.Letter)).map(bookItem);
}

// others
// The part of a mixed block that is not audiobooks.
const others = block => ({ ...block, ItemTypes: block.ItemTypes.filter(type => type !== 'AudioBook') });

// readMixed
// Reads what a block with audiobooks and other things matches, with each audiobook whole.
//
// Inputs
// block [object]: The block.
// range [object]: term for a search, limit for each kind, and extra for what else to ask of the other items.
export async function readMixed(block, { term = '', limit = block.Limit, extra = {} } = {}) {
    const [books, rest] = await Promise.all([readBooks(block, term), server.items({ ...itemsQuery(others(block), { term, limit }), ...extra })]);
    return mixed(block, block.Sort === 'Random' ? shuffled(books) : books, rest.Items, term);
}

// readItems
// Reads the items a block shows on its screen.
async function readItems(block) {
    if (isBooks(block)) return (await readBooks(block)).slice(0, block.Limit);
    if (isMixed(block)) return (await readMixed(block)).slice(0, block.Limit);
    if (!['Continue', 'NowPlaying'].includes(block.Type)) return (await server.items(itemsQuery(block))).Items;
    if (block.Feed === 'Reading') return (await server.items({ ...itemsQuery({ ...blockOf({ ItemTypes: ['Book'], Watched: 'Resumable', Sort: 'DatePlayed', Descending: true }), LibraryId: block.LibraryId, Limit: block.Limit }) })).Items;
    const query = { limit: block.Limit, enableImageTypes: IMAGES, parentId: block.LibraryId || undefined };
    return block.Feed === 'NextUp' ? server.nextUp({ enableResumable: false, ...query }) : server.resumable(query);
}

// drawItems
// A grid or a row of items. An empty one hides itself, except in the builder's preview, where it says so. Its state tells the screen.
function drawItems(block) {
    const shape = shapeOf(block);
    const row = block.Type !== 'PosterGrid';
    const titles = block.Type === 'Continue' || block.ShowTitles;
    const items = h('div', { className: (row ? 'row ' : 'grid ') + shape }, waiting(Math.min(block.Limit, 6), titles));
    const problem = h('div', { className: 'problem', hidden: true });
    const element = h('section', { className: 'block' }, blockHead(block, block.Type !== 'Continue'), items, problem);
    let read = false;
    let last = '';
    const made = { element, refresh, state: 'waiting', error: null };
    async function refresh() {
        try {
            const found = await readItems(block);
            const now = JSON.stringify(found);
            // Cards that are the same stay, so a list never blinks or loses its place.
            if (now !== last) {
                const fitted = fittedShape(block, found);
                items.className = (row ? 'row ' : 'grid ') + fitted;
                learnPosters(found);
                items.replaceChildren(...found.map(item => card(item, fitted, titles)));
            }
            last = now;
            if (!read) appear(items);
            read = true;
            items.hidden = !found.length;
            element.hidden = !sayEmpty(problem, found.length > 0);
            made.state = element.hidden ? 'empty' : 'shown';
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (read) return;
            items.hidden = true;
            problem.hidden = false;
            problem.replaceChildren(failed(error, refresh));
            element.hidden = false;
            made.state = 'failed';
            made.error = error;
        }
    }
    return made;
}

// drawSearch
// A search box with its results under it. Only the latest search's answer is shown.
function drawSearch(block) {
    const shape = shapeOf(block);
    const items = h('div', { className: 'grid ' + shape });
    const problem = h('div', { className: 'problem' }, blank('search', t('SearchHint')));
    let turn = 0;
    let timer = 0;
    async function search() {
        const mine = ++turn;
        const term = input.value.trim();
        if (!term) {
            items.replaceChildren();
            problem.replaceChildren(blank('search', t('SearchHint')));
            return;
        }
        try {
            const found = isBooks(block) ? await readBooks(block, term) : isMixed(block) ? await readMixed(block, { term, limit: PAGE_SIZE }) : (await server.items(itemsQuery(block, { term, limit: PAGE_SIZE }))).Items;
            if (mine !== turn) return;
            const fitted = fittedShape(block, found);
            items.className = 'grid ' + fitted;
            learnPosters(found);
            items.replaceChildren(...found.map(item => card(item, fitted, true)));
            problem.replaceChildren(...found.length ? [] : [blank('nothing', t('NothingMatchesTerm', term), t('SearchAgainHint'))]);
        } catch (error) {
            if (mine !== turn || !session) return;
            items.replaceChildren();
            problem.replaceChildren(failed(error, search));
        }
    }
    const input = h('input', {
        className: 'field', type: 'search', placeholder: t('Search'), 'aria-label': block.Title || t('Search'), enterKeyHint: 'search', autocomplete: 'off',
        oninput: () => { clearTimeout(timer); timer = setTimeout(search, 300); },
        onkeydown: event => event.key === 'Enter' && input.blur()
    });
    input.style.marginBottom = '1rem';
    return { element: h('section', { className: 'block' }, blockHead(block), input, items, problem), refresh: async () => { if (input.value.trim()) await search(); } };
}

// drawDownloads
// What is downloaded on this device, which plays without the server.
function drawDownloads(block) {
    const items = h('div', { className: 'saved downloads' });
    const note = h('div', { className: 'problem' });
    function update() {
        const records = [...saved.values()].sort((a, b) => (a.item.SeriesName || a.item.Name).localeCompare(b.item.SeriesName || b.item.Name) || (a.item.IndexNumber ?? 0) - (b.item.IndexNumber ?? 0));
        const used = records.reduce((sum, record) => sum + record.bytes, 0);
        items.hidden = !records.length;
        note.replaceChildren(PREVIEW || !records.length ? blank('download', t('NoDownloads'), t(PREVIEW ? 'DownloadsPreview' : 'DownloadsHint')) : h('p', { className: 'quiet' }, t('SpaceUsed', size(used))));
        items.replaceChildren(...records.map(record => {
            const [title, line] = captionOf(record.item);
            return h('div', { className: 'line' },
                h('a', { href: (record.kind === 'book' ? '#/book/' : '#/item/') + record.id }, art({ ...record.item, PrimaryImageAspectRatio: record.work?.ratio || record.item.PrimaryImageAspectRatio, UserData: null }, { film: 'wide', read: 'poster' }[record.kind] || 'square'),
                    h('div', { className: 'text' }, h('b', {}, title), line && h('span', { className: 'quiet small' }, line), h('span', { className: 'quiet small' }, stateOf(record)))),
                !record.complete && !isRunning(record.id) && !isWaiting(record.id) && iconButton('download', t('ResumeDownload'), () => resumeDownload(record.id)),
                iconButton('trash', t('DeleteDownload'), () => askDelete(record, deleteDownload)));
        }));
    }
    update();
    return { element: h('section', { className: 'block' }, blockHead(block), items, note), refresh: async () => update(), update };
}

// ---- Featured

const TURN = 8000;

// readFeatured
// Reads the items of a banner: the ones picked by hand, in their order, or what its filters match.
async function readFeatured(block) {
    const images = { fields: ['PrimaryImageAspectRatio', 'Overview', 'Genres', 'People'], enableImageTypes: [...IMAGES, 'Logo'] };
    if (!block.ItemIds?.length && isMixed(block)) return (await readMixed(block, { extra: images })).slice(0, block.Limit);
    if (!block.ItemIds?.length) return isBooks(block) ? (await readBooks(block)).slice(0, block.Limit) : (await server.items({ ...itemsQuery(block), ...images })).Items;
    const { Items } = await server.items({ ids: block.ItemIds, ...images });
    // A picked audiobook may be one file of a split book, which shows as the whole book.
    const books = Items.some(item => item.Type === 'AudioBook') ? await readShelf() : [];
    const plain = id => id.replaceAll('-', '');
    return block.ItemIds.map(id => Items.find(item => plain(item.Id) === plain(id))).filter(Boolean).map(item => {
        const book = item.Type === 'AudioBook' && books.find(entry => entry.PartIds.some(part => plain(part) === plain(item.Id)));
        return book ? bookItem({ ...book, Place: placeOf(book.Id, book.Place) }) : item;
    });
}

// playNow
// A button that plays an item from outside its page. What it needs is read before the tap, which is the only time a phone lets sound start.
//
// Inputs
// item [object]: The item.
// page [string]: Its page, which opens when it cannot be read.
//
// Output
// [object]: The button as element, and prepare, which reads what it needs.
function playNow(item, page) {
    let start = null;
    let ready = null;
    const prepare = () => { start ??= prepareToPlay(item).catch(() => () => go(page)); start.then(play => { ready = play; }); };
    const element = appButton('Play', 'play', t(item.UserData?.PlayedPercentage > 0 ? 'Resume' : isRead(item) ? 'Read' : 'Play'), () => { if (ready) ready(); else { prepare(); start.then(play => play()); } });
    return { element, prepare };
}

// slide
// One item of a banner over its artwork. An item without a wide picture shows its cover on its own colors.
function slide(item) {
    const [title, line] = captionOf(item);
    const wide = backdropOf(item);
    const page = (item.Type === 'AudioBook' ? '#/book/' : '#/item/') + item.Id;
    const play = playNow(item, page);
    const facts = [line, ...(item.Genres || []).slice(0, 2)].filter(Boolean).join(' · ');
    const element = h('article', { className: 'slide' + (wide ? '' : ' cover'), 'aria-label': title },
        frame(h('div', { className: 'backing' }), item, wide && ROOT + wide, { loading: 'eager', keep: !wide && !imageOf(item, 'poster') }),
        !wide && imageOf(item, 'poster') && art({ ...item, UserData: null }, 'poster', 800),
        h('div', { className: 'words' },
            h('h2', {}, h('a', { href: page }, logoOf(item, title) || title)),
            facts && h('p', { className: 'small' }, facts),
            item.Overview && h('p', { className: 'blurb small' }, plainOf(item.Overview, letterOf)),
            h('div', { className: 'actions' },
                play.element,
                appButton('Details', 'info', t('Details'), page))));
    element.prepare = play.prepare;
    return element;
}

// drawFeatured
// A banner that shows one item at a time and goes round without an end. It moves on by itself until someone touches it, and never for a viewer who asked for less motion.
function drawFeatured(block) {
    const track = h('div', { className: 'slides' }, h('div', { className: 'slide waiting' }, h('div', { className: 'art' })));
    const dots = h('div', { className: 'dots', hidden: true });
    const problem = h('div', { className: 'problem', hidden: true });
    const element = h('section', { className: 'block featured' }, blockHead(block), h('div', { className: 'frame' }, track, dots), problem);
    const made = { element, refresh, update: start, state: 'waiting', error: null };
    let slides = [];
    let timer = 0;
    let touched = false;
    let last = '';
    let here = 0;
    let held = false;
    // A copy of the last slide stands before the first, and one of the first after the last, so the banner turns either way without running back.
    const loops = () => slides.length > 1;
    const put = (spot, behavior) => track.scrollTo({ left: spot * track.clientWidth, behavior });
    const show = index => put(index + (loops() ? 1 : 0), isStill() ? 'instant' : 'smooth');
    const settleOn = index => put(index + (loops() ? 1 : 0), 'instant');
    function mark() {
        if (held || !track.clientWidth || !slides.length) return;
        const spot = Math.round(track.scrollLeft / track.clientWidth);
        here = loops() ? (spot - 1 + slides.length) % slides.length : 0;
        // A copy gives way to the slide it stands for, which looks the same.
        if (loops() && (spot < 1 || spot > slides.length)) settleOn(here);
        [...dots.children].forEach((dot, i) => (i === here ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')));
        slides[here].prepare();
    }
    function start() {
        clearTimeout(timer);
        if (!block.Rotate || touched || slides.length < 2 || isStill()) return;
        timer = setTimeout(() => {
            // A banner that left the screen stops, and starts again when its screen opens.
            if (!element.isConnected) return;
            if (!document.hidden) show(here + 1);
            start();
        }, TURN);
    }
    const stop = () => { touched = true; clearTimeout(timer); };
    for (const name of ['pointerdown', 'wheel', 'focusin']) element.addEventListener(name, stop, { passive: true });
    let settling = 0;
    const settle = () => { clearTimeout(settling); settling = setTimeout(mark, 80); };
    track.addEventListener('scroll', settle, { passive: true });
    // The banner stays put under a finger.
    track.addEventListener('touchstart', () => { held = true; }, { passive: true });
    for (const name of ['touchend', 'touchcancel']) track.addEventListener(name, () => { held = false; settle(); }, { passive: true });
    // A banner loses its place when its screen closes or the page changes width.
    new ResizeObserver(() => track.clientWidth && slides.length && settleOn(here)).observe(track);
    async function refresh() {
        try {
            const found = await readFeatured(block);
            element.hidden = !sayEmpty(problem, found.length > 0);
            made.state = element.hidden ? 'empty' : 'shown';
            element.children[element.children.length - 2].hidden = !found.length;
            const now = JSON.stringify(found);
            if (now !== last) {
                last = now;
                slides = found.map(slide);
                const copy = item => Object.assign(slide(item), { inert: true, ariaHidden: 'true' });
                track.replaceChildren(...loops() ? [copy(found.at(-1)), ...slides, copy(found[0])] : slides);
                here = Math.min(here, Math.max(slides.length - 1, 0));
                settleOn(here);
                appear(track);
                dots.hidden = slides.length < 2;
                dots.replaceChildren(...found.map((item, i) => h('button', { type: 'button', 'aria-label': captionOf(item)[0], onclick: () => show(i) })));
                if (slides.length) mark();
            }
            start();
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            made.state = 'failed';
            made.error = error;
            if (slides.length) return;
            element.children[element.children.length - 2].hidden = true;
            problem.hidden = false;
            problem.replaceChildren(failed(error, refresh));
        }
    }
    return made;
}

// ---- Browse

// The items a library's tile opens, by the kind of library.
const LIBRARY_TYPES = { movies: 'Movie', tvshows: 'Series', music: 'MusicAlbum', boxsets: 'BoxSet', playlists: 'Playlist', musicvideos: 'MusicVideo', homevideos: 'Video' };

// bookTypes
// Tells whether a library of books holds ones to read, ones to hear, or both.
async function bookTypes(parentId) {
    const some = async type => (await server.items({ parentId, recursive: true, includeItemTypes: [type], limit: 1, enableTotalRecordCount: false, enableImages: false })).Items.length > 0;
    const [read, heard] = await Promise.all([some('Book'), some('AudioBook')]);
    return [heard && 'AudioBook', read && 'Book'].filter(Boolean).join() || 'Book';
}

// readTiles
// Reads what a Browse block has a tile for, each with its name, the address it opens, and its image or nothing.
async function readTiles(block) {
    const into = (value, name, type = '') => ['#/in', block.Id, ...[value, name, type].map(encodeURIComponent)].join('/');
    switch (block.BrowseBy) {
        case 'Libraries': {
            const views = await server.views();
            const types = new Map(await Promise.all(views.map(async view => [view.Id, view.CollectionType === 'books' ? await bookTypes(view.Id) : LIBRARY_TYPES[view.CollectionType] || ''])));
            return views.map(view => ({ Id: view.Id, Name: view.Name, href: into(view.Id, view.Name, types.get(view.Id)), image: imageOf(view, 'wide') }));
        }
        case 'Collections':
            return (await server.items({ ...itemsQuery({ ...block, ItemTypes: ['BoxSet'], Sort: 'SortName', Watched: 'All', Genres: [], Tags: [] }), limit: undefined })).Items.map(item => ({ Id: item.Id, Name: item.Name, ImageBlurHashes: item.ImageBlurHashes, href: '#/item/' + item.Id, image: imageOf(item, 'wide') }));
        case 'Authors':
            return [...new Set((await readShelf()).map(book => book.Author).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(name => ({ Id: name, Name: name, href: '#/author/' + encodeURIComponent(name), image: null }));
        default:
            return ((await server.filters({ recursive: true, includeItemTypes: block.ItemTypes.length ? block.ItemTypes : ['Movie', 'Series'], parentId: block.LibraryId || undefined })).Genres || []).map(({ Name }) => ({ Id: Name, Name, href: into(Name, Name), image: null }));
    }
}

// drawBrowse
// A tile for each genre, library, collection, or author, which opens everything in it.
function drawBrowse(block) {
    const items = h('div', { className: 'tiles' }, Array.from({ length: 6 }, () => h('div', { className: 'waiting' }, h('div', { className: 'art' }))));
    const problem = h('div', { className: 'problem', hidden: true });
    const element = h('section', { className: 'block' }, blockHead(block), items, problem);
    let read = false;
    const made = { element, refresh, state: 'waiting', error: null };
    async function refresh() {
        try {
            const found = await readTiles(block);
            items.replaceChildren(...found.map(tile => h('a', { className: 'tile', href: tile.href },
                frame(h('div', { className: 'art' + (tile.image ? ' pictured' : '') }), tile, tile.image && ROOT + tile.image, { keep: false }, h('b', {}, tile.Name)))));
            if (!read) appear(items);
            read = true;
            items.hidden = !found.length;
            element.hidden = !sayEmpty(problem, found.length > 0);
            made.state = element.hidden ? 'empty' : 'shown';
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (read) return;
            items.hidden = true;
            problem.hidden = false;
            problem.replaceChildren(failed(error, refresh));
            made.state = 'failed';
            made.error = error;
        }
    }
    return made;
}

// ---- One thing at a time, and lines

// drawFrom
// A block that is read from the server and drawn again only when what it shows changed. An empty one hides itself, except in the builder's preview.
//
// Inputs
// className [string]: The class of what holds its items.
// heading [HTMLElement]: Its heading, or nothing.
// read [function]: Reads what it shows, or nothing when there is none.
// draw [function]: Draws what was read.
//
// Output
// [object]: The block's element, its refresh, and its state.
function drawFrom(className, heading, read, draw) {
    const host = h('div', { className }, h('div', { className: 'waiting' }, h('div', { className: 'art wide' })));
    const problem = h('div', { className: 'problem', hidden: true });
    const element = h('section', { className: 'block' }, heading, host, problem);
    const made = { element, refresh, state: 'waiting', error: null };
    let last = null;
    async function refresh() {
        try {
            const found = await read();
            const now = JSON.stringify(found);
            const some = Array.isArray(found) ? found.length > 0 : !!found;
            if (now !== last) {
                const first = last === null;
                last = now;
                host.replaceChildren(...some ? [draw(found)].flat() : []);
                if (first) appear(host);
            }
            host.hidden = !some;
            element.hidden = !sayEmpty(problem, some);
            made.state = element.hidden ? 'empty' : 'shown';
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (last !== null) return;
            host.hidden = true;
            problem.hidden = false;
            problem.replaceChildren(failed(error, refresh));
            made.state = 'failed';
            made.error = error;
        }
    }
    return made;
}

const pageOf = item => (item.Type === 'AudioBook' ? '#/book/' : '#/item/') + item.Id;

// howFar
// Says how far the viewer is in an item: what is left of it, or that it is finished.
function howFar(item) {
    const share = progressOf(item);
    const book = item.Type === 'AudioBook' || isRead(item);
    if (item.UserData?.Played) return t(book ? 'Finished' : 'Watched');
    // Jellyfin counts a book's pages where a film has its time.
    if (isRead(item)) return share > 0 ? t('ReadShare', Math.max(Math.floor(share * 100), 1)) : '';
    return share > 0 && item.RunTimeTicks ? t('Left', length(item.RunTimeTicks / TICKS * (1 - share))) : item.RunTimeTicks && !item.IsFolder ? length(item.RunTimeTicks / TICKS) : '';
}

// oneCard
// One item on a panel, with its cover, how far the viewer is, and buttons.
function oneCard(item, more) {
    const [title, line] = captionOf(item);
    const share = progressOf(item);
    const shape = item.Type === 'AudioBook' || item.Type === 'MusicAlbum' ? 'square' : 'poster';
    const play = playNow(item, pageOf(item));
    play.prepare();
    return h('div', { className: 'one' },
        h('a', { href: pageOf(item), tabIndex: -1, 'aria-hidden': 'true' }, art({ ...item, UserData: null }, shape)),
        h('div', { className: 'words' },
            h('h3', {}, h('a', { href: pageOf(item) }, title)),
            line && h('p', { className: 'quiet' }, line),
            howFar(item) && h('p', { className: 'quiet small' }, howFar(item)),
            h('div', { className: 'actions' }, share > 0 ? filled(play.element, share) : play.element, more)));
}

// drawNowPlaying
// What the viewer started last, ready to continue.
function drawNowPlaying(block) {
    return drawFrom('', blockHead(block), async () => (await readItems({ ...block, Limit: 1 }))[0] || null, item => oneCard(item));
}

const PICKS = 12;

// drawSurprise
// One random item, and a button for another. A few are read at a time, so another shows at once.
function drawSurprise(block) {
    let picks = [];
    const read = async () => {
        if (isBooks(block)) return shuffled(await readBooks(block)).slice(0, PICKS);
        if (isMixed(block)) return shuffled((await readMixed({ ...block, Sort: 'Random', Limit: PICKS })).slice(0, PICKS));
        return (await server.items(itemsQuery({ ...block, Sort: 'Random', Limit: PICKS }))).Items;
    };
    const host = h('div', {});
    async function another() {
        const before = picks.shift();
        if (!picks.length) picks = (await read().catch(() => [])).filter(item => item.Id !== before?.Id);
        if (!picks.length && before) picks = [before];
        // The card takes its button with it, so the keyboard goes on to the next one's.
        const typed = host.contains(document.activeElement);
        const button = show();
        if (typed) button.focus({ preventScroll: true });
    }
    function show() {
        const button = appButton('Another', 'shuffle', t('Another'), another);
        host.replaceChildren(oneCard(picks[0], button));
        appear(host);
        return button;
    }
    // The pick stays while the viewer goes to its page and back.
    return drawFrom('', blockHead(block), async () => {
        if (!picks.length) picks = await read();
        return picks.length > 0;
    }, () => {
        show();
        return host;
    });
}

// drawList
// Items under each other, each in one line with a small image.
function drawList(block) {
    return drawFrom('saved', blockHead(block, true), () => readItems(block), found => {
        learnPosters(found);
        const shape = fittedShape(block, found);
        return found.map(item => {
            const [title, line] = captionOf(item);
            return h('div', { className: 'line' }, h('a', { href: pageOf(item) }, art({ ...item, UserData: null }, shape),
                h('div', { className: 'text' }, h('b', {}, title), line && h('span', { className: 'quiet small' }, line), howFar(item) && h('span', { className: 'quiet small' }, howFar(item)), progressOf(item) > 0 && progressBar(progressOf(item))), icon('right')));
        });
    });
}

// countOf
// Counts the items a block matches.
async function countOf(block, only = {}) {
    if (isBooks(block)) return (await readBooks({ ...block, ...only })).length;
    if (isMixed(block)) return (await Promise.all([{ ...block, ItemTypes: ['AudioBook'] }, others(block)].map(part => countOf(part, only)))).reduce((sum, count) => sum + count, 0);
    return (await server.items(itemsQuery({ ...block, ...only }, { limit: 0, whole: true }))).TotalRecordCount || 0;
}

// drawProgress
// How many of the items the viewer finished, started, and has not started.
function drawProgress(block) {
    const read = async () => {
        if (isBooks(block)) {
            const books = await readBooks({ ...block, Watched: 'All' });
            const [done, started] = [books.filter(book => book.UserData.Played).length, books.filter(book => !book.UserData.Played && progressOf(book) > 0).length];
            return books.length ? { done, started, rest: books.length - done - started } : null;
        }
        const [all, done, started] = await Promise.all([countOf(block, { Watched: 'All' }), countOf(block, { Watched: 'Played' }), countOf(block, { Watched: 'Resumable' })]);
        return all ? { done, started, rest: Math.max(all - done - started, 0) } : null;
    };
    return drawFrom('totals', blockHead(block), read, ({ done, started, rest }) => [
        h('div', { className: 'share', 'aria-hidden': 'true' }, [['done', done], ['started', started], ['rest', rest]].filter(([, count]) => count).map(([name, count]) => {
            const part = h('i', { className: name });
            part.style.flexGrow = count;
            return part;
        })),
        h('div', { className: 'numbers' }, [['done', 'Finished', done], ['started', 'InProgress', started], ['rest', 'NotStarted', rest]].map(([name, label, count]) => h('div', { className: name }, h('b', {}, count.toLocaleString(document.documentElement.lang || undefined)), h('span', { className: 'quiet small' }, t(label)))))
    ]);
}

// drawUpcoming
// The episodes that air next, each with its day.
function drawUpcoming(block) {
    const day = date => new Date(date).toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const read = () => server.upcoming({ limit: block.Limit, parentId: block.LibraryId || undefined, fields: ['PrimaryImageAspectRatio'], enableImageTypes: IMAGES });
    return drawFrom('row wide', blockHead(block), read, found => found.map(item => {
        const made = card(item, 'wide', true);
        if (item.PremiereDate) made.append(h('span', { className: 'quiet' }, day(item.PremiereDate)));
        return made;
    }));
}

// ---- Components

// pieceImage
// Reads an item's artwork into an image piece, or behind a component.
async function pieceImage(host, id, shape, width) {
    try {
        const item = await server.item(id);
        const address = (shape === 'scene' && backdropOf(item)) || imageOf(item, shape === 'scene' ? 'wide' : shape, width);
        frame(host, item, address && ROOT + address, { words: shape === 'scene' ? '' : item.Name, alt: shape === 'scene' ? '' : item.Name, whole: shape !== 'scene' && item.Type === 'AudioBook' });
    } catch (error) {
        if (!session) return;
        if (!(error instanceof HttpError)) setOffline(true);
        host.hidden = true;
    }
}

// greeting
// Greets the viewer by name for the time of day.
const greeting = (hour, name) => t(hour >= 5 && hour < 12 ? 'Morning' : hour >= 12 && hour < 18 ? 'Afternoon' : 'Evening', name);

// drawPiece
// Draws one piece of a component, and answers with its element and what reads it again. A piece that can be empty says so in its state.
function drawPiece(piece, owner) {
    const size = piece.Size.toLowerCase();
    const still = element => ({ element, refresh: async () => undefined });
    switch (piece.Kind) {
        case 'Heading': return still(piece.Text ? h('h2', { className: 'piece heading ' + size }, piece.Text) : null);
        case 'Text': return still(piece.Text ? h('p', { className: 'piece text-piece ' + size }, piece.Text) : null);
        case 'Symbol': return still(piece.Symbol ? h('div', { className: 'piece symbol ' + size }, icon(piece.Symbol)) : null);
        case 'Divider': return still(h('hr', { className: 'piece' }));
        case 'Image': {
            const shape = piece.Shape === 'Auto' ? 'poster' : piece.Shape.toLowerCase();
            const art = h('div', { className: 'art ' + shape });
            const link = piece.ItemId ? h('a', { className: 'piece image ' + size + ' ' + shape, href: '#/item/' + piece.ItemId }, art) : PREVIEW ? h('div', { className: 'piece image ' + size + ' ' + shape }, art) : null;
            return { element: link, refresh: async () => piece.ItemId && pieceImage(art, piece.ItemId, shape, 600) };
        }
        case 'Button': {
            const href = { Screen: layout.Screens.some(screen => screen.Id === piece.ScreenId) && '#/screen/' + piece.ScreenId, Item: piece.ItemId && '#/item/' + piece.ItemId, Link: safeLink(piece.Url) }[piece.Target];
            if (!piece.Text && !piece.Symbol) return still(null);
            // A button with nowhere to go shows only in the preview, marked as one.
            if (!href && !PREVIEW) return still(null);
            const open = () => { if (piece.Target === 'Link') window.open(href, '_blank', 'noopener,noreferrer'); else if (href) go(href); };
            const label = piece.Text || layout.Screens.find(screen => screen.Id === piece.ScreenId)?.Title || t('Open');
            return still(h('button', { type: 'button', className: 'piece button ' + piece.Style.toLowerCase() + (href ? '' : ' nowhere'), 'aria-label': label, onclick: piece.Style === 'Destructive' ? asking(label, open) : open }, piece.Symbol && icon(piece.Symbol), piece.Text && h('span', {}, piece.Text)));
        }
        case 'Greeting': {
            const words = h('h2', { className: 'piece heading ' + size });
            const write = () => { words.textContent = session?.name ? greeting(new Date().getHours(), session.name) : ''; };
            write();
            return { element: words, refresh: async () => write(), update: write };
        }
        case 'Count': {
            if (!piece.Block) return still(null);
            const number = h('b', { className: 'number' }, '–');
            const problem = h('div', { role: 'status' });
            let read = false;
            const refresh = async () => {
                try {
                    number.textContent = (await countOf(piece.Block)).toLocaleString(document.documentElement.lang || undefined);
                    read = true;
                    problem.replaceChildren();
                } catch (error) {
                    if (!session) return;
                    const away = !(error instanceof HttpError);
                    if (away) setOffline(true);
                    // A number that was read before stays.
                    if (!read) problem.replaceChildren(h('p', { className: 'quiet small' }, t(away ? 'NoServer' : 'LoadFailed')), h('button', { type: 'button', className: 'button', onclick: refresh }, t('Retry')));
                }
            };
            return { element: h('div', { className: 'piece tally ' + size }, number, piece.Text && h('span', {}, piece.Text), problem), refresh };
        }
        case 'Items': {
            if (!piece.Block) return still(null);
            const made = drawBlock(piece.Block, owner);
            made.element.classList.add('piece');
            return made;
        }
        default: return still(null);
    }
}

// stateOfAll
// Says how a component stands from its pieces. It is empty only when every piece is, and failed when nothing in it shows and a piece could not be read.
export function stateOfAll(states) {
    return ['shown', 'waiting', 'failed'].find(state => states.includes(state)) || 'empty';
}

// drawComponent
// One of the app's own components, from its pieces.
function drawComponent(block) {
    const component = layout.Components?.find(entry => entry.Id === block.ComponentId);
    const pieces = (component?.Pieces || []).map((piece, i) => drawPiece(piece, block.Id + ' ' + i)).filter(piece => piece.element);
    if (!pieces.length) return { element: h('section', { className: 'block', hidden: !PREVIEW }, PREVIEW && blank('grid', t('ComponentEmpty'))), refresh: async () => undefined, state: PREVIEW ? 'shown' : 'empty' };
    const pictured = component.Background === 'Picture' && component.ItemId;
    const scene = pictured && h('div', { className: 'backing' });
    const body = h('div', { className: 'component ' + component.Layout.toLowerCase() + ' ' + component.Align.toLowerCase() + ' on-' + (component.Background === 'Picture' && !pictured ? 'panel' : component.Background.toLowerCase()) }, scene, h('div', { className: 'pieces' }, pieces.map(piece => piece.element)));
    return {
        element: h('section', { className: 'block' }, blockHead(block), body),
        get state() { return stateOfAll(pieces.map(piece => piece.state || 'shown')); },
        get error() { return pieces.find(piece => piece.error)?.error; },
        refresh: async () => { await Promise.all([scene && pieceImage(scene, component.ItemId, 'scene', 1280), ...pieces.map(piece => piece.refresh())]); },
        update: () => pieces.forEach(piece => piece.update?.())
    };
}
