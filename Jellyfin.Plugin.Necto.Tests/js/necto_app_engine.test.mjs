// necto_app_engine.test.mjs
// Opens books through the bundled engine: which format one is in, the order of a comic's pages, and the places other clients read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { bordersOf, decode, formatOf, fromBlob, fromServer, mendLinks, mendPackage, onePicture, openBook, plain, quiet, scalable, scalableIn, whole } from '../../Jellyfin.Plugin.Necto/Web/necto_app_engine.js';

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

test('a zip with stray bytes before it opens as one', () => {
    assert.equal(formatOf(bytesOf('JUNK' + 'PK\x03\x04' + 'rest')), 'zip');
});

test('text that is not UTF-8 is read in the encoding it names, or in the usual one for old books', () => {
    const latin = text => Uint8Array.from(text, sign => sign.charCodeAt(0));
    assert.equal(decode(bytesOf('Caf\u00e9')), 'Caf\u00e9');
    assert.match(decode(latin('<?xml version="1.0" encoding="iso-8859-1"?><p>Caf\u00e9</p>')), /Caf\u00e9/);
    assert.match(decode(latin('<html><meta charset="windows-1251"><p>\u00cf</p>')), /\u041f/);
    assert.equal(decode(latin('Caf\u00e9')), 'Caf\u00e9');
    // A file that names the wrong one is read as what it is.
    assert.match(decode(bytesOf('<?xml version="1.0" encoding="iso-8859-1"?><p>Caf\u00e9</p>')), /Caf\u00e9/);
});

test('a package that names no order gets the one its pages are listed in', () => {
    const items = '<item id="a" href="a.html" media-type="text/html"/><item id="n" href="nav.xhtml" properties="nav"/><item id="p" href="p.jpg"/>';
    assert.match(mendPackage('<package><manifest>' + items + '</manifest><spine/></package>'), /<\/manifest><spine><itemref idref="a"\/><\/spine><\/package>/);
    const good = '<package><manifest>' + items + '</manifest><spine><itemref idref="a"/></spine></package>';
    assert.equal(mendPackage(good), good);
});

test('an address in the wrong case leads to its file, and every other one stays as it is', () => {
    const known = new Map(['OEBPS/img/Cover 1.jpg', 'OEBPS/text/two.xhtml'].map(name => [plain(name), name]));
    const mend = text => mendLinks(text, 'OEBPS/text/one.xhtml', known);
    assert.equal(mend('<img src="../IMG/cover%201.JPG"/>'), '<img src="/OEBPS/img/Cover%201.jpg"/>');
    assert.equal(mend('<a href="Two.xhtml#part">'), '<a href="/OEBPS/text/two.xhtml#part">');
    assert.equal(mend('p { background: url("../IMG/cover 1.jpg") }'), 'p { background: url("/OEBPS/img/Cover%201.jpg") }');
    for (const same of ['<img src="../img/Cover%201.jpg"/>', '<a href="#here">', '<a href="https://example.com/A.jpg">', '<img src="data:image/png;base64,AA"/>', '<img src="lost.jpg"/>', '<img src="%"/>'])
        assert.equal(mend(same), same);
});

test('a picture in several sizes keeps its plain one', () => {
    assert.equal(onePicture('<picture><source srcset="a.jpg 2x"/><img src="b.jpg" srcset="a.jpg 2x" sizes="100vw"/></picture>'), '<picture><img src="b.jpg"/></picture>');
    assert.equal(onePicture('<source srcset="a.jpg"></source><img srcset="a.jpg 1x"/>'), '<img srcset="a.jpg 1x"/>');
});

test('a page gets the head and the body it lost', () => {
    assert.equal(whole('<html><p>Text</p></html>'), '<html><head><title></title></head><body><p>Text</p></body></html>');
    const good = '<html xmlns="x"><head><title>T</title></head><body/></html>';
    assert.equal(whole(good), good);
});

test('sizes inside a page follow the reader too, and its words are left alone', () => {
    Object.assign(globalThis, { innerWidth: 400, innerHeight: 800 });
    assert.equal(scalableIn('<p style="font-size: 32px; height: 50vh; width: 100dvw">font-size: 32px, 50vh</p>'), '<p style="font-size: 2rem; height: 400px; width: 400px">font-size: 32px, 50vh</p>');
    assert.equal(scalableIn('<style>p { font-size: 12pt }</style>'), '<style>p { font-size: 1rem }</style>');
});

test('a RAR, a 7-Zip, and a TAR are told from their bytes', () => {
    const raw = text => Uint8Array.from(text, sign => sign.charCodeAt(0));
    assert.equal(formatOf(raw('Rar!\x1a\x07\x01\x00')), 'packed');
    assert.equal(formatOf(raw('7z\xbc\xaf\x27\x1c')), 'packed');
    assert.equal(formatOf(raw('page.jpg'.padEnd(257, '\0') + 'ustar')), 'packed');
});

// picture
// Draws a page of one color with a darker part in it, and answers with its points.
function picture(width, height, [left, top, right, bottom], paper = 255) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.fill(x >= left && x < right && y >= top && y < bottom ? 120 : paper, (y * width + x) * 4, (y * width + x) * 4 + 4);
    }
    return data;
}

test('the empty borders of a page are found, whatever their color', () => {
    for (const paper of [255, 0]) {
        const left = bordersOf(picture(100, 200, [10, 20, 90, 190], paper), 100, 200);
        // One line of the border stays, since it can hold the edge of the drawing.
        assert.deepEqual([left.left, left.top].map(part => Math.round(part * 1000)), [90, 95]);
        assert.deepEqual([left.width, left.height].map(part => Math.round(part * 1000)), [820, 860]);
    }
    assert.equal(bordersOf(picture(100, 200, [0, 0, 100, 200]), 100, 200), null);
    // An empty page is meant to be empty.
    assert.equal(bordersOf(picture(100, 200, [0, 0, 0, 0]), 100, 200), null);
});
