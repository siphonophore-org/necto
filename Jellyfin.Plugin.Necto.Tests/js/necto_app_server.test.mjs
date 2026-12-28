// necto_app_server.test.mjs
// What the apps tell Jellyfin about themselves, through the bundled client.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connect } from '../../Jellyfin.Plugin.Necto/Web/necto_app_server.js';

// headerOf
// Makes one call over a connection, and gives the sign-in it sent.
async function headerOf(connection) {
    const real = globalThis.fetch;
    let sent = null;
    globalThis.fetch = async (request, init) => {
        sent = new Request(request, init).headers.get('Authorization');
        return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
    };
    try {
        await connect({ root: 'http://jellyfin.test/', ...connection }).me();
    } finally {
        globalThis.fetch = real;
    }
    return sent;
}

test('an app names itself and its version with its own sign-in', async () => {
    const client = { name: 'Café books', version: '12.4.4.1', device: 'Café books on iPhone', deviceId: 'd1' };
    assert.equal(await headerOf({ token: 'abc', userId: 'u', client }), 'MediaBrowser Client="Caf%C3%A9%20books", Device="Caf%C3%A9%20books%20on%20iPhone", DeviceId="d1", Version="12.4.4.1", Token="abc"');
});

test('a sign-in that belongs to the web client sends only its token', async () => {
    assert.equal(await headerOf({ token: 'abc', userId: 'u' }), 'MediaBrowser Token="abc"');
    assert.equal(await headerOf({}), null);
});
