// necto_pages_bridge.test.mjs
// Tests for the bridge that gives a sandboxed custom page pageStore and serverFetch: the frame half posts each call,
// and the host half answers only its own frame, only for the page's stores and routes, with the viewer's sign-in.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

var source = readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/Templates/necto_pages_bridge.js', import.meta.url), 'utf8');
var bridge = new Function(source + '\nreturn { frame: nectoPagesFrame, host: nectoPagesHost };')();

// fakeWindow
// Builds a window that keeps its message listeners and hands each posted message to them on a later turn.
//
// Inputs
// extra [object]: Fields the window carries, such as fetch or location.
//
// Output
// [object]: The window, with deliver(data, source, origin) to post to it.
function fakeWindow(extra) {
    var listeners = [];
    var win = Object.assign({
        Headers: Headers,
        Request: Request,
        Response: Response,
        addEventListener: function (type, fn) { if (type === 'message') listeners.push(fn); },
        deliver: function (data, from, origin) {
            var copy = structuredClone(data);
            setTimeout(function () { listeners.forEach(function (fn) { fn({ data: copy, source: from, origin: origin }); }); }, 0);
        }
    }, extra || {});
    return win;
}

// connect
// Builds a page around a sandboxed frame, with the bridge running in both, and records every call the host makes.
//
// Inputs
// config [object]: The page's slug, stores, and routes.
// answer [function]: Answers each fetch the host makes, from its address and options.
//
// Output
// [object]: { frame, host, calls }.
function connect(config, answer) {
    var calls = [];
    var host = fakeWindow({
        location: { pathname: '/jf/pages/' + config.slug, origin: 'https://media.example.com' },
        localStorage: { getItem: function () { return JSON.stringify({ Servers: [{ Id: 'other', AccessToken: 'wrong' }, { Id: 'ABC-1', AccessToken: 'tok' }] }); } },
        fetch: function (url, init) {
            if (url === '/jf/System/Info/Public') return Promise.resolve(new Response(JSON.stringify({ Id: 'abc1' })));
            calls.push({ url: url, init: init || {} });
            return Promise.resolve(answer(url, init || {}));
        }
    });
    var frame = fakeWindow({ parent: host });
    frame.postMessage = function (data) { frame.deliver(data, host, 'https://media.example.com'); };
    host.postMessage = function (data) { host.deliver(data, frame, 'null'); };
    bridge.host(host, { contentWindow: frame }, config);
    bridge.frame(frame);
    return { frame: frame, host: host, calls: calls };
}

test('pageStore in the frame reads a named store through the host with the viewer sign-in', async function () {
    var page = connect({ slug: 'form', stores: ['queue'], routes: [] }, function () {
        return new Response(JSON.stringify({ records: [{ id: 'r1' }] }), { headers: { 'Content-Type': 'application/json' } });
    });

    var records = await page.frame.pageStore.read('Queue');

    assert.deepEqual(records, [{ id: 'r1' }]);
    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].url, '/jf/pages/store/queue/read');
    assert.equal(page.calls[0].init.headers.get('Authorization'), 'MediaBrowser Token="tok"');
});

test('pageStore write sends the id, label, and data the frame gave, and a refusal rejects with its status', async function () {
    var page = connect({ slug: 'form', stores: ['queue'], routes: [] }, function (url) {
        return url.indexOf('/delete') > 0 ? new Response(null, { status: 401 }) : new Response(JSON.stringify({ id: 'r2' }));
    });

    var written = await page.frame.pageStore.write('queue', { url: 'x' }, 'r2');
    await assert.rejects(page.frame.pageStore.remove('queue', 'r2'), function (error) { return error.status === 401 && error.message === 'pageStore: 401'; });

    assert.deepEqual(written, { id: 'r2' });
    assert.equal(page.calls[0].url, '/jf/pages/store/queue/write');
    assert.equal(page.calls[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(page.calls[0].init.body), { id: 'r2', label: null, data: { url: 'x' } });
});

test('the host refuses a store the page does not name, without calling the server', async function () {
    var page = connect({ slug: 'form', stores: ['queue'], routes: [] }, function () { return new Response('{}'); });

    await assert.rejects(page.frame.pageStore.readAll('secrets'), function (error) { return error.status === 403; });

    assert.equal(page.calls.length, 0);
});

test('the host ignores a message from any window but its frame', async function () {
    var page = connect({ slug: 'form', stores: ['queue'], routes: [] }, function () { return new Response('{}'); });

    page.host.deliver({ channel: 'necto-pages', id: 1, kind: 'store', action: 'readAll', args: ['queue'] }, {}, 'null');
    page.host.deliver({ channel: 'necto-pages', id: 2, kind: 'store', action: 'readAll', args: ['queue'] }, page.frame, 'https://evil.example.com');
    await new Promise(function (resolve) { setTimeout(resolve, 10); });

    assert.equal(page.calls.length, 0);
});

test('serverFetch in the frame calls the page route with its method, headers, and body, and gives back a Response', async function () {
    var page = connect({ slug: 'form', stores: [], routes: ['rpc'] }, function () {
        return new Response('from target', { status: 201, headers: { 'X-Session-Token': 'SID-3' } });
    });

    var response = await page.frame.serverFetch('rpc', { method: 'POST', body: 'hello', headers: { 'X-Csrf': '1' } });

    assert.equal(response.status, 201);
    assert.equal(response.headers.get('X-Session-Token'), 'SID-3');
    assert.equal(await response.text(), 'from target');
    assert.equal(page.calls[0].url, '/jf/pages/form/api/rpc');
    assert.equal(page.calls[0].init.method, 'POST');
    assert.equal(page.calls[0].init.headers.get('X-Csrf'), '1');
    assert.equal(page.calls[0].init.headers.get('Authorization'), 'MediaBrowser Token="tok"');
    assert.equal(Buffer.from(page.calls[0].init.body).toString(), 'hello');
});

test('serverFetch answers 404 for a route the page does not have, without calling the server', async function () {
    var page = connect({ slug: 'form', stores: [], routes: ['rpc'] }, function () { return new Response('x'); });

    var response = await page.frame.serverFetch('other');

    assert.equal(response.status, 404);
    assert.equal(page.calls.length, 0);
});
