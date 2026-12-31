// necto_app_unpack.test.mjs
// Unpacks a RAR through the bundled unpacker, which sends its pages one by one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';

// The page's worker, which the unpacker finds itself in.
const heard = [];
let finish = () => undefined;
globalThis.self = { postMessage: message => { heard.push(message); if (message.done) finish(); } };
await import('../../Jellyfin.Plugin.Necto/Web/necto_app_unpack.js');

const unpack = bytes => new Promise(resolve => {
    heard.length = 0;
    finish = () => resolve([...heard]);
    globalThis.self.onmessage({ data: new Uint8Array(bytes).buffer });
});

// rar
// Writes a RAR whose files are stored as they are.
function rar(files) {
    const block = (kind, flags, body, data = Buffer.alloc(0)) => {
        const head = Buffer.alloc(5);
        head.writeUInt8(kind, 0);
        head.writeUInt16LE(flags, 1);
        head.writeUInt16LE(7 + body.length, 3);
        const sum = Buffer.alloc(2);
        sum.writeUInt16LE(crc32(Buffer.concat([head, body])) & 0xffff);
        return Buffer.concat([sum, head, body, data]);
    };
    const entries = Object.entries(files).map(([name, text]) => {
        const data = Buffer.from(text);
        const body = Buffer.alloc(25);
        body.writeUInt32LE(data.length, 0);
        body.writeUInt32LE(data.length, 4);
        body.writeUInt8(3, 8);
        body.writeUInt32LE(crc32(data), 9);
        body.writeUInt8(29, 17);
        body.writeUInt8(0x30, 18);
        body.writeUInt16LE(name.length, 19);
        body.writeUInt32LE(0o100644, 21);
        return block(0x74, 0x8000, Buffer.concat([body, Buffer.from(name)]), data);
    });
    return Buffer.concat([Buffer.from('Rar!\x1a\x07\x00', 'latin1'), block(0x73, 0, Buffer.alloc(6)), ...entries, block(0x7b, 0x4000, Buffer.alloc(0))]);
}

test('the pages of a RAR come out whole, and nothing else does', async () => {
    const found = await unpack(rar({ 'p1.jpg': 'one', 'setup.exe': 'no', 'p2.png': 'two', 'ComicInfo.xml': '<ComicInfo/>' }));
    assert.deepEqual(found.slice(0, -1).map(({ name, bytes }) => [name, Buffer.from(bytes).toString()]), [['p1.jpg', 'one'], ['p2.png', 'two'], ['ComicInfo.xml', '<ComicInfo/>']]);
    assert.deepEqual(found.at(-1), { done: true, locked: false });
});

test('a file that only starts like a RAR ends without a page', async () => {
    assert.deepEqual(await unpack(Buffer.from('Rar!\x1a\x07\x01\x00 and nothing')), [{ done: true, locked: false }]);
});
