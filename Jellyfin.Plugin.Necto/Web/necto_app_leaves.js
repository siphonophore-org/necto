// necto_app_leaves.js
// How a book's pages are laid out and moved: which stand side by side, how large they are, and what a touch means. It touches no page, so the tests can run it alone.

// A page wider than this for its height is a spread of its own.
const WIDE = 1.1;
// A page taller than this for its width is a strip, which only reads well when it scrolls.
const STRIP = 2.4;
// Two pages side by side need this much height to be read.
const LEAST_TALL = 560;
const SHORT = 480;
// The part of the screen on each side that turns the page.
const EDGE = 0.28;

export const clamp = (value, least, most) => Math.min(Math.max(value, least), most);

// layoutFor
// Picks how pages are shown on a screen, when the reader has not said.
//
// Inputs
// room [object]: The width and height there is, in pixels.
// shape [number]: The page's width for its height.
// chosen [object]: layout as Auto, Pages, or Scroll, and pair as Auto or Off.
//
// Output
// [object]: scroll and two, each a boolean.
export function layoutFor(room, shape, { layout = 'Auto', pair = 'Auto' } = {}) {
    // A phone on its side is too short for a whole page.
    const low = room.width > room.height && room.height < SHORT && shape < 1;
    const scroll = layout === 'Scroll' || (layout === 'Auto' && (low || shape < 1 / STRIP));
    const two = !scroll && pair !== 'Off' && shape < WIDE && room.height >= LEAST_TALL && room.width >= room.height * shape * 1.7;
    return { scroll, two };
}

// spreadAt
// Lists the pages that show together with one.
//
// Inputs
// page [number]: The page, counted from 0.
// book [object]: count, two for pairs, pairsFrom for the page the first pair starts with, and alone, which tells whether a page stands by itself.
//
// Output
// [Array<number>]: One page or two, in reading order.
export function spreadAt(page, { count, two, pairsFrom = 1, alone = () => false }) {
    if (!two || page < pairsFrom) return [page];
    const first = page - (page - pairsFrom) % 2;
    const pair = [first, first + 1];
    // Every pair keeps its place whether or not one before it was split, so the pages never shift under the reader.
    return pair[1] >= count || pair.some(alone) ? [page] : pair;
}

// nextTo
// Finds the page to open when the reader turns, or null at either end of the book.
export function nextTo(page, step, book) {
    const now = spreadAt(page, book);
    const next = step > 0 ? now.at(-1) + 1 : now[0] - 1;
    return next < 0 || next >= book.count ? null : spreadAt(next, book)[0];
}

// fitIn
// Sizes pages side by side, all as tall as each other, to fill a room without being cut.
//
// Inputs
// sizes [Array<object>]: The width and height of each page.
// room [object]: The width and height there is.
//
// Output
// [Array<object>]: The width and height each is shown at.
export function fitIn(sizes, room) {
    const shapes = sizes.map(({ width, height }) => width / height);
    const height = Math.min(room.height, room.width / shapes.reduce((sum, shape) => sum + shape, 0));
    return shapes.map(shape => ({ width: height * shape, height }));
}

// fillAt
// Enlarges a page until it fills a room, and shows the corner it is read from.
//
// Inputs
// size [object]: The width and height the whole page is shown at.
// room [object]: The width and height there is.
// rightToLeft [boolean]: Whether it is read from right to left.
//
// Output
// [object]: The zoom, as zoomAt gives it.
export function fillAt(size, room, rightToLeft) {
    const scale = Math.max(room.width / size.width, room.height / size.height, 1);
    return keepIn({ scale, x: rightToLeft ? -Infinity : Infinity, y: Infinity }, size, room);
}

export const isWide = ({ width, height }) => width / height > WIDE;

// zoomAt
// Enlarges a page around a point, which stays under the fingers.
//
// Inputs
// zoom [object]: scale, x, and y, with the page's middle moved by x and y from the screen's.
// scale [number]: The new scale.
// point [object]: The x and y of the point, from the screen's middle.
//
// Output
// [object]: The new zoom.
export function zoomAt(zoom, scale, point) {
    const by = scale / zoom.scale;
    return { scale, x: point.x - (point.x - zoom.x) * by, y: point.y - (point.y - zoom.y) * by };
}

// keepIn
// Keeps an enlarged page over the screen, so it is never dragged out of sight.
export function keepIn(zoom, size, room) {
    const most = (length, space) => Math.max((length * zoom.scale - space) / 2, 0);
    const [x, y] = [most(size.width, room.width), most(size.height, room.height)];
    return { scale: zoom.scale, x: clamp(zoom.x, -x, x), y: clamp(zoom.y, -y, y) };
}

// zoneOf
// Says what a tap does by where it lands: -1 turns back, 1 turns on, and 0 is the middle.
export function zoneOf(x, width, rightToLeft) {
    const side = x < width * EDGE ? -1 : x > width * (1 - EDGE) ? 1 : 0;
    return side && rightToLeft ? -side : side;
}

// turnOf
// Says whether a swipe turns the page: -1 back, 1 on, and 0 when it was too small and the page falls back.
//
// Inputs
// moved [number]: How far the page was dragged, in pixels.
// speed [number]: How fast it moved at the end, in pixels a millisecond.
// width [number]: The width of the screen.
// rightToLeft [boolean]: Whether the book reads from right to left.
export function turnOf(moved, speed, width, rightToLeft) {
    const far = Math.abs(moved) > width * 0.22;
    const quick = Math.abs(speed) > 0.35 && Math.abs(moved) > 12 && Math.sign(speed) === Math.sign(moved);
    // A page dragged far and flicked back stays.
    if (!(quick || (far && Math.sign(speed || moved) === Math.sign(moved)))) return 0;
    const on = moved < 0 ? 1 : -1;
    return rightToLeft ? -on : on;
}

// ---- Places

// The ticks of a whole book of flowing text, which other clients keep as a share.
const WHOLE = 10000000;

// bookMark
// Writes a place in a book as Jellyfin keeps it: a page in one with pages, and a share of one without.
//
// Inputs
// book [object]: The book, as the engine opened it.
// now [object]: page, or share.
// done [boolean]: Whether the book was finished.
// when [string]: When it was read.
//
// Output
// [object]: The mark, as Jellyfin takes it.
export function bookMark(book, now, done, when) {
    const ticks = book.kind === 'pages' ? book.ticksOf(now.page) : Math.round(now.share * WHOLE);
    return { PlaybackPositionTicks: done ? 0 : ticks, Played: done, LastPlayedDate: when };
}

// bookPlace
// Finds where to open a book. This device knows the exact line, which holds only while the book was not read anywhere else since.
//
// Inputs
// book [object]: The book, as the engine opened it.
// data [object]: The viewer's marks on it, as Jellyfin keeps them.
// own [object]: ticks with page or spot, as this device kept them, or nothing.
//
// Output
// [object]: page, or share and spot.
export function bookPlace(book, data, own) {
    const ticks = data?.Played ? 0 : data?.PlaybackPositionTicks || 0;
    // No ticks is a book that was not started, though a comic's first picture can stand elsewhere in the order other clients count.
    if (book.kind === 'pages') return { page: clamp(!data?.Played && own?.ticks === ticks && own.page !== undefined ? own.page : ticks && book.pageAt(ticks), 0, book.count - 1) };
    return { share: clamp(ticks / WHOLE, 0, 1), spot: ticks > 0 && own?.ticks === ticks ? own.spot : undefined };
}

// chapterFor
// Finds the entry of a table of contents that holds a page: the last one that starts on it or before it.
export function chapterFor(entries, page) {
    return entries.filter(entry => entry.page !== null && entry.page <= page).reduce((best, entry) => (!best || entry.page >= best.page ? entry : best), null);
}

// shareAt
// Writes a place inside one of a book's files as a share of the whole book. It is the middle of what shows, so any client opens the same page from it.
//
// Inputs
// sizes [Array<number>]: How long each file is.
// index [number]: The file.
// start [number]: Where the screen starts in it, from 0 to 1.
// shown [number]: How much of it the screen shows.
//
// Output
// [number]: From 0 to 1, where 0 is the first page.
export function shareAt(sizes, index, start, shown = 0) {
    const whole = sizes.reduce((sum, size) => sum + size, 0);
    const before = sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
    if (!whole || (!before && !start)) return 0;
    return clamp((before + (start + shown / 2) * sizes[index]) / whole, 0, 1);
}

// spotAt
// Finds the file a share of a book is in, and how far inside it.
//
// Output
// [Array<number>]: The file's place in the list, and a share of it.
export function spotAt(sizes, share) {
    let left = clamp(share, 0, 1) * sizes.reduce((sum, size) => sum + size, 0);
    const last = sizes.findLastIndex(size => size > 0);
    for (let index = 0; index < last; index++) {
        if (left < sizes[index]) return [index, left / sizes[index]];
        left -= sizes[index];
    }
    return last < 0 ? [0, 0] : [last, clamp(left / sizes[last], 0, 1)];
}
