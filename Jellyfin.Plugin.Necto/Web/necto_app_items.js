// necto_app_items.js
// How an item is drawn anywhere in an app, what stands in for one, and reading and playing it.

import { HttpError, ROOT, appear, ask, go, goBack, h, icon, layout, progressBar, server, t } from './core.js?v={{VERSION}}';
import { coverOf, openFiles, saved, withMark } from './downloads.js?v={{VERSION}}';
import { TICKS, bookItem, bookWork, isFilm, isSong, musicWork, startOf } from './media.js?v={{VERSION}}';
import { isPlaying, placeOf, playFilm, playWork, position } from './player.js?v={{VERSION}}';
import { fade, fillFrame } from './fade.js?v={{VERSION}}';
import { captionOf, imageOf, progressOf } from './query.js?v={{VERSION}}';

let offline = false;

// The pictures that were on screen before, which show at once the next time.
const seen = new Set();

// A picture that took a moment fades in over what held its place.
document.addEventListener('load', ({ target }) => {
    if (target.tagName !== 'IMG' || seen.has(target.src) || target.closest('.player, #mini')) return;
    seen.add(target.src);
    appear(target);
}, true);

// card
// One item with its image, its progress or watched mark, and its caption.
export function card(item, shape, titles) {
    const [title, line] = captionOf(item);
    return h('a', { className: 'item', href: (item.Type === 'AudioBook' ? '#/book/' : '#/item/') + item.Id, 'aria-label': titles ? null : title },
        art(item, shape),
        titles && h('b', {}, title),
        titles && line && h('span', { className: 'quiet' }, line));
}

// showWhole
// Fits a book's cover inside its card when the two differ in shape, so a cover is never cut.
export function showWhole({ target }) {
    const own = target.naturalWidth / target.naturalHeight;
    // The book's own page takes the cover's shape, and a card keeps the shape of its row.
    target.parentElement?.style.setProperty('--own', own);
    const card = target.clientWidth / target.clientHeight;
    const whole = Math.abs(own / card - 1) > 0.12;
    target.classList.toggle('whole', whole);
    if (!whole) fillFrame(target);
}

// art
// An item's image in a shape, with its watched mark and its progress over it, and its colors where the image is missing or leaves room.
export function art(item, shape) {
    const image = coverOf(item.Id) || (imageOf(item, shape) && ROOT + imageOf(item, shape));
    const heard = progressOf(item);
    const left = item.UserData?.UnplayedItemCount;
    const element = h('div', { className: 'art ' + shape }, item.Name,
        image && h('img', { src: image, alt: '', loading: 'lazy', onload: item.Type === 'AudioBook' && showWhole, onerror: event => event.target.remove() }),
        item.UserData?.Played ? h('div', { className: 'mark done', title: t('Watched') }, icon('done')) : left > 0 && h('div', { className: 'mark' }, left > 99 ? '99+' : String(left)),
        heard > 0 && progressBar(heard));
    return fade(element, item, !image);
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
    const next = h('div', {}, children);
    // A cover that has loaded carries its shape, so this compares what was drawn and not what is there.
    const html = next.innerHTML;
    if (html === settled.get(host)) return;
    settled.set(host, html);
    host.replaceChildren(...next.childNodes);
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
// [object]: A film with the queue after it, or a work with its songs. Null when nothing here can be played.
export function targetOf(item, found) {
    if (isFilm(item)) return { film: item, queue: [] };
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

// stackWhenTight
// Puts Play on a row of its own when the buttons do not fit on one, so none is left alone on the next.
export function stackWhenTight(actions) {
    if (document.documentElement.dataset.buttonRows !== 'Auto') return actions;
    const fit = () => {
        actions.classList.remove('stacked');
        const { firstElementChild: first, lastElementChild: last } = actions;
        actions.classList.toggle('stacked', !!first && last.offsetTop > first.offsetTop + first.offsetHeight / 2);
    };
    new ResizeObserver(fit).observe(actions);
    new MutationObserver(fit).observe(actions, { childList: true });
    return actions;
}

// appButton
// A button on an item's page, in the look the app gives it. Its name is always there for a screen reader.
//
// Inputs
// kind [string]: Which button it is, by the name the app keeps.
// symbol [string]: Its icon.
// label [string]: Its name.
// onclick [function]: What it does.
// look [string]: What it shows, over the app's own choice.
// text [string]: A shorter text to show in place of its name.
//
// Output
// [HTMLElement]: The button.
export function appButton(kind, symbol, label, onclick, look, text = label) {
    const own = layout.Buttons?.find(entry => entry.Button === kind) || { Narrow: 'Both', Wide: 'Both', Style: 'Secondary' };
    const act = own.Style === 'Destructive' && symbol !== 'trash' ? asking(label, onclick) : onclick;
    return h('button', { type: 'button', className: 'button ' + own.Style.toLowerCase() + ' narrow-' + (look || own.Narrow).toLowerCase() + ' wide-' + (look || own.Wide).toLowerCase(), title: label, 'aria-label': label, onclick: act }, icon(symbol), h('span', {}, text));
}

// asking
// Has a button ask first. Deleting a download always asks by itself.
export function asking(label, act) {
    return act && (async event => { if (await ask(t('AskFirst', label), '', label)) act(event); });
}

// askDelete
// Asks before a download is deleted.
export async function askDelete(record, remove) {
    if (await ask(t('AskFirst', t('DeleteDownload')), record.item.Name, t('Delete'))) remove(record.id);
}


// filled
// Fills a button from its start as far as an item was played.
export function filled(button, share) {
    button.classList.add('filled');
    button.style.setProperty('--share', Math.round(Math.min(Math.max(share, 0), 1) * 100) + '%');
    return button;
}

// readInside
// Reads a show's seasons, a season's episodes, an album's songs, or a collection's items.
export async function readInside(item) {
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
    return fade(h('div', { className: 'art square' }, Name.split(/\s+/).map(word => [...word][0]).slice(0, 2).join(''), image && h('img', { src: image, alt: '', loading: 'lazy', onerror: event => event.target.remove() })), { Id, Name }, false);
}
