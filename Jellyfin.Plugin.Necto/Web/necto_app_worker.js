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
});

// isAsset
// Tells the page's own scripts, stylesheet, icon, and manifest from the calls it makes, which are never kept.
function isAsset(url) {
    return /^(page\.css|(page|core|player|downloads|media|query|icons|style|fade|poster|buttons|items|blocks|requests|server|template|form|charts|services|system|bookmarks|watch)\.js|manifest\.webmanifest|icon(-apple|-maskable)?\.png)$/.test(url.href.split(/[?#]/)[0].slice(PAGE.length)) && url.href.startsWith(PAGE);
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
        if (key.url !== PAGE && !linked.includes(key.url) && !open.includes(key.url)) await cache.delete(key);
    }
}
