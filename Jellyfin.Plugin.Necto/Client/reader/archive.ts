// archive.ts
// Reads the files in a zip, which EPUB and CBZ books are, without unpacking the ones that are not needed.

import { Reader, Uint8ArrayWriter, ZipReader, configure } from '@zip.js/zip.js';
import type { FileEntry } from '@zip.js/zip.js';
import type { Bytes, Source } from './source';
import { ReaderError } from './types';

// The page's security policy runs no script made on the fly, which is what a zip worker is.
configure({ useWebWorkers: false, chunkSize: 512 * 1024 });

export interface Archive {
    /** Every file's name, in the archive's order. */
    names: string[];
    bytes: (name: string) => Promise<Bytes | null>;
    text: (name: string) => Promise<string | null>;
    blob: (name: string, type?: string) => Promise<Blob | null>;
    size: (name: string) => number;
    /** Finds a file whose name differs in case or in how it is written. */
    find: (name: string) => string | null;
    close: () => void;
}

class SourceReader extends Reader<Source> {
    #source: Source;

    constructor(source: Source) {
        super(source);
        this.#source = source;
    }

    override async init() {
        await super.init?.();
        this.size = this.#source.size;
    }

    override readUint8Array(index: number, length: number) {
        return this.#source.read(index, Math.min(index + length, this.#source.size));
    }
}

// decode
// Reads bytes as text in UTF-8, or else in the encoding they name.
export function decode(bytes: Uint8Array): string {
    const start = String.fromCharCode(...bytes.subarray(0, 1024));
    const marked = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
    const named = /^(?:\xef\xbb\xbf)?\s*<\?xml[^>]*?encoding\s*=\s*["']([\w-]+)["']/i.exec(start)?.[1]
        || /<meta\b[^>]*?charset\s*=\s*["']?([\w-]+)/i.exec(start)?.[1];
    // What a file names is not always what it is written in, so UTF-8 that reads without a mistake wins.
    for (const way of [marked || 'utf-8', named, 'windows-1252']) {
        try {
            if (way) return new TextDecoder(way, { fatal: true }).decode(bytes);
        } catch {
            // The next way is tried.
        }
    }
    return new TextDecoder().decode(bytes);
}

// plain
// Writes a file's name in the one way that names of the same file share.
export const plain = (name: string) => {
    let text = name;
    try {
        text = decodeURIComponent(name);
    } catch {
        // A name may hold a percent sign of its own.
    }
    return text.normalize('NFC').replaceAll('\\', '/').replace(/^\.?\//, '').toLowerCase();
};

// openArchive
// Lists what a zip holds.
//
// Inputs
// source [Source]: The zip.
//
// Output
// [Promise<Archive>]: Its files.
export async function openArchive(source: Source): Promise<Archive> {
    const reader = new ZipReader(new SourceReader(source), { useWebWorkers: false });
    let entries: FileEntry[];
    try {
        entries = (await reader.getEntries()).filter((entry): entry is FileEntry => !entry.directory);
    } catch (error) {
        if (typeof (error as { status?: unknown }).status === 'number' || (error as Error).name === 'AxiosError') throw error;
        throw new ReaderError('damaged', error);
    }
    // Windows writes some archives with the wrong slash.
    const byName = new Map(entries.map(entry => [entry.filename.replaceAll('\\', '/'), entry]));
    const byPlain = new Map([...byName.keys()].map(name => [plain(name), name]));
    const find = (name: string) => (byName.has(name) ? name : byPlain.get(plain(name)) ?? null);
    const entryOf = (name: string) => byName.get(find(name) ?? '');
    const bytes = async (name: string) => {
        const entry = entryOf(name);
        if (!entry) return null;
        if (entry.encrypted) throw new ReaderError('protected');
        return new Uint8Array(await entry.getData(new Uint8ArrayWriter())) as Bytes;
    };
    return {
        names: [...byName.keys()],
        bytes,
        text: async name => {
            const found = await bytes(name);
            return found && decode(found);
        },
        blob: async (name, type) => {
            const found = await bytes(name);
            return found && new Blob([found], { type: type || '' });
        },
        size: name => entryOf(name)?.uncompressedSize ?? 0,
        find,
        close: () => { reader.close().catch(() => undefined); }
    };
}
