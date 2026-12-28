// necto_app_fade.test.mjs
// Checks the three colors behind an item's image: where they come from, that they stay the same, and that a title reads on them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (file, copy = '') => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url), 'utf8') + '\n//' + copy).toString('base64'));
const { textOn } = await load('necto_app_icons.js');

// Two posters: one with colors, and one of a single gray.
const COLOR = 'LEHV6nWB2yk8pyo0adR*.7kCMdnj';
const GRAY = '00Eyb[';

// fresh
// Loads the script again over what a browser keeps, as reopening the app does.
let copies = 0;
function fresh(kept = {}) {
    globalThis.localStorage = { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value; }, removeItem: key => { delete kept[key]; } };
    return load('necto_app_fade.js', String(++copies));
}
// twoColors
// Writes the blur hash of an image that goes from one color to another, from its middle and how far each channel moves.
function twoColors(middle, red, green, blue) {
    const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
    const write = (value, length) => Array.from({ length }, (_, i) => digits[Math.floor(value / 83 ** (length - 1 - i)) % 83]).join('');
    return '1' + write(60, 1) + write(middle, 4) + write(red * 361 + green * 19 + blue, 2);
}
const TEAL = twoColors(0x2060a0, 2, 16, 9);
const RUST = twoColors(0xa04020, 17, 9, 3);
const poster = (hash, more) => ({ Id: 'p' + hash, Name: 'Poster', ImageBlurHashes: { Primary: { tag: hash } }, ...more });

test('a blur hash gives three colors of its image, and anything else gives none', async () => {
    const { hashColors } = await fresh();
    const colors = hashColors(COLOR);
    assert.equal(new Set(colors).size, 3);
    for (const color of colors) assert.match(color, /^#[0-9a-f]{6}$/);
    const [gray] = new Set(hashColors(GRAY));
    assert.equal(new Set([gray.slice(1, 3), gray.slice(3, 5), gray.slice(5)]).size, 1);
    for (const bad of [null, 5, '', 'LEHV6n', COLOR + 'x', 'LEHV6nWB2yk8pyo0adR*.7kCMd"<', 'x']) assert.equal(hashColors(bad), null);
});

test('a name always gives the same colors, a different name others, and a white title reads on them', async () => {
    const { nameColors } = await fresh();
    assert.deepEqual(nameColors('DVD Mixed Test (2004)'), nameColors('dvd mixed test (2004)'));
    const all = Array.from({ length: 200 }, (_, i) => nameColors('Film ' + i));
    assert.ok(new Set(all.map(String)).size > 195);
    const { lentColors } = await fresh();
    for (const color of [...lentColors(TEAL), ...lentColors(RUST), ...all.flat(), ...nameColors(''), ...nameColors('映画')]) {
        assert.match(color, /^#[0-9a-f]{6}$/);
        const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        assert.ok(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5, color + ' ' + textOn(color));
    }
});

test('an item takes the colors of its own artwork first, then another poster, then its name', async () => {
    const { colorsFor, hashColors, learnPosters, lentColors, nameColors } = await fresh();
    const bare = { Id: 'a', Name: 'Bare' };
    assert.deepEqual(colorsFor(bare), nameColors('Bare'));
    learnPosters([poster(GRAY), bare]);
    assert.deepEqual(colorsFor(bare), nameColors('Bare'));
    learnPosters([poster(TEAL), poster(RUST)]);
    // Two items side by side borrow from two posters.
    const lent = [colorsFor(bare, true), colorsFor({ Id: 'b', Name: 'Other' }, true)].map(colors => String([...colors].sort()));
    assert.deepEqual(lent.sort(), [TEAL, RUST].map(hash => String(lentColors(hash).sort())).sort());
    assert.deepEqual(colorsFor({ Id: 'c', Name: 'Third' }, true), nameColors('Third'));
    assert.deepEqual(colorsFor(poster(GRAY)), hashColors(GRAY));
    assert.deepEqual(colorsFor({ ...bare, ImageBlurHashes: { Backdrop: { tag: TEAL } } }), lentColors(TEAL));
    assert.equal(lentColors(GRAY), null);
});

test('an item without an image keeps its colors when the app opens again, until the sign-out', async () => {
    const kept = {};
    const first = await fresh(kept);
    first.learnPosters([poster(TEAL)]);
    const colors = first.colorsFor({ Id: 'a', Name: 'Bare' }, true);
    const again = await fresh(kept);
    assert.deepEqual(again.colorsFor({ Id: 'a', Name: 'Bare' }), colors);
    again.forgetFades();
    assert.deepEqual(kept, {});
    assert.deepEqual(again.colorsFor({ Id: 'a', Name: 'Bare' }), again.nameColors('Bare'));
    const broken = await fresh({ necto_apps_palettes: '{"a":["red;}","x","y"]}' });
    assert.deepEqual(broken.colorsFor({ Id: 'a', Name: 'Bare' }), broken.nameColors('Bare'));
});

test('a fade is mostly the item\'s most colorful color, with white, gray, and black around it', async () => {
    const { fade, nameColors } = await fresh();
    const element = { classList: { add: () => undefined }, style: {} };
    fade(element, { Id: 'a', Name: 'Bare' }, true);
    const layers = element.style.background;
    assert.ok(nameColors('Bare').every(color => layers.includes(color)));
    assert.ok(nameColors('Bare').includes(layers.split(', ').at(-1)));
    for (const shade of ['rgba(255, 255, 255', 'rgba(125, 125, 125', 'rgba(0, 0, 0']) assert.ok(layers.includes(shade), shade);
});

test('black bars in a cover file are found, and a dark cover is left alone', async () => {
    const { barsOf } = await import('../../Jellyfin.Plugin.Necto/Web/necto_app_fade.js');
    const picture = light => new Uint8ClampedArray(Array.from({ length: 100 }, (_, y) => Array.from({ length: 10 }, (_, x) => Array(4).fill(light(y, x) ? 200 : 0))).flat(2));
    const padded = barsOf(picture(y => y >= 3 && y < 97), 10, 100);
    assert.ok(padded.top >= 0.03 && padded.top < 0.05 && padded.bottom === padded.top);
    const none = { top: 0, bottom: 0 };
    assert.deepEqual(barsOf(picture(() => true), 10, 100), none);
    assert.deepEqual(barsOf(picture(() => false), 10, 100), none);
    assert.deepEqual(barsOf(picture((y, x) => y > 4 && y < 95 && x > 3 && x < 6), 10, 100), none);
    assert.deepEqual(barsOf(picture(y => y >= 5), 10, 100), none);
});

test('bars are zoomed past in a full frame, and cut off where a picture is fitted inside', async () => {
    const { hideBars } = await import('../../Jellyfin.Plugin.Necto/Web/necto_app_fade.js');
    assert.deepEqual(hideBars({ top: 0, bottom: 0 }, 0.5), { transform: '', clipPath: '' });
    assert.deepEqual(hideBars({ top: 0.1, bottom: 0.1 }), { transform: 'scale(1.2500) translateY(0.00%)', clipPath: '' });
    assert.deepEqual(hideBars({ top: 0.1, bottom: 0.1 }, 0.5), { transform: '', clipPath: 'inset(30.00% 0 30.00%)' });
    // A tall cover in a square card already reaches from top to bottom.
    assert.equal(hideBars({ top: 0.1, bottom: 0.1 }, 1.5).clipPath, '');
});
