// necto_app_engine.test.mjs
// Opens books through the bundled engine: which format one is in, the order of a comic's pages, and the places other clients read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { formatOf, fromBlob, fromServer, openBook, quiet, scalable } from '../../Jellyfin.Plugin.Necto/Web/necto_app_engine.js';

const bytesOf = text => new TextEncoder().encode(text);

// zip
// Writes an archive whose files are stored as they are.
function zip(names) {
    const [files, list] = [[], []];
    let at = 0;
    for (const name of names) {
        const [title, data] = [Buffer.from(name), Buffer.from('data of ' + name)];
        const head = Buffer.alloc(26);
        head.writeUInt16LE(20, 0);
        head.writeUInt16LE(0x800, 2);
        head.writeUInt32LE(crc32(data), 10);
        head.writeUInt32LE(data.length, 14);
        head.writeUInt32LE(data.length, 18);
        head.writeUInt16LE(title.length, 22);
        const file = Buffer.concat([Buffer.from('PK\x03\x04'), head, title, data]);
        const entry = Buffer.alloc(14);
        entry.writeUInt32LE(at, 10);
        list.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), head, entry, title]));
        files.push(file);
        at += file.length;
    }
    const entries = Buffer.concat(list);
    const end = Buffer.alloc(18);
    end.writeUInt16LE(names.length, 4);
    end.writeUInt16LE(names.length, 6);
    end.writeUInt32LE(entries.length, 8);
    end.writeUInt32LE(at, 12);
    return new Blob([...files, entries, Buffer.from('PK\x05\x06'), end]);
}

test('a format is told from the bytes, whatever the name says', () => {
    assert.equal(formatOf(bytesOf('%PDF-1.7')), 'pdf');
    assert.equal(formatOf(bytesOf('\n\njunk %PDF-1.4')), 'pdf');
    assert.equal(formatOf(bytesOf('PK\x03\x04rest')), 'zip');
    assert.equal(formatOf(bytesOf('Rar!')), null);
    assert.equal(formatOf(new Uint8Array(0)), null);
});

test('a comic reads in the order a reader counts and keeps the place the web client opens', async () => {
    const book = await openBook(fromBlob(zip(['p10.jpg', 'p2.jpg', 'p1.jpg', '__MACOSX/._p1.jpg', 'notes.txt'])), {});
    assert.equal(book.count, 3);
    // The web client counts ._p1, p1, p10, p2.
    assert.deepEqual([0, 1, 2].map(page => book.ticksOf(page)), [10000, 30000, 20000]);
    assert.deepEqual([0, 1, 2].map(page => book.pageAt(book.ticksOf(page))), [0, 1, 2]);
    assert.equal(book.pageAt(0), 0);
    assert.deepEqual(await book.contents(), []);
    book.close();
});

test('the folders of a comic are its chapters', async () => {
    const book = await openBook(fromBlob(zip(['b/1.png', 'a/2.png', 'a/1.png'])), {});
    assert.deepEqual((await book.contents()).map(({ name, page }) => [name, page]), [['a', 0], ['b', 2]]);
    book.close();
});

test('a file that is not a book says so', async () => {
    const problem = blob => openBook(fromBlob(blob), {}).then(() => null, error => error.reason);
    assert.equal(await problem(new Blob(['only words'])), 'format');
    assert.equal(await problem(zip(['readme.txt'])), 'format');
    assert.equal(await problem(new Blob(['PK\x03\x04 cut off'])), 'damaged');
});

test('a large book is read in pieces, and only the ones it needs', async () => {
    const all = new Uint8Array(30 * 1024 * 1024).map((_, i) => i % 251);
    const asked = [];
    const source = await fromServer(async (start, end) => {
        asked.push([start, end]);
        return { bytes: all.slice(start, end), total: all.length, partial: true };
    });
    assert.equal(source.size, all.length);
    const [start, end] = [10 * 1024 * 1024 - 5, 10 * 1024 * 1024 + 5];
    assert.deepEqual(await source.read(start, end), all.slice(start, end));
    assert.deepEqual(await source.read(start, end), all.slice(start, end));
    assert.equal(asked.length, 2);
});

test('a server that sends the whole file is read once', async () => {
    let asked = 0;
    const source = await fromServer(async () => { asked++; return { bytes: bytesOf('all of it'), total: 9, partial: false }; });
    assert.deepEqual(await source.read(4, 6), bytesOf('of'));
    assert.equal(asked, 1);
});

test('a book follows the text size and never runs a script', () => {
    assert.equal(scalable('p { font-size: 24px } b { font-size:6pt }'), 'p { font-size: 1.5rem } b { font-size:0.5rem }');
    assert.equal(quiet('<p>a</p><script>alert(1)</script><svg:script href="x"/><p>b</p>'), '<p>a</p><p>b</p>');
});
