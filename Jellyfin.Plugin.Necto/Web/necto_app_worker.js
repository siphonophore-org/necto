'use strict';
// necto_app_worker.js
// Opens an app from its kept copy at once, so it starts away from home, and fetches a newer copy behind it.
const CACHE = 'necto-app-{{ID}}';
const PAGE = self.registration.scope;

self.addEventListener('install', event => {
    self.skipWaiting();
    event.waitUntil(refresh());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    if (request.mode === 'navigate' && url.href.split(/[?#]/)[0] === PAGE) event.respondWith(openPage(event));
    else if (isAsset(url)) event.respondWith(openAsset(request));
    else if (isLazy(url)) event.respondWith(openLazy(request));
});

// isAsset
// Tells the page's own scripts, stylesheet, icon, and manifest from the calls it makes, which are never kept.
function isAsset(url) {
    return /^(page\.css|(page|core|splash|player|downloads|media|query|icons|style|fade|poster|buttons|items|blocks|requests|server|template|form|charts|services|system|bookmarks|watch|reader|leaves|pages|text|prose|fit)\.js|manifest\.webmanifest|icon(-apple|-maskable)?\.png)$/.test(url.href.split(/[?#]/)[0].slice(PAGE.length)) && url.href.startsWith(PAGE);
}

// isLazy
// Tells the large files only a book needs. They are kept once one was read.
function isLazy(url) {
    return url.href.startsWith(PAGE) && /^((engine|pdf|pdfworker)\.js|pdfdata\.zip)$/.test(url.href.split(/[?#]/)[0].slice(PAGE.length));
}

// openPage
// Answers with the kept page and fetches a newer one behind it.
async function openPage(event) {
    const kept = await (await caches.open(CACHE)).match(PAGE);
    if (!kept) return fetch(event.request);
    event.waitUntil(refresh().catch(() => undefined));
    return kept;
}

// openAsset
// Answers with a file's kept copy, or the server's.
async function openAsset(request) {
    return await (await caches.open(CACHE)).match(request) || fetch(request);
}

// openLazy
// Answers with a file's kept copy, or the server's, which is kept from then on.
async function openLazy(request) {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(request);
    if (kept) return kept;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
    return response;
}

// versionIn
// Reads the version a page's files have, from their addresses.
const versionIn = linked => linked.map(href => new URL(href)).find(url => url.pathname.endsWith('/page.js'))?.search;

// linkedBy
// Lists the addresses of the files a page links that are kept with it.
function linkedBy(html) {
    return [...html.matchAll(/(?:href|src)="([^":]+)"/g)].map(m => new URL(m[1], PAGE)).filter(isAsset).map(u => u.href);
}

// refresh
// Keeps the server's page once everything it links is kept too, so a page never opens without its script. The files of
// the page it replaces stay until the next open, as that page may still be reading them.
async function refresh() {
    const response = await fetch(PAGE, { cache: 'no-cache' });
    if (!response.ok || response.redirected) return;
    const html = await response.clone().text();
    const linked = linkedBy(html);
    const cache = await caches.open(CACHE);
    const before = await cache.match(PAGE);
    const open = before ? linkedBy(await before.text()) : [];
    for (const href of linked) {
        if (!await cache.match(href)) await cache.add(href);
    }
    await cache.put(PAGE, response);
    for (const key of await cache.keys()) {
        const url = new URL(key.url);
        if (isLazy(url)) {
            // A book read before an update opens without the server after it too.
            const next = url.href.split('?')[0] + versionIn(linked);
            if (!await cache.match(next)) await cache.add(next).catch(() => undefined);
            if (![versionIn(linked), versionIn(open)].includes(url.search)) await cache.delete(key);
            continue;
        }
        if (key.url !== PAGE && !linked.includes(key.url) && !open.includes(key.url)) await cache.delete(key);
    }
}
