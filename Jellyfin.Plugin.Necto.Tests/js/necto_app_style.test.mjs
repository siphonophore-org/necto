// necto_app_style.test.mjs
// Checks an app's looks, and that the stylesheet and the server know every setting the builder offers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/' + file, import.meta.url), 'utf8');
const load = file => import('data:text/javascript;base64,' + Buffer.from(read('Web/' + file)).toString('base64'));
const { PRESETS, STYLE_CHOICES, STYLE_RANGES, applyStyle, deepOf, presetOf, styleOf } = await load('necto_app_style.js');
const { textOn } = await load('necto_app_icons.js');

test('every look to start from is made of settings that exist, and is found again', () => {
    for (const [name, [, changes]] of Object.entries(PRESETS)) {
        const style = styleOf(changes);
        for (const key of Object.keys(changes)) assert.equal(style[key], changes[key], name + ' ' + key);
        assert.equal(presetOf(style), name);
    }
    assert.equal(presetOf(styleOf({ CardGap: 31 })), 'Custom');
});

test('the server knows the same choices, ranges, and new look', () => {
    const enums = read('Services/Apps/StyleChoices.cs');
    const record = read('Services/Apps/AppStyle.cs');
    const rules = read('Services/Apps/AppRules.cs');
    for (const [key, choices] of Object.entries(STYLE_CHOICES)) {
        const type = new RegExp('public (\\w+) ' + key + ' ').exec(record)[1];
        const body = new RegExp('enum ' + type + '\\n\\{([^}]+)\\}').exec(enums)[1];
        assert.deepEqual([...body.matchAll(/^ {4}(\w+),?$/gm)].map(m => m[1]), Object.keys(choices), key);
    }
    for (const [key, [least, most, usual]] of Object.entries(STYLE_RANGES)) {
        assert.ok(rules.includes(`${key} = Math.Clamp(style.${key}, ${least}, ${most})`), key);
        assert.ok(record.includes(`int ${key} { get; init; } = ${usual};`), key);
    }
    assert.deepEqual([...record.matchAll(/public \w+ (\w+) \{/g)].map(m => m[1]).sort(), Object.keys(styleOf()).sort());
});

test('every choice but the first changes something in the stylesheet or the script', () => {
    const css = read('Web/necto_app_page.css');
    const inScript = ['ItemPage', 'Font', 'HeadingFont', 'HeadingWeight'];
    const other = { Theme: ['Light', 'System'], PlayerBackground: [] };
    for (const [key, choices] of Object.entries(STYLE_CHOICES)) {
        if (inScript.includes(key)) continue;
        const name = 'data-' + key.replace(/(?!^)[A-Z]/g, c => '-' + c).toLowerCase();
        for (const value of Object.keys(choices).slice(1)) {
            if (other[key]?.includes(value)) continue;
            const found = key === 'MarkPlace' ? new RegExp(name + '[$^]="(Left|Bottom)"').test(css) : css.includes(`${name}="${value}"`);
            assert.ok(found, name + ' ' + value);
        }
    }
});

test('a page is drawn in its look, light or dark by its background, and nothing unsafe reaches it', () => {
    const set = {};
    const root = { dataset: {}, style: { setProperty: (name, value) => { set[name] = value; }, removeProperty: name => { delete set[name]; } } };
    globalThis.document = { documentElement: root, querySelector: () => null };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#101010' });
    applyStyle({ Theme: 'Custom', Background: '#f4ecd8', CardCorners: 16, TextSize: 120, MarkColor: '#ffff00' }, '#00a4dc', textOn);
    assert.deepEqual([root.dataset.tone, set['--bg'], set['--card-radius'], root.style.fontSize, set['--mark'], set['--on-mark']], ['light', '#f4ecd8', '1rem', '120%', '#ffff00', '#000000']);
    applyStyle({ Theme: 'x', Background: 'url(https://a.b)', Font: 'url(https://a.b)' }, '#00a4dc', textOn);
    assert.deepEqual([root.dataset.tone, root.dataset.theme, '--bg' in set, set['--mark']], ['dark', 'Dark', false, '#00a4dc']);
    assert.ok(!JSON.stringify(set).includes('url('));
    delete globalThis.document;
    delete globalThis.getComputedStyle;
});

test('white text reads on the deep shade of every color, and a color dark enough stays as it is', () => {
    const lightness = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    for (const color of ['#ffffff', '#ffff00', '#00a4dc', '#aa5cc3', '#00ff00', '#808080']) assert.ok(1.05 / (lightness(deepOf(color)) + 0.05) >= 4.5, color);
    assert.equal(deepOf('#7b1fa2'), '#7b1fa2');
    assert.equal(deepOf('#000000'), '#000000');
});
