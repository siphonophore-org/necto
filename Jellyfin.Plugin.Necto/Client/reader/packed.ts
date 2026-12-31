// packed.ts
// Reads a comic that is no zip: a CBR, a CB7, or a CBT. Its pages follow from one another in the file, so all of it is unpacked once.

import type { Archive } from './archive';
import { decode, plain } from './archive';
import type { Bytes, Source } from './source';
import { ReaderError } from './types';
import type { Unpacked } from './unpack.worker';

// isPacked
// Tells a RAR, a 7-Zip, and a TAR from its first bytes.
export function isPacked(bytes: Uint8Array): boolean {
    const text = String.fromCharCode(...bytes.subarray(0, 265));
    return text.startsWith('Rar!\x1a\x07') || text.startsWith('7z\xbc\xaf\x27\x1c') || text.slice(257, 262) === 'ustar';
}

// heldArchive
// Answers for files that are already unpacked, the way a zip does.
export function heldArchive(files: Map<string, Blob>): Archive {
    const byPlain = new Map([...files.keys()].map(name => [plain(name), name]));
    const find = (name: string) => (files.has(name) ? name : byPlain.get(plain(name)) ?? null);
    const fileOf = (name: string) => files.get(find(name) ?? '');
    const bytes = async (name: string) => {
        const file = fileOf(name);
        return file ? new Uint8Array(await file.arrayBuffer()) as Bytes : null;
    };
    return {
        names: [...files.keys()],
        bytes,
        text: async name => {
            const found = await bytes(name);
            return found && decode(found);
        },
        blob: async (name, type) => fileOf(name)?.slice(0, undefined, type || '') ?? null,
        size: name => fileOf(name)?.size ?? 0,
        find,
        close: () => files.clear()
    };
}

// openPacked
// Unpacks a comic beside the page.
//
// Inputs
// source [Source]: The file.
// address [string]: Where the unpacker is.
//
// Output
// [Promise<Archive>]: Its files. The browser keeps them out of memory where it can.
export async function openPacked(source: Source, address: string): Promise<Archive> {
    const packed = await source.read(0, source.size);
    const worker = new Worker(address, { type: 'module' });
    const files = new Map<string, Blob>();
    try {
        const locked = await new Promise<boolean>((resolve, reject) => {
            worker.onmessage = ({ data }: MessageEvent<Unpacked>) => {
                if ('done' in data) resolve(data.locked);
                else files.set(data.name, new Blob([data.bytes]));
            };
            worker.onerror = event => reject(new ReaderError('damaged', event.message));
            // The bytes may be a part of a longer piece, and only a whole one can be handed over.
            const own = packed.byteLength === packed.buffer.byteLength ? packed.buffer : packed.slice().buffer;
            worker.postMessage(own, [own]);
        });
        if (!files.size) throw new ReaderError(locked ? 'protected' : 'damaged');
    } finally {
        worker.terminate();
    }
    return heldArchive(files);
}
