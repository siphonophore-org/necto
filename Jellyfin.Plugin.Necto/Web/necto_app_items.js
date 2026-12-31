// necto_app_items.js
// How an item is drawn anywhere in an app, what stands in for one, and reading and playing it.

import { ROOT, HttpError, go, goBack, h, icon, server, t } from './core.js?v={{VERSION}}';
import { openFiles, saved, withMark } from './downloads.js?v={{VERSION}}';
import { TICKS, bookItem, bookWork, isFilm, isRead, isSong, musicWork, startOf } from './media.js?v={{VERSION}}';
import { placeOf } from './places.js?v={{VERSION}}';
import { isPlaying, playWork, position } from './player.js?v={{VERSION}}';
import { art, frame } from './poster.js?v={{VERSION}}';
import { proseOf } from './prose.js?v={{VERSION}}';
import { captionOf, imageOf, safeLink } from './query.js?v={{VERSION}}';
import { readBookNow } from './reader.js?v={{VERSION}}';
import { playFilm } from './watch.js?v={{VERSION}}';

let offline = false;

// card
// One item with its image, its progress or watched mark, and its caption.
export function card(item, shape, titles) {
    const [title, line] = captionOf(item);
    return h('a', { className: 'item', href: (item.Type === 'AudioBook' ? '#/book/' : '#/item/') + item.Id, 'aria-label': titles ? null : title },
        art(item, shape),
        titles && h('b', {}, title),
        titles && line && h('span', { className: 'quiet' }, line));
}

// letterOf
// Reads a named entity, such as &eacute;, in a page that never shows and runs nothing.
export const letterOf = entity => new DOMParser().parseFromString(entity, 'text/html').body?.textContent ?? entity;

// descriptionOf
// Draws a description with the headings, lists, and links it was written with. Only a web address becomes a link.
export function descriptionOf(source) {
    const draw = runs => runs.map(run => {
        if (run.br) return h('br', {});
        let part = run.text;
        for (const [look, tag] of [['code', 'code'], ['em', 'em'], ['strong', 'strong']]) if (run[look]) part = h(tag, {}, part);
        return safeLink(run.href || '') ? h('a', { href: run.href, target: '_blank', rel: 'noopener noreferrer' }, part) : part;
    });
    return h('div', { className: 'overview' }, proseOf(source, letterOf).map(({ type, runs, items }) => {
        if (items) return h(type, {}, items.map(item => h('li', {}, draw(item))));
        return h({ h: 'h3', quote: 'blockquote' }[type] || type, {}, draw(runs || []));
    }));
}

// blank
// What takes the place of items when there are none: a symbol, what is so, what helps, and a button, in the middle of the room that is left.
//
// Inputs
// symbol [string]: The symbol's name.
// text [string]: What is so.
// hint [string]: What helps, or nothing.
// button [object]: The button's label and select, or nothing.
//
// Output
// [HTMLElement]: The element.
export function blank(symbol, text, hint, button) {
    return h('div', { className: 'blank ' + symbol, role: 'status' }, h('div', { className: 'emblem' }, icon(symbol)), h('p', {}, h('b', {}, text)), hint && h('p', { className: 'quiet' }, hint),
        button && h('button', { type: 'button', className: 'button', onclick: button.select }, button.label));
}

// failed
// The same for a view or a block that could not be read, with a way to try again.
export function failed(error, retry) {
    if (error instanceof HttpError && error.status === 404) return blank('nothing', t('ItemGone'), '', { label: t('Back'), select: goBack });
    const away = !(error instanceof HttpError);
    return blank(away ? 'offline' : 'problem', t(away ? 'NoServer' : 'LoadFailed'), away && saved.size ? t('DownloadsStillPlay') : '', { label: t('Retry'), select: retry });
}

// loading
// Holds the place of a view that is still being read.
export const loading = () => h('div', { className: 'blank', role: 'status', 'aria-label': t('Loading') }, h('div', { className: 'spinner' }));

// waiting
// Empty cards that hold the place of items still being read.
export function waiting(count, titles) {
    return Array.from({ length: count }, () => h('div', { className: 'item waiting' }, h('div', { className: 'art' }), titles && h('b', {}, '\u00a0')));
}

// notice
// The line that says the server is out of reach.
export function notice() {
    return h('p', { className: 'notice', hidden: !offline }, t('Offline'));
}

// setOffline
// Shows or hides the line that says the server is out of reach.
export const isOffline = () => offline;
export function setOffline(value) {
    offline = value;
    document.querySelectorAll('.notice').forEach(element => { element.hidden = !value; });
}

// What each element was last filled with.
const settled = new WeakMap();

// settle
// Fills an element, and leaves it alone when nothing on it changed, so a button is never replaced under a finger.
export function settle(host, children) {
    // A cover that has loaded carries its shape, so this compares what was drawn and not what is there. Some children can be in the element already, and
    // putting them anywhere else to compare them would take them out of it.
    const html = [children].flat(Infinity).map(child => child?.outerHTML ?? child?.textContent ?? child).join('\n');
    if (html === settled.get(host)) return;
    settled.set(host, html);
    host.replaceChildren(...h('div', {}, children).childNodes);
}

// placeName
// Writes an episode's place in its show, such as S1:E3.
export function placeName(item) {
    return item.Type === 'Episode' && item.ParentIndexNumber != null && item.IndexNumber != null ? 'S' + item.ParentIndexNumber + ':E' + item.IndexNumber : null;
}

// targetOf
// Decides what Play plays on an item's page: the item, its songs, or the episode that comes next.
//
// Inputs
// item [object]: The item.
// found [Array<object>]: What is inside it, with the next episode of a show as next, or null when the page is drawn from a download.
//
// Output
// [object]: A film with the queue after it, a book to read, or a work with its songs. Null when nothing here can be played.
export function targetOf(item, found) {
    if (isFilm(item)) return { film: item, queue: [] };
    if (isRead(item)) return { book: item };
    if (!found) return { work: saved.get(item.Id).work };
    const image = imageOf(item, 'square');
    if (isSong(item)) return { work: musicWork(item, [item], image), songs: [item] };
    const songs = found.filter(isSong);
    if (songs.length && songs.length === found.filter(i => isSong(i) || isFilm(i)).length) return { work: musicWork(item, songs, image), songs };
    if (item.Type === 'Series') return found.next ? { film: found.next, queue: [], named: true } : null;
    const films = found.filter(isFilm);
    if (!films.length || item.Type === 'BoxSet') return null;
    if (item.Type === 'Playlist') return { film: films[0], queue: films.slice(1) };
    return item.Type === 'Season' ? { film: films.find(i => !i.UserData?.Played) || films[0], queue: [], named: true } : null;
}

// readInside
// Reads a show's seasons, a season's episodes, an album's songs, or a collection's items.
async function readInside(item) {
    if (item.Type === 'Series') return server.seasons(item.Id);
    if (item.Type === 'Season') return server.episodes({ seriesId: item.SeriesId, seasonId: item.Id });
    if (item.Type === 'Playlist') return server.playlist(item.Id);
    return (await server.items({ parentId: item.Id, sortBy: item.Type === 'MusicAlbum' ? ['ParentIndexNumber', 'IndexNumber', 'SortName'] : ['PremiereDate', 'SortName'] })).Items;
}

// placeIn
// Says where the listener is in a book, in seconds. A finished one starts over.
export function placeIn(work) {
    if (isPlaying(work.id)) return position();
    const place = placeOf(work.id, work.place);
    return place && !place.Finished ? place.Position / TICKS : 0;
}

// readItem
// Reads an item with what is inside it, and the next episode of a show.
export async function readItem(id) {
    const item = await server.item(id);
    const found = item.IsFolder ? await readInside(item) : [];
    const next = item.Type === 'Series' ? (await server.nextUp({ enableResumable: true, limit: 1, seriesId: id }))[0] : null;
    return { item, found: next ? Object.assign(found, { next }) : found };
}

// readBook
// Reads an audiobook for the player, with its item and the listener's place.
export async function readBook(id) {
    const detail = await server.own('Necto/Books/' + id);
    return { ...bookWork(detail, number => t('Chapter', number)), item: bookItem(detail.Book), place: detail.Book.Place };
}

// prepareToPlay
// Reads what an item needs to play, and answers with a function that plays it at once. A phone only lets a tap start
// the sound, so a banner reads this before it is tapped.
export async function prepareToPlay({ Id, Type }) {
    // Away from the server, what is downloaded still plays.
    const kept = error => {
        const record = saved.get(Id);
        if (error instanceof HttpError || !record?.complete) throw error;
        return record;
    };
    if (Type === 'Book') return () => readBookNow(Id);
    if (Type === 'AudioBook') {
        const work = await readBook(Id).catch(error => ({ ...kept(error).work, item: kept(error).item }));
        await openFiles(work.id);
        return () => {
            playWork(work, isPlaying(work.id) ? undefined : placeIn(work));
            go('#/player');
        };
    }
    const { item, found } = await readItem(Id).catch(error => ({ item: kept(error).item, found: null }));
    if (saved.get(Id)?.complete) await openFiles(Id);
    const target = targetOf(item, found);
    if (!target) return () => go('#/item/' + Id);
    if (target.film) {
        return () => {
            const film = withMark(target.film);
            playFilm(film, startOf(film), [...target.queue]);
        };
    }
    return () => {
        playWork(target.work, isPlaying(target.work.id) ? undefined : 0);
        go('#/player');
    };
}

// personCard
// Someone in a film's cast, or behind it.
export function personCard({ Id, Name, Role, Type, PrimaryImageTag }) {
    const line = Role || (Type === 'Actor' ? '' : Type) || '';
    return h('a', { className: 'item person', href: '#/person/' + Id },
        portrait({ Id, Name, PrimaryImageTag }), h('b', {}, Name), line && h('span', { className: 'quiet' }, line));
}

// portrait
// A person's picture, or their colors when there is none.
export function portrait({ Id, Name, PrimaryImageTag }) {
    const image = PrimaryImageTag && ROOT + 'Items/' + Id + '/Images/Primary?maxWidth=400&quality=90&tag=' + encodeURIComponent(PrimaryImageTag);
    return frame(h('div', { className: 'art square' }), { Id, Name }, image, { words: Name.split(/\s+/).map(word => [...word][0]).slice(0, 2).join(''), keep: false });
}
