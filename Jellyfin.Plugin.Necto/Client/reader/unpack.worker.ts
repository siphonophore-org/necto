// unpack.worker.ts
// Unpacks a RAR, a 7-Zip, or a TAR away from the page, with libarchive. The pages load it bundled as necto_app_unpack.js, the first time such a comic is read.

import libarchive from 'libarchive.js/src/webworker/wasm-gen/libarchive.js';
import wasmBinary from 'libarchive.js/src/webworker/wasm-gen/libarchive.wasm';

/** What the page is told: a file, or that there are no more, with whether one of them was locked. */
export type Unpacked = { name: string; bytes: ArrayBuffer } | { done: true; locked: boolean };

const FILE = 0o100000;
// What a comic is made of. Everything else stays packed.
const WANTED = /\.(jpe?g|jpe|jfif|png|gif|webp|avif|bmp|svg|jxl|heic|heif|tiff?|jp2|xml)$/i;

const post = (message: Unpacked, moved: Transferable[] = []) => (self as unknown as Worker).postMessage(message, moved);

// unpack
// Sends the files of an archive one by one, so none is held here longer than it takes.
async function unpack(packed: ArrayBuffer): Promise<void> {
    const module = await libarchive({ wasmBinary, print: () => undefined, printErr: () => undefined });
    const call = {
        open: module.cwrap('archive_open', 'number', ['number', 'number', 'string', 'string']),
        next: module.cwrap('get_next_entry', 'number', ['number']),
        read: module.cwrap('get_filedata', 'number', ['number', 'number']),
        skip: module.cwrap('archive_read_data_skip', 'number', ['number']),
        size: module.cwrap('archive_entry_size', 'number', ['number']),
        name: module.cwrap('archive_entry_pathname', 'string', ['number']),
        kind: module.cwrap('archive_entry_filetype', 'number', ['number']),
        locked: module.cwrap('archive_entry_is_encrypted', 'number', ['number']),
        close: module.cwrap('archive_close', null, ['number'])
    };
    const start = module._malloc(packed.byteLength);
    module.HEAPU8.set(new Uint8Array(packed), start);
    const archive = call.open(start, packed.byteLength, null, 'en_US.UTF-8');
    let locked = false;
    let count = 0;
    for (let entry = call.next(archive); entry; entry = call.next(archive)) {
        count++;
        // A name in letters libarchive cannot write comes as none, and the pages keep the archive's order.
        const name = (call.name(entry) || String(count).padStart(6, '0') + '.jpg').replaceAll('\\', '/');
        const size = Number(call.size(entry));
        if (call.locked(entry)) locked = true;
        if (call.kind(entry) !== FILE || !WANTED.test(name) || !size || call.locked(entry)) {
            call.skip(archive);
            continue;
        }
        const from = call.read(archive, size);
        // A damaged page is left out, and the ones after it still come.
        if (from <= 0) continue;
        const bytes = module.HEAPU8.slice(from, from + size).buffer;
        module._free(from);
        post({ name, bytes }, [bytes]);
    }
    call.close(archive);
    post({ done: true, locked });
}

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
    unpack(event.data).catch(() => post({ done: true, locked: false }));
};
