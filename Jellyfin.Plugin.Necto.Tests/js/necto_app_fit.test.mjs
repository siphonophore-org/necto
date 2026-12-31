// necto_app_fit.test.mjs
// Checks how pictures are fitted to a page, and which ones need help on dark paper.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitInside, inkOf } from '../../Jellyfin.Plugin.Necto/Web/necto_app_fit.js';

// paint
// Makes the pixels of a picture from runs of one color.
const paint = (...runs) => Uint8ClampedArray.from(runs.flatMap(([count, ...color]) => Array.from({ length: count }, () => color).flat()));

test('a picture made smaller keeps its shape without empty room', () => {
    assert.deepEqual(fitInside({ width: 320, height: 700 }, { width: 1600, height: 1000 }), { width: 320, height: 200 });
    assert.deepEqual(fitInside({ width: 900, height: 400 }, { width: 1000, height: 1600 }), { width: 250, height: 400 });
});

test('a picture that fits, a line, and one that did not load stay as they are', () => {
    assert.equal(fitInside({ width: 320, height: 200 }, { width: 1600, height: 1000 }), null);
    assert.equal(fitInside({ width: 300, height: 2 }, { width: 1, height: 1 }), null);
    assert.equal(fitInside({ width: 300, height: 200 }, { width: 0, height: 0 }), null);
    assert.equal(fitInside({ width: 300, height: 200 }, {}), null);
});

test('only a dark drawing on nothing needs help on dark paper', () => {
    assert.equal(inkOf(paint([80, 0, 0, 0, 0], [20, 0, 0, 0, 255])), 'gray');
    assert.equal(inkOf(paint([80, 0, 0, 0, 0], [20, 90, 0, 0, 255])), 'color');
    assert.equal(inkOf(paint([80, 0, 0, 0, 0], [20, 255, 255, 255, 255])), '');
    assert.equal(inkOf(paint([100, 20, 20, 20, 255])), '');
    assert.equal(inkOf(paint([100, 0, 0, 0, 0])), '');
});
