// engine.ts
// Opens a book in the format its bytes are in, whatever its name says. The pages load it bundled as necto_app_engine.js, the first time a book is read.

import { decode, openArchive, plain } from './archive';
import type { Archive } from './archive';
import { openComic } from './comic';
import { isEpub, mendLinks, mendPackage, onePicture, openEpub, quiet, scalable, scalableIn, whole } from './epub';
import { isPacked, openPacked } from './packed';
import type { openPdf } from './pdf';
import { fromBlob, fromServer } from './source';
import type { Source } from './source';
import { bordersOf } from './trim';
import { ReaderError } from './types';
import type { Book } from './types';

export { bordersOf, decode, fromBlob, fromServer, mendLinks, mendPackage, onePicture, plain, quiet, ReaderError, scalable, scalableIn, whole };

export interface Loading {
    /** Loads the bundle that opens a PDF. */
    pdf: () => Promise<{ openPdf: typeof openPdf }>;
    /** The address of pdf.js's worker. */
    pdfWorker: string;
    /** Reads the archive with the files pdf.js needs for some documents. */
    pdfData: () => Promise<Blob>;
    /** Asks the reader for a password, which is null when they give up. */
    password: (wrong: boolean) => Promise<string | null>;
    /** The address of what unpacks a CBR, a CB7, or a CBT. */
    unpacker: string;
    /** What a chapter says that cannot be read. */
    unread?: string;
}

// Some programs write a few bytes before a book starts.
const HEAD = 1024;

// formatOf
// Tells a book's format from its first bytes.
export function formatOf(bytes: Uint8Array): 'pdf' | 'zip' | 'packed' | null {
    const text = String.fromCharCode(...bytes.subarray(0, HEAD));
    if (text.startsWith('PK\x03\x04') || text.startsWith('PK\x05\x06') || text.startsWith('PK00PK')) return 'zip';
    if (isPacked(bytes)) return 'packed';
    if (text.includes('%PDF-')) return 'pdf';
    return text.includes('PK\x03\x04') ? 'zip' : null;
}

let kept: Promise<Archive> | null = null;

// dataFrom
// Reads one of pdf.js's own files from the archive they come in, which is read once.
function dataFrom(read: () => Promise<Blob>) {
    return async (kind: string, name: string) => {
        kept ??= read().then(blob => openArchive(fromBlob(blob)));
        kept.catch(() => { kept = null; });
        const folder = { cMapUrl: 'cmaps/', standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/', iccUrl: 'iccs/' }[kind] ?? '';
        const found = await (await kept).bytes(folder + name);
        if (!found) throw new Error('pdf.js asked for ' + folder + name + ', which is not there.');
        return found;
    };
}

// openBook
// Opens a book.
//
// Inputs
// source [Source]: The book's file.
// loading [Loading]: What a PDF needs besides.
//
// Output
// [Promise<Book>]: The book, as pages or as flowing text.
export async function openBook(source: Source, loading: Loading): Promise<Book> {
    const format = formatOf(await source.read(0, HEAD));
    if (format === 'pdf') {
        const { openPdf } = await loading.pdf();
        const answer = await openPdf({ source, worker: loading.pdfWorker, data: dataFrom(loading.pdfData), password: loading.password });
        if ('problem' in answer) throw new ReaderError(answer.problem, answer.cause);
        return answer;
    }
    if (!format) throw new ReaderError('format');
    const archive = format === 'packed' ? await openPacked(source, loading.unpacker) : await openArchive(source);
    if (format === 'zip' && isEpub(archive)) return openEpub(archive, loading.unread);
    const comic = await openComic(archive);
    if (!comic) throw new ReaderError(archive.names.length ? 'format' : 'damaged');
    return comic;
}
