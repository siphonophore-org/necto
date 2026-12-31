// necto_app_downloads.test.mjs
// Checks that a download knows where the viewer is, so it opens at the same place while the server is out of reach.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_downloads.js', import.meta.url), 'utf8');
const kept = new Map();
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) };
const server = globalThis.fakeServer = {};
// The page's own modules need a page, so what is used of them here stands in for them.
const { dropMark, keepMark, saved, sendMark, syncMarks, withMark } = await import('data:text/javascript;base64,' + Buffer.from(
    'class HttpError extends Error {}\nconst server = globalThis.fakeServer, session = { userId: "me" };\nconst readJson = key => JSON.parse(localStorage.getItem(key));\n' + text.replace(/^import .*$/gm, '')).toString('base64'));

const mark = (ticks, day) => ({ PlaybackPositionTicks: ticks, Played: false, LastPlayedDate: `2026-01-0${day}T00:00:00.000Z` });
const placeOf = id => withMark(saved.get(id).item).UserData.PlaybackPositionTicks;

beforeEach(() => {
    kept.clear();
    saved.clear();
    saved.set('book', { id: 'book', kind: 'read', item: { Id: 'book', RunTimeTicks: 1000, UserData: mark(0, 1) } });
    Object.assign(server, { saveUserData: async () => undefined, userData: async () => mark(0, 1), items: async () => ({ Items: [] }) });
});

test('a download keeps a place the server has taken', async () => {
    await sendMark('book', mark(400, 2));
    assert.equal(kept.get('necto_apps_marks_me'), '{}');
    assert.equal(placeOf('book'), 400);
    assert.equal(saved.get('book').item.UserData.PlayedPercentage, 40);
});

test('a place the server did not take waits, and goes before the download', async () => {
    server.saveUserData = async () => { throw new TypeError('out of reach'); };
    await sendMark('book', mark(400, 2));
    assert.equal(saved.get('book').item.UserData.PlaybackPositionTicks, 0);
    assert.equal(placeOf('book'), 400);
});

test('a download learns a place from another device', async () => {
    server.items = async ({ ids }) => ({ Items: ids.map(Id => ({ Id, UserData: mark(700, 3) })) });
    await syncMarks();
    assert.equal(placeOf('book'), 700);
});

test('a newer place on the server wins over one that waited', async () => {
    keepMark('book', mark(400, 2));
    server.userData = async () => mark(700, 3);
    server.items = async () => ({ Items: [{ Id: 'book', UserData: mark(700, 3) }] });
    await syncMarks();
    assert.equal(placeOf('book'), 700);
});

test('a place that waited does not hide a newer one the server just sent', () => {
    keepMark('book', mark(400, 2));
    assert.equal(withMark({ Id: 'book', UserData: mark(700, 3) }).UserData.PlaybackPositionTicks, 700);
    assert.equal(withMark({ Id: 'book', UserData: mark(100, 1) }).UserData.PlaybackPositionTicks, 400);
});

test('a slow answer does not undo a place saved meanwhile', async () => {
    server.items = async () => {
        await sendMark('book', mark(900, 4));
        return { Items: [{ Id: 'book', UserData: mark(400, 2) }] };
    };
    await syncMarks();
    assert.equal(placeOf('book'), 900);
});

test('an item that is not downloaded keeps nothing', () => {
    keepMark('film', mark(400, 2));
    dropMark('film');
    assert.equal(saved.has('film'), false);
});
