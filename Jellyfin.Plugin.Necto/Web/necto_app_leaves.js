// necto_app_leaves.js
// How a book's pages are laid out and moved: which stand side by side, how large they are, and what a touch means. It touches no page, so the tests can run it alone.

// A page wider than this for its height is a spread of its own.
const WIDE = 1.1;
// A page taller than this for its width is a strip, which only reads well when it scrolls.
const STRIP = 2.4;
// Two pages side by side need this much height to be read.
const LEAST_TALL = 560;
const SHORT = 480;
// The part of the screen on each side that turns the page with a tap, and the least and the most of it in pixels.
const EDGE = 0.13;
const LEAST_EDGE = 44;
const MOST_EDGE = 120;
const WIDE_EDGE = 0.3;
// How long a wheel or a trackpad rests before it can turn another page, in milliseconds.
export const WHEEL_REST = 160;
// How long a push that is slowing down can falter and still be the same one.
const WHEEL_FALTERS = 400;
// How far it rolls to turn one, in pixels.
const WHEEL_TURN = 24;

// How soon a second tap makes a double one, in milliseconds.
export const DOUBLE = 230;

export const clamp = (value, least, most) => Math.min(Math.max(value, least), most);
export const between = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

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

// nextStop
// Finds where the reader stops next. A wide page that is split has two stops, one for each half, in reading order.
//
// Inputs
// stop [object]: page, and part as 0 or 1.
// step [number]: 1 for on, -1 for back.
// book [object]: As spreadAt takes it, with split, which tells whether a page is shown in halves.
//
// Output
// [object]: page and part, or null at either end of the book.
export function nextStop({ page, part }, step, book) {
    if (book.split(page) && [0, 1].includes(part + step)) return { page, part: part + step };
    const next = nextTo(page, step, book);
    return next === null ? null : { page: next, part: step < 0 && book.split(next) ? 1 : 0 };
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
// Says what a tap does by where it lands: -1 turns back, 1 turns on, and 0 is everywhere else.
//
// Inputs
// x [number]: Where the tap landed, in pixels from the left.
// width [number]: The width of the screen.
// rightToLeft [boolean]: Whether the book reads from right to left.
// taps [string]: Margins, Sides for a wider part of the screen, or Off.
export function zoneOf(x, width, rightToLeft, taps = 'Margins') {
    if (taps === 'Off') return 0;
    const edge = taps === 'Sides' ? width * WIDE_EDGE : clamp(width * EDGE, LEAST_EDGE, MOST_EDGE);
    const side = x < edge ? -1 : x > width - edge ? 1 : 0;
    return side && rightToLeft ? -side : side;
}

// wheelTurns
// Turns one page for one push of a wheel or a trackpad, however long it goes on rolling.
//
// Output
// [function]: Takes how far the wheel went and when, and answers with 1 to turn on, -1 to turn back, or 0.
export function wheelTurns() {
    let last = -Infinity;
    let was = 0;
    let rolled = 0;
    let spent = false;
    let least = Infinity;
    return (delta, time) => {
        const size = Math.abs(delta);
        // A trackpad rolls on slower and slower by itself, so one that speeds up again was pushed again.
        const pushed = spent && size > 20 && size > least * 3;
        if (time - last > (size < was ? WHEEL_FALTERS : WHEEL_REST) || pushed) {
            rolled = 0;
            spent = false;
        }
        last = time;
        was = size;
        if (spent) {
            least = Math.min(least, Math.max(size, 1));
            return 0;
        }
        rolled += delta;
        if (Math.abs(rolled) < WHEEL_TURN) return 0;
        spent = true;
        least = Math.max(size, 1);
        return Math.sign(rolled);
    };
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

// releaseOf
// Answers a finished drag over flowing text the way turnOf does, in the terms of the paginator: how fast and how far a drag went that turns
// one page, or none. By itself it turns after a tenth of the screen, and several pages after a flick.
//
// Inputs
// speed [number]: How fast the drag moved at the end, in pixels a millisecond. Here a finger that goes left is above 0.
// dragged [number]: How far it went, in pixels, in the same way.
// width [number]: The width of a page.
//
// Output
// [Array<number>]: The speed and the distance to give it.
export function releaseOf(speed, dragged, width) {
    const way = Math.sign(dragged);
    if (turnOf(-dragged, -speed, width, false)) return [way / 2, way / 10];
    // A page past the middle needs a push to go back.
    return Math.abs(dragged) > width / 2 ? [-way * 0.249, 0] : [0, 0];
}

// ---- Movement

const FRAME = 1000 / 60;
// How firmly a page is pulled to its place, for each millisecond.
const PULL = 0.021;
// How long an enlarged page that was flicked rolls on, in milliseconds.
const ROLL = 325;

// springFrames
// Lists where a page is on its way to rest, sixty times a second. It starts as fast as the finger left it, and never swings past.
//
// Inputs
// from [number]: How far it is from rest, in pixels.
// speed [number]: How fast it moves, in pixels a millisecond.
//
// Output
// [Array<number>]: The distances from rest, from the first to 0.
export function springFrames(from, speed) {
    const start = from < 0 ? Math.min(speed, -PULL * from) : Math.max(speed, -PULL * from);
    const frames = [from];
    for (let time = FRAME; time < 900; time += FRAME) {
        const at = (from + (start + PULL * from) * time) * Math.exp(-PULL * time);
        if (Math.abs(at) < 0.5) break;
        frames.push(at);
    }
    return [...frames, 0];
}

// rollTo
// Says where a flicked page would come to rest, were it never stopped.
export const rollTo = (from, speed) => from + speed * ROLL;

// rollFrames
// Lists where a flicked page is on its way, sixty times a second. One stopped at its edge gets there sooner.
export function rollFrames(from, to, speed) {
    const way = to - from;
    if (Math.abs(way) < 1) return [to];
    const slow = Math.sign(speed) === Math.sign(way) ? clamp(way / speed, 50, ROLL) : 90;
    const frames = [];
    for (let time = 0; Math.abs(way) * Math.exp(-time / slow) > 0.5; time += FRAME) frames.push(to - way * Math.exp(-time / slow));
    return [...frames, to];
}

// frameAt
// Finds where something is among its frames at a time, in milliseconds.
export function frameAt(frames, time) {
    const at = clamp(time / FRAME, 0, frames.length - 1);
    const low = Math.floor(at);
    return frames[low] + ((frames[low + 1] ?? frames[low]) - frames[low]) * (at - low);
}

// stretchOf
// Says how far a page gives when it is pulled where there is no other, which is less the farther it goes.
export const stretchOf = (distance, width) => Math.sign(distance) * (1 - 1 / (Math.abs(distance) * 0.55 / width + 1)) * width;

// speedOf
// Reads how fast a finger went at the end, in pixels a millisecond. One that rested before it was lifted has no speed.
//
// Inputs
// moves [Array<object>]: The last places of the finger, each with x, y, and time.
// time [number]: When it was lifted.
//
// Output
// [object]: x and y.
export function speedOf(moves, time) {
    const last = moves.at(-1);
    const first = moves.find(point => last.time - point.time < 100);
    if (!last || first === last || time - last.time > 80) return { x: 0, y: 0 };
    const span = Math.max(last.time - first.time, 1);
    return { x: (last.x - first.x) / span, y: (last.y - first.y) / span };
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

// placeHere
// Picks the newest place known without the server: the one kept with the download, or the one this device noted itself.
export function placeHere(data, own) {
    if (own?.ticks === undefined || !(Date.parse(own.when) > Date.parse(data?.LastPlayedDate || 0))) return data;
    return { ...data, PlaybackPositionTicks: own.ticks, Played: !!own.played, LastPlayedDate: own.when };
}

// bookAfter
// Finds the book that follows one among the books beside it, by its number when it has one, and otherwise by name. A book of another series never follows.
//
// Inputs
// item [object]: The book that was read.
// all [Array<object>]: The books in the same folder, in the order of their names.
//
// Output
// [object]: The next book, or null.
export function bookAfter(item, all) {
    const own = all.filter(book => (book.SeriesName || '') === (item.SeriesName || ''));
    if (item.IndexNumber !== undefined && item.IndexNumber !== null) {
        const later = own.filter(book => book.IndexNumber > item.IndexNumber);
        return later.reduce((best, book) => (!best || book.IndexNumber < best.IndexNumber ? book : best), null);
    }
    // Books of no series only share a shelf.
    return item.SeriesName ? own[own.findIndex(book => book.Id === item.Id) + 1] || null : null;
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
