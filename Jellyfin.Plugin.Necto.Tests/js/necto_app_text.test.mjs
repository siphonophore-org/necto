// necto_app_text.test.mjs
// Checks how a book of flowing text is dressed in the reader's own letters and colors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_' + file + '.js', import.meta.url), 'utf8');
const alone = text => text.replace(/^import .*$/gm, '');
// The view needs a page, so only the parts that do not are run.
const { SIZES, lettersOf, sizeBeside } = await import('data:text/javascript;base64,' + Buffer.from('const hidesPointer = () => undefined;\n' + alone(read('leaves')).replace(/^export /gm, '') + alone(read('text'))).toString('base64'));

const look = { size: 100, font: 'Book', line: 'Book', color: '#111', link: '#06c', dark: false };

test('the text size moves one step and stops at both ends', () => {
    assert.equal(sizeBeside(100, 1), 110);
    assert.equal(sizeBeside(100, -1), 90);
    assert.equal(sizeBeside(97, 1), 110);
    assert.equal(sizeBeside(SIZES[0], -1), SIZES[0]);
    assert.equal(sizeBeside(SIZES.at(-1), 1), SIZES.at(-1));
});

test('a book keeps its own letters until the reader picks others', () => {
    assert.doesNotMatch(lettersOf(look), /font-family|line-height/);
    const chosen = lettersOf({ ...look, size: 140, font: 'Serif', line: 'Loose', dark: true });
    assert.match(chosen, /font-size: 140%/);
    assert.match(chosen, /font-family: Georgia/);
    assert.match(chosen, /line-height: 1\.85/);
    assert.match(chosen, /color-scheme: dark/);
    // What was made for paper never runs over the edge of the screen.
    assert.match(chosen, /body \{ inline-size: auto !important/);
    assert.match(chosen, /overflow-wrap: break-word/);
    // Only a chapter that scrolls keeps clear of the ones around it.
    assert.doesNotMatch(chosen, /padding-bottom/);
    assert.match(lettersOf({ ...look, scroll: true }), /padding-bottom: 32px/);
});

test('a page a second finger stopped is put back, and what a touch does waits for the view', () => {
    const text = read('text');
    assert.match(text, /if \(own\.apart\) \{\s+setTimeout\(settle\);/);
    assert.match(text, /'touchcancel', \(\) => \{\s+if \(touch\?\.apart\) setTimeout\(settle\);/);
    assert.match(text, /setTimeout\(\(\) => \(zone \? turn\(zone\)/);
    // Each quick tap counts, also while the page before it still moves.
    assert.match(text, /view\.next\(undefined, \{ discrete: true \}\)/);
});
