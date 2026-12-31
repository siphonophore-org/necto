// necto_app_places.test.mjs
// Checks that a place in an audiobook waits for the server, and that the later of two places counts.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_' + name + '.js', import.meta.url), 'utf8');
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
const server = globalThis.placeServer = {};
class HttpError extends Error { constructor(status) { super(); this.status = status; } }
globalThis.PlaceError = HttpError;
// The page's own modules need a page, so what is used of them here stands in for them.
const { clearPlaces, hasPlaces, keepPlace, placeOf, syncPlaces } = await import('data:text/javascript;base64,' + Buffer.from(
    'const HttpError = globalThis.PlaceError, server = globalThis.placeServer, session = { userId: "me" };\nconst readJson = key => JSON.parse(localStorage.getItem(key));\n'
    + /export function laterPlace[\s\S]*?\n}/.exec(read('media'))[0].replace('export ', '') + '\n' + read('places').replace(/^import .*$/gm, '')).toString('base64'));

const place = (position, day) => ({ Position: position, At: `2026-01-0${day}T00:00:00.000Z` });

beforeEach(() => kept.clear());

test('the later place counts, from this device or from another', () => {
    keepPlace('book', place(5, 2), true);
    assert.equal(placeOf('book', place(3, 1)).Position, 5);
    assert.equal(placeOf('book', place(9, 3)).Position, 9);
});

test('a place waits until the server takes it', async () => {
    keepPlace('book', place(5, 2), true);
    server.own = async () => { throw new TypeError('out of reach'); };
    await syncPlaces();
    assert.equal(hasPlaces(), true);
    let sent;
    server.own = async (address, options) => { sent = { address, ...options }; return options.data; };
    await syncPlaces();
    assert.equal(sent.address, 'Necto/Books/book/Place');
    assert.deepEqual(sent.params, { late: true });
    assert.equal(sent.data.Position, 5);
    assert.equal(hasPlaces(), false);
});

test('a book that is gone from the server stops waiting', async () => {
    keepPlace('book', place(5, 2), true);
    server.own = async () => { throw new HttpError(404); };
    await syncPlaces();
    assert.equal(hasPlaces(), false);
    clearPlaces();
    assert.equal(kept.size, 0);
});
