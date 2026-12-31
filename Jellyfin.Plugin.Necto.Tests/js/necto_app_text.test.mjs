// necto_app_text.test.mjs
// Checks how a book of flowing text is dressed in the reader's own letters and colors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_' + file + '.js', import.meta.url), 'utf8');
const alone = text => text.replace(/^import .*$/gm, '');
// The view needs a page, so only the parts that do not are run.
const { SIZES, lettersOf, sizeBeside } = await import('data:text/javascript;base64,' + Buffer.from(alone(read('leaves')).replace(/^export /gm, '') + alone(read('text'))).toString('base64'));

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
    // Only a chapter that scrolls leaves room for the buttons at its ends.
    assert.doesNotMatch(chosen, /padding-bottom/);
    assert.match(lettersOf({ ...look, scroll: true }), /padding-bottom: 88px/);
});

test('a page the phone takes back is put back, and turns wait for each other', () => {
    const text = read('text');
    // A cancelled finger and a pinch leave the page where it was dragged to, which the view does not mend by itself.
    assert.match(text, /'touchcancel', \(\) => \{\s+touch = null;\s+settle\(\);/);
    assert.match(text, /if \(own\.apart\) \{\s+settle\(\);/);
    assert.match(text, /renderer\.snap\(0, 0\)/);
    // Everything that moves the reader goes through the queue, so two chapters never load at once.
    for (const move of ['view.goTo(event.detail.href)', 'turnOnce(step)', '(step > 0 ? renderer.nextSection() : renderer.prevSection())']) assert.ok(text.includes('queue(() => ' + move), move);
});
