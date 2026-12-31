// necto_app_worker.test.mjs
// Runs the service worker against a stand-in server and checks that one open is enough to start offline.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const web = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url), 'utf8');
const SCOPE = 'http://server/app/movies/';

// start
// Starts the worker with a server that answers until it is turned off.
function start() {
    const kept = new Map();
    const server = { up: true, version: 'one' };
    const cache = {
        match: async key => kept.get(key.url || key)?.clone(),
        put: async (key, response) => { kept.set(key.url || key, response); },
        add: async key => { kept.set(key, await fetch(key)); },
        delete: async key => kept.delete(key.url),
        keys: async () => [...kept.keys()].map(url => ({ url }))
    };
    const fetch = async request => {
        if (!server.up) throw new TypeError('offline');
        const url = request.url || request;
        return new Response(url === SCOPE ? web('necto_app_page.html').replaceAll('{{VERSION}}', server.version).replaceAll('{{ICON}}', 'i') : 'file ' + url);
    };
    const handlers = {};
    const self = { registration: { scope: SCOPE }, location: new URL(SCOPE), clients: { claim: async () => undefined }, skipWaiting: () => undefined, addEventListener: (name, handler) => { handlers[name] = handler; } };
    vm.runInNewContext(web('necto_app_worker.js'), { self, caches: { open: async () => cache }, fetch, URL, Promise });
    const send = async (name, request) => {
        const waits = [];
        let answer;
        handlers[name]({ request, waitUntil: promise => waits.push(promise), respondWith: promise => { answer = promise; } });
        const response = await answer;
        await Promise.all(waits);
        return response;
    };
    return { server, kept, send, open: () => send('fetch', { method: 'GET', mode: 'navigate', url: SCOPE + '#/item/1' }), file: path => send('fetch', { method: 'GET', mode: 'cors', url: SCOPE + path }) };
}

test('an app opened once starts offline with every file it needs', async () => {
    const worker = start();
    await worker.send('install');
    worker.server.up = false;
    assert.match(await (await worker.open()).text(), /page\.js\?v=one/);
    for (const file of ['page.js', 'page.css', 'core.js', 'player.js', 'downloads.js', 'media.js', 'query.js', 'icons.js', 'server.js']) assert.equal(await (await worker.file(file + '?v=one')).text(), 'file ' + SCOPE + file + '?v=one');
    for (const script of ['page', 'core', 'player', 'downloads', 'media']) {
        for (const [, name] of web('necto_app_' + script + '.js').matchAll(/from '\.\/([\w.]+)\?v=/g)) assert.ok(worker.kept.has(SCOPE + name + '?v=one'), name);
    }
});

test('a new version is kept for the next open, and the old one is dropped once nothing reads it', async () => {
    const worker = start();
    await worker.send('install');
    worker.server.version = 'two';
    assert.match(await (await worker.open()).text(), /v=one/);
    // The page that is open still gets its own files, and never a newer script beside its older strings.
    for (const file of ['page.js', 'core.js', 'fade.js']) assert.ok(worker.kept.has(SCOPE + file + '?v=one'), file);
    assert.match(await (await worker.open()).text(), /v=two/);
    worker.server.up = false;
    assert.match(await (await worker.open()).text(), /v=two/);
    assert.ok(![...worker.kept.keys()].some(url => url.endsWith('v=one')));
});

test('the layout and Jellyfin are never kept', async () => {
    const worker = start();
    await worker.send('install');
    assert.equal(await worker.file('layout'), undefined);
    assert.equal(await worker.send('fetch', { method: 'GET', mode: 'cors', url: 'http://server/Items?x=1' }), undefined);
});

test('what only a book needs is kept once one was read, and follows an update', async () => {
    const worker = start();
    await worker.send('install');
    assert.ok(![...worker.kept.keys()].some(url => url.includes('engine.js')));
    for (const file of ['engine.js', 'pdf.js', 'pdfworker.js', 'pdfdata.zip', 'unpack.js']) await worker.file(file + '?v=one');
    worker.server.version = 'two';
    await worker.open();
    worker.server.up = false;
    for (const file of ['engine.js', 'pdf.js', 'pdfworker.js', 'pdfdata.zip', 'unpack.js']) assert.equal(await (await worker.file(file + '?v=two')).text(), 'file ' + SCOPE + file + '?v=two');
});
