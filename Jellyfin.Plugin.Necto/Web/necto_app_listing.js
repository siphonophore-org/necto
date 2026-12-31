// necto_app_listing.js
// Every item a block matches, on a page of its own.

import { appear, choices, h, icon, menuSheet, server, session, sheet, t } from './core.js?v={{VERSION}}';
import { readBooks, readMixed } from './blocks.js?v={{VERSION}}';
import { learnPosters } from './fade.js?v={{VERSION}}';
import { blank, card, failed, waiting } from './items.js?v={{VERSION}}';
import { isBooks, isMixed } from './media.js?v={{VERSION}}';
import { PAGE_SIZE, albumOf, arrangeItems, fittedShape, itemsQuery, makersOf, namesIn, shapeOf } from './query.js?v={{VERSION}}';
import { top, view } from './view.js?v={{VERSION}}';

// What has an author or an artist to sort by. Jellyfin has no such order for all of it, so a list in it is read whole and put in order here.
const MADE = ['Book', 'AudioBook', 'MusicAlbum', 'Audio'];
// What a full list can be sorted by, each with its name and whether it starts at the newest or the highest.
const ORDERS = {
    SortName: ['SortTitle', false], DateCreated: ['SortDateCreated', true], PremiereDate: ['SortPremiereDate', true], CommunityRating: ['SortCommunityRating', true],
    DatePlayed: ['SortDatePlayed', true], PlayCount: ['SortPlayCount', true], Runtime: ['SortRuntime', false]
};
const BOOK_ORDERS = ['SortName', 'DateCreated', 'DatePlayed', 'Runtime'];

// ordersOf
// Lists what a block's items can be sorted by, with the words for them.
function ordersOf(block) {
    const types = block.ItemTypes;
    const own = isBooks(block) || isMixed(block) ? BOOK_ORDERS : Object.keys(ORDERS);
    // Everything by one author has nothing to choose.
    if (block.Author || !types.length || !types.every(type => MADE.includes(type))) return { orders: own, maker: null, album: false };
    const album = types.includes('Audio');
    return { orders: [...own.slice(0, 1), 'Maker', ...(album ? ['Album'] : []), ...own.slice(1)], maker: types.some(type => /Book/.test(type)) ? 'Author' : 'Artist', album };
}

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
// A list this long gets the letters along its edge.
const LONG = 40;
// A list that is put in order here is read whole, up to this many.
const MOST_MIXED = 5000;

// listView
// Every item a block matches, read as the reader scrolls. The reader sorts it, narrows it, and jumps to a letter. What the block itself narrows stays so.
export function listView(block) {
    const asked = { Sort: block.Sort === 'Random' ? 'SortName' : block.Sort, Descending: block.Descending, Watched: block.Watched, FavoritesOnly: block.FavoritesOnly, Genres: block.Genres, Maker: '', Album: '', Letter: '' };
    const { orders, maker, album } = ordersOf(block);
    const nameOf = order => t(order === 'Maker' ? maker : order === 'Album' ? 'Album' : ORDERS[order][0]);
    const now = { ...asked };
    let shape = shapeOf(block);
    const items = h('div', { className: 'grid ' + shape }, waiting(9, block.ShowTitles));
    const problem = h('div', { className: 'problem' });
    const end = h('div', {});
    const tools = h('div', { className: 'sorting' });
    const letters = h('nav', { className: 'letters', 'aria-label': t('JumpToLetter'), hidden: true });
    const page = h('div', { className: 'page' }, top(block.Title || t('AllItems'), true), tools, h('section', { className: 'block' }, items, problem), end, letters);
    let genres = null;
    let everything = null;
    let turn = 0;
    let total = Infinity;
    let whole = null;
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
        [start, total, whole, busy] = [0, Infinity, null, false];
        drawTools();
        view.scrollTo({ top: 0 });
        more();
    }

    function drawTools() {
        const narrowed = [now.Watched !== asked.Watched, now.FavoritesOnly !== asked.FavoritesOnly, now.Genres !== asked.Genres, now.Maker, now.Album].filter(Boolean).length;
        tools.replaceChildren(
            h('button', { type: 'button', className: 'chip', onclick: () => sheet(t('SortBy'), close => choices(orders.map(name => [nameOf(name), now.Sort === name, () => change({ Sort: name, Descending: !!ORDERS[name]?.[1], Letter: '' })]), close)) }, icon('list'), h('span', {}, nameOf(now.Sort))),
            h('button', { type: 'button', className: 'chip round', title: t(now.Descending ? 'Descending' : 'Ascending'), 'aria-label': t(now.Descending ? 'Descending' : 'Ascending'), onclick: () => change({ Descending: !now.Descending }) }, icon(now.Descending ? 'down' : 'up')),
            h('button', { type: 'button', className: 'chip' + (narrowed ? ' on' : ''), onclick: openFilters }, icon('tune'), h('span', {}, narrowed ? t('FiltersOn', narrowed) : t('Filters'))),
            ...narrowed ? [h('button', { type: 'button', className: 'chip', onclick: () => change({ Watched: asked.Watched, FavoritesOnly: asked.FavoritesOnly, Genres: asked.Genres, Maker: '', Album: '' }) }, icon('close'), h('span', {}, t('Clear')))] : []);
        letters.hidden = now.Sort !== 'SortName' || !(long || now.Letter);
        page.classList.toggle('lettered', !letters.hidden);
        letters.replaceChildren(...LETTERS.map(letter => h('button', { type: 'button', 'aria-pressed': String(letter === now.Letter), onclick: () => change({ Letter: letter === now.Letter ? '' : letter }) }, letter)));
    }

    // readWhole
    // Reads every item of a list that is put in order here, as Jellyfin orders it by name or by what else it knows.
    async function readWhole(wanted) {
        const plain = { ...wanted, Sort: ORDERS[wanted.Sort] ? wanted.Sort : 'SortName', Descending: !!ORDERS[wanted.Sort] && wanted.Descending };
        if (isBooks(block)) return readBooks(plain);
        if (isMixed(block)) return readMixed(plain, { limit: MOST_MIXED });
        return (await server.items(itemsQuery(plain, { limit: MOST_MIXED, whole: true }))).Items;
    }

    // nameFilter
    // A menu entry that keeps only what is under one of the names in the list. Another artist has other albums, so it lets go of the album.
    function nameFilter(symbol, key, label, names) {
        return names.length > 1 && { icon: symbol, label, value: now[key] || t('All'), options: ['', ...names].map(name => [name || t('All'), now[key] === name, () => change({ Album: '', [key]: name })]) };
    }

    async function openFilters() {
        if (maker) everything ??= await readWhole({ ...block, ...asked }).catch(() => null);
        // A block that names its genres offers only those, since Jellyfin matches any of the ones it is asked for.
        genres ??= block.Genres.length ? block.Genres : ((await server.filters({ recursive: true, includeItemTypes: block.ItemTypes.length ? block.ItemTypes : ['Movie', 'Series'], parentId: block.LibraryId || undefined }).catch(() => ({}))).Genres || []).map(genre => genre.Name);
        const watched = { All: 'All', Played: 'Watched', Unplayed: 'Unwatched', Resumable: 'Resumable' };
        const listed = everything || [];
        const one = now.Genres !== asked.Genres && now.Genres[0];
        menuSheet(t('Filters'), [
            asked.Watched === 'All' && { icon: 'done', label: t('Watched'), value: t(watched[now.Watched]), options: Object.keys(watched).map(key => [t(watched[key]), now.Watched === key, () => change({ Watched: key })]) },
            !asked.FavoritesOnly && { icon: 'heart', label: t('Favorites'), value: t(now.FavoritesOnly ? 'Only' : 'All'), options: [false, true].map(only => [t(only ? 'Only' : 'All'), now.FavoritesOnly === only, () => change({ FavoritesOnly: only })]) },
            genres.length > 1 && { icon: 'folder', label: t('Genre'), value: one || t('All'), options: [[t('All'), !one, () => change({ Genres: asked.Genres })], ...genres.map(genre => [genre, one === genre, () => change({ Genres: [genre] })])] },
            maker && nameFilter('person', 'Maker', t(maker), namesIn(listed, makersOf)),
            album && nameFilter('music', 'Album', t('Album'), namesIn(now.Maker ? arrangeItems(listed, { maker: now.Maker }) : listed, albumOf))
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
            if (isBooks(block) || isMixed(block) || !ORDERS[now.Sort] || now.Maker || now.Album) {
                whole ??= arrangeItems(await readWhole(wanted), { sort: now.Sort, descending: now.Descending, maker: now.Maker, album: now.Album });
                if (mine !== turn) return;
                answer = { Items: whole.slice(start, start + PAGE_SIZE), TotalRecordCount: whole.length };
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
