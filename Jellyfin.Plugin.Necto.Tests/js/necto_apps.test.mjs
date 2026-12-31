// necto_apps.test.mjs
// Checks how the Apps tool draws an app's icon for a browser's tab and for each kind of phone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPage, loadScript } from './support.mjs';

// cornerOf
// Draws an icon on a canvas that only notes how round its square is.
async function cornerOf(image, kind) {
    const { document } = installPage({}).dom;
    let corner = null;
    const draw = new Proxy({ roundRect: (...box) => { corner = box.at(-1); } }, { get: (own, name) => own[name] ?? (() => undefined), set: () => true });
    const make = document.createElement.bind(document);
    document.createElement = name => Object.assign(make(name), name === 'canvas' && { append: () => undefined, getContext: () => draw, toDataURL: () => 'data:image/png;base64,' });
    // The calls to the server read the page's address as they load.
    globalThis.window.location ??= { href: 'http://localhost/' };
    globalThis.Path2D = class {};
    globalThis.Image = class { naturalWidth = 10; naturalHeight = 10; decode() { return Promise.resolve(); } };
    const { drawIcon } = await loadScript('necto_apps.js');
    await drawIcon({ Color: '#7b2cff', Symbol: 'book', IconStyle: 'Symbol' }, image, kind);
    return corner;
}

test('a plain icon is round in a tab, and fills the square a phone cuts itself', async () => {
    assert.equal(await cornerOf(null, 'Icon'), 117);
    assert.equal(await cornerOf(null, 'AppleIcon'), 0);
    assert.equal(await cornerOf(null, 'MaskableIcon'), 0);
});

test('an image of your own keeps its corners', async () => {
    assert.equal(await cornerOf('data:image/png;base64,', 'Icon'), 0);
});
