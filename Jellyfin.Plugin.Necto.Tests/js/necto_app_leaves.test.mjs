// necto_app_leaves.test.mjs
// Checks how a book's pages are laid out and moved, and how a place in a book is kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookMark, bookPlace, chapterFor, fillAt, fitIn, isWide, keepIn, layoutFor, nextTo, shareAt, spotAt, spreadAt, turnOf, zoneOf, zoomAt } from '../../Jellyfin.Plugin.Necto/Web/necto_app_leaves.js';

const PHONE = { width: 390, height: 844 };
const TABLET = { width: 1180, height: 820 };
const SHAPE = 0.7;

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
