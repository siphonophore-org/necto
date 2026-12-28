// necto_app_template.test.mjs
// Checks that the page fills in texts by the rules the server uses, and how it shows numbers, days, and names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = file => import('data:text/javascript;base64,' + readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url)).toString('base64'));
const { FILTERS, SHOWS, fill, fillLine, holds, shareOf, speak, valueOf } = await load('necto_app_template.js');
const { scope, fills, values, tests } = JSON.parse(readFileSync(new URL('../app-templates.json', import.meta.url)));
speak('en-US');

test('texts, values, and conditions read as they do on the server', () => {
    for (const [template, expected] of fills) assert.equal(fill(template, scope), expected, template);
    for (const [template, expected] of values) assert.deepEqual(valueOf(template, scope), expected, template);
    for (const [condition, expected] of tests) assert.equal(holds(condition, scope), expected, condition);
});

test('numbers show as people write them', () => {
    const shown = (template, value) => fill('{v|' + template + '}', { v: value });
    assert.equal(shown('percent', 0.425), '43%');
    assert.equal(shown('bytes', 4.2e9), '4.2 GB');
    assert.equal(shown('rate', 0), '0 kB/s');
    assert.equal(shown('rate', 3.4e6), '3.4 MB/s');
    assert.equal(shown('duration', 754), '12 min 34 sec');
    assert.equal(shown('duration', 90000), '1 day 1 hr');
    assert.equal(shown('duration', -1), '');
    assert.equal(shown('round:1', 1234.56), '1,234.6');
    assert.equal(shown('date', 0), '');
    assert.equal(shown('date', '2026-03-04T12:00:00'), 'Mar 4, 2026');
    assert.equal(shown('file', '/downloads/books/Glass Harbor.m4b'), 'Glass Harbor.m4b');
    assert.equal(shown('some', 0), '');
    assert.equal(shown('some', 3), '3');
    const guessed = name => ['author', 'title', 'year'].map(part => fill('{name|guess:' + part + '}', { name }));
    assert.deepEqual(guessed('Ada Marsh - Glass Harbor (1998) [Unabridged M4B]'), ['Ada Marsh', 'Glass Harbor', '1998']);
    assert.deepEqual(guessed('Salt.and.Iron.by.Lee.Hart.epub'), ['Lee Hart', 'Salt and Iron', '']);
    assert.deepEqual(guessed('Paper Moons'), ['', 'Paper Moons', '']);
    for (const filter of SHOWS) assert.equal(shown(filter, null), '', filter);
    assert.ok(SHOWS.every(filter => FILTERS.includes(filter)));
});

test('a value is named, or takes the name for the rest', () => {
    for (const map of ["map:4=Downloading:6=Ready:Stopped", "map:'4=Downloading,6=Ready,Stopped'"]) assert.deepEqual([4, 6, 0].map(v => fill('{v|' + map + '}', { v })), ['Downloading', 'Ready', 'Stopped']);
    assert.equal(fill('{v|map:4=Downloading}', { v: 9 }), '9');
});

test('a line leaves out what is empty', () => {
    assert.equal(fillLine('{a} · {b} · {c}', { a: 'x', c: 'z' }), 'x · z');
    assert.equal(fillLine('{a} · {b}', {}), '');
});

test('a bar is between empty and full, and is left out without a number', () => {
    assert.equal(shareOf('{a}', '', { a: 0.5 }), 0.5);
    assert.equal(shareOf('{a}', '{b}', { a: 30, b: 20 }), 1);
    assert.equal(shareOf('{a}', '{b}', { a: 30 }), null);
    assert.equal(shareOf('', '', {}), null);
});

test('a name every object has reads nothing', () => {
    assert.equal(fill('{constructor}{__proto__}{name.length}', { name: 'x' }), '');
});

test('a list of files is sorted through by ending, folder, and name', () => {
    const files = ['Set/One/a.MP3', 'Set/One/b.mp3', 'Set/Two/c.m4b', 'Set/Tale.epub', 'Set/Tale.pdf', 'Set/Pack.part1.rar', 'Set/Pack.part2.rar', 'loose.mp3'];
    const read = expression => fill('{' + expression + '}', { files });
    assert.equal(read("files|ending:'.mp3':'.m4b'|count"), '4');
    assert.equal(read("files|ending:'.mp3':'.m4b'|folders|count"), '2', 'a file in no folder is in none');
    assert.equal(read("files|ending:'.epub':'.pdf'|names|join:','"), 'tale', 'one title in two formats is one title');
    assert.equal(read("files|ending:'.rar'|names|join:','"), 'pack', 'the parts of an archive are one archive');
    assert.equal(read("none|ending:'.mp3'|count"), '0');
});
