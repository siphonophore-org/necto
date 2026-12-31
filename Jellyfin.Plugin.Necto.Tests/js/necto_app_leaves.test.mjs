// necto_app_leaves.test.mjs
// Checks how a book's pages are laid out and moved, and how a place in a book is kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookAfter, bookMark, bookPlace, chapterFor, fillAt, fitIn, frameAt, isWide, keepIn, layoutFor, nextStop, nextTo, placeHere, releaseOf, rollFrames, rollTo, shareAt, speedOf, spotAt, spreadAt, springFrames, stretchOf, turnOf, wheelTurns, zoneOf, zoomAt } from '../../Jellyfin.Plugin.Necto/Web/necto_app_leaves.js';

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1180, height: 820 };
const SHAPE = 0.7;

test('a drag over flowing text turns one page or none', () => {
    assert.deepEqual(releaseOf(0, 40, 390), [0, 0], 'a slow nudge stays');
    assert.deepEqual(releaseOf(0, 120, 390), [0.5, 0.1], 'a slow drag turns');
    assert.deepEqual(releaseOf(3, 200, 390), [0.5, 0.1], 'a hard flick turns one');
    assert.deepEqual(releaseOf(-1, -60, 390), [-0.5, -0.1], 'and back');
    assert.deepEqual(releaseOf(-1, 250, 390), [-0.249, 0], 'one flicked back goes back');
});

test('a phone shows one page, a wide screen shows two, and a strip scrolls', () => {
    assert.deepEqual(layoutFor(PHONE, SHAPE), { scroll: false, two: false });
    assert.deepEqual(layoutFor(TABLET, SHAPE), { scroll: false, two: true });
    assert.equal(layoutFor({ width: 844, height: 390 }, SHAPE).scroll, true);
    assert.equal(layoutFor(PHONE, 0.2).scroll, true);
    assert.equal(layoutFor(PHONE, 0.2, { layout: 'Pages' }).scroll, false);
    assert.equal(layoutFor(TABLET, SHAPE, { pair: 'Off' }).two, false);
    assert.deepEqual(layoutFor(TABLET, SHAPE, { layout: 'Scroll' }), { scroll: true, two: false });
});

test('pages pair up after the cover, and a wide page stands alone', () => {
    const book = { count: 6, two: true, pairsFrom: 1, alone: page => page === 3 };
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(page => spreadAt(page, book)), [[0], [1, 2], [1, 2], [3], [4], [5]]);
    assert.ok(isWide({ width: 1200, height: 800 }));
    assert.ok(!isWide({ width: 600, height: 800 }));
});

test('turning on and back reaches every page and stops at both ends', () => {
    for (const two of [true, false]) {
        const book = { count: 7, two, pairsFrom: 1, alone: page => page === 4 };
        const seen = new Set();
        let page = 0;
        for (let turns = 0; page !== null && page !== undefined && turns < 20; turns++) {
            for (const shown of spreadAt(page, book)) seen.add(shown);
            const next = nextTo(page, 1, book);
            if (next === page) break;
            page = next;
        }
        assert.equal(seen.size, 7, 'two: ' + two);
    }
});

test('a page fits its screen, and an enlarged one never leaves it', () => {
    const [size] = [fitIn([{ width: 700, height: 1000 }], PHONE)].flat();
    assert.ok((size.width ?? size) <= PHONE.width + 0.01);
    const zoom = zoomAt({ scale: 1, x: 0, y: 0 }, 2, { x: 50, y: 20 });
    assert.deepEqual(zoom, { scale: 2, x: -50, y: -20 });
    assert.deepEqual(keepIn({ scale: 2, x: 9999, y: -9999 }, { width: 300, height: 400 }, { width: 300, height: 400 }), { scale: 2, x: 150, y: -200 });
    assert.equal(Math.abs(keepIn({ scale: 1, x: 80, y: 0 }, { width: 300, height: 400 }, { width: 300, height: 400 }).x), 0);
    assert.ok(fillAt({ width: 300, height: 400 }, PHONE, false).scale > 1);
});

test('a touch turns the way the book reads', () => {
    assert.deepEqual([10, 200, 380].map(x => zoneOf(x, 390, false)), [-1, 0, 1]);
    assert.deepEqual([10, 380].map(x => zoneOf(x, 390, true)), [1, -1]);
    assert.equal(turnOf(-200, 0, 390, false), 1);
    assert.equal(turnOf(200, 0, 390, false), -1);
    assert.equal(turnOf(-200, 0, 390, true), -1);
    assert.equal(turnOf(-30, -0.8, 390, false), 1);
    assert.equal(turnOf(-30, 0, 390, false), 0);
    assert.equal(turnOf(-200, 0.8, 390, false), 0);
});

test('a book with pages keeps its page as Jellyfin counts it', () => {
    const book = { kind: 'pages', count: 40, ticksOf: page => page * 10000, pageAt: ticks => Math.round(ticks / 10000) };
    assert.equal(bookMark(book, { page: 22 }, false, 'now').PlaybackPositionTicks, 220000);
    assert.deepEqual(bookMark(book, { page: 39 }, true, 'now'), { PlaybackPositionTicks: 0, Played: true, LastPlayedDate: 'now' });
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 220000 }).page, 22);
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 99990000 }).page, 39);
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 220000, Played: true }).page, 0);
});

test('a comic opens on its first page until it was started, wherever other clients count that page', () => {
    // The first page here is the third there.
    const book = { kind: 'pages', count: 5, pageAt: ticks => [2, 3, 0, 1, 4][ticks / 10000] };
    assert.equal(bookPlace(book, null, null).page, 0);
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 20000 }).page, 0);
    // Only this device can tell a page that counts as none there from a book that was not started.
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 0 }, { ticks: 0, page: 2 }).page, 2);
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 10000 }, { ticks: 0, page: 2 }).page, 3);
    assert.equal(bookPlace(book, { Played: true }, { ticks: 0, page: 4 }).page, 0);
});

test('a flowing book opens at its exact line only while no other client moved it', () => {
    const book = { kind: 'text' };
    const { PlaybackPositionTicks: ticks } = bookMark(book, { share: 0.42 }, false, 'now');
    assert.equal(ticks, 4200000);
    assert.deepEqual(bookPlace(book, { PlaybackPositionTicks: ticks }, { ticks, spot: 'line' }), { share: 0.42, spot: 'line' });
    assert.equal(bookPlace(book, { PlaybackPositionTicks: 5000000 }, { ticks, spot: 'line' }).spot, undefined);
    assert.deepEqual(bookPlace(book, null, null), { share: 0, spot: undefined });
});

test('a share of a book leads back to the same place in the same file', () => {
    const sizes = [100, 0, 300, 600];
    for (const [index, start] of [[0, 0.5], [2, 0.25], [3, 0.9]]) {
        const [file, within] = spotAt(sizes, shareAt(sizes, index, start));
        assert.equal(file, index);
        assert.ok(Math.abs(within - start) < 1e-9);
    }
    assert.equal(shareAt(sizes, 0, 0, 0.2), 0);
    assert.equal(shareAt([], 0, 0), 0);
    assert.deepEqual(spotAt(sizes, 1), [3, 1]);
    assert.deepEqual(spotAt([], 0.5), [0, 0]);
});

test('a page belongs to the last chapter that starts by it', () => {
    const entries = [{ name: 'One', page: 0 }, { name: 'Lost', page: null }, { name: 'Two', page: 9 }];
    assert.equal(chapterFor(entries, 8).name, 'One');
    assert.equal(chapterFor(entries, 9).name, 'Two');
    assert.equal(chapterFor([], 3), null);
});

test('a tap only turns the page at the margins, unless the reader asks for more', () => {
    assert.deepEqual([40, 70, 320, 350].map(x => zoneOf(x, 390, false)), [-1, 0, 0, 1]);
    assert.deepEqual([40, 100, 200, 300].map(x => zoneOf(x, 390, false, 'Sides')), [-1, -1, 0, 1]);
    assert.equal(zoneOf(5, 390, false, 'Off'), 0);
    // A wide screen has no wider margins than a hand needs.
    assert.equal(zoneOf(130, 2000, false), 0);
});

test('one push of a trackpad turns one page, however long it rolls on', () => {
    const turns = wheelTurns();
    let time = 0;
    const roll = (size, count) => Array.from({ length: count }, (_, i) => turns(size * 0.94 ** i, time += 16)).filter(Boolean);
    assert.deepEqual(roll(60, 90), [1]);
    // A second push counts while the first still rolls on.
    assert.deepEqual(roll(60, 90), [1]);
    time += 500;
    assert.deepEqual(roll(-60, 90), [-1]);
    time += 500;
    // Each notch of a wheel is one page.
    assert.equal(turns(120, time), 1);
    assert.equal(turns(120, time + 400), 1);
    // A push that falters while it slows down is still the one it was.
    time += 2000;
    assert.deepEqual([60, 50, 40].map((size, i) => turns(size, time += i ? 300 : 0)), [1, 0, 0]);
    time += 500;
    // A finger that only rests on it turns nothing.
    assert.equal(turns(3, time + 900), 0);
});

test('a page lands from where it was let go, and never swings past', () => {
    for (const [from, speed] of [[300, -0.2], [300, -3], [-40, 2], [390, 0]]) {
        const frames = springFrames(from, speed);
        assert.equal(frames[0], from);
        assert.equal(frames.at(-1), 0);
        assert.ok(frames.every(at => Math.sign(at) !== -Math.sign(from)), 'from ' + from);
        assert.ok(frames.length * 1000 / 60 < 600);
    }
    // A quick flick gets there sooner than a slow one.
    assert.ok(springFrames(300, -3).length < springFrames(300, 0).length);
    assert.equal(frameAt([10, 20], 1000 / 120), 15);
    assert.equal(frameAt([10, 20], 9999), 20);
});

test('an enlarged page rolls on when it is flicked, up to its edge', () => {
    assert.equal(rollTo(0, 1), 325);
    const frames = rollFrames(0, 100, 1);
    assert.ok(Math.abs(frames[1] - frames[0] - 1000 / 60) < 3);
    assert.equal(frames.at(-1), 100);
    assert.deepEqual(rollFrames(5, 5, 2), [5]);
    assert.ok(stretchOf(200, 390) < 100);
    assert.equal(stretchOf(-200, 390), -stretchOf(200, 390));
});

test('a finger that rested before it was lifted has no speed', () => {
    const moves = [{ x: 0, y: 0, time: 0 }, { x: -50, y: 0, time: 50 }];
    assert.equal(speedOf(moves, 55).x, -1);
    assert.equal(speedOf(moves, 200).x, 0);
    assert.equal(speedOf([moves[0]], 10).x, 0);
});

test('a split page stops at both of its halves, each way', () => {
    const book = { count: 4, two: false, pairsFrom: 1, alone: () => false, split: page => page === 1 };
    const walk = (stop, step) => {
        const seen = [];
        for (let at = stop; at; at = nextStop(at, step, book)) seen.push(at.page + '.' + at.part);
        return seen;
    };
    assert.deepEqual(walk({ page: 0, part: 0 }, 1), ['0.0', '1.0', '1.1', '2.0', '3.0']);
    assert.deepEqual(walk({ page: 3, part: 0 }, -1), ['3.0', '2.0', '1.1', '1.0', '0.0']);
});

test('without the server, the newest place this device knows is the one', () => {
    const data = { PlaybackPositionTicks: 10, Played: false, LastPlayedDate: '2026-01-01T00:00:00Z' };
    assert.equal(placeHere(data, { ticks: 50, when: '2026-01-02T00:00:00Z' }).PlaybackPositionTicks, 50);
    assert.equal(placeHere(data, { ticks: 50, when: '2025-01-02T00:00:00Z' }).PlaybackPositionTicks, 10);
    assert.equal(placeHere(data, { rightToLeft: true }), data);
    assert.equal(placeHere(undefined, { ticks: 50, when: '2026-01-02T00:00:00Z' }).PlaybackPositionTicks, 50);
});

test('the next book is the next number of the same series', () => {
    const book = (Id, SeriesName, IndexNumber) => ({ Id, SeriesName, IndexNumber });
    const all = [book('a10', 'A', 10), book('a2', 'A', 2), book('a3', 'A', 3), book('b3', 'B', 3)];
    assert.equal(bookAfter(all[1], all).Id, 'a3');
    assert.equal(bookAfter(all[2], all).Id, 'a10');
    assert.equal(bookAfter(all[0], all), null);
    const named = [book('one', 'C'), book('two', 'C')];
    assert.equal(bookAfter(named[0], named).Id, 'two');
    // Books of no series only share a shelf.
    assert.equal(bookAfter(book('x'), [book('x'), book('y')]), null);
});
