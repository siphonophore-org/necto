// pdf.ts
// Opens a PDF with pdf.js. It is a bundle of its own, so a book in another format never loads it.

import { AnnotationMode, GlobalWorkerOptions, PDFDataRangeTransport, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/types/src/display/api';
import type { Source } from './source';
import { PAGE_TICKS } from './types';
import type { Entry, Leaf, Link, PagesBook } from './types';

// A phone draws no canvas larger than this.
const MOST_PIXELS = 16 * 1024 * 1024;
const CHUNK = 256 * 1024;

export interface PdfOptions {
    source: Source;
    /** The address of pdf.js's worker. */
    worker: string;
    /** Reads one of the files pdf.js needs for some documents: a font, a character map, or a decoder. */
    data: (kind: string, name: string) => Promise<Uint8Array>;
    /** Asks the reader for the password, which is null when they give up. wrong tells that the last one was. */
    password: (wrong: boolean) => Promise<string | null>;
}

/** Why pdf.js did not open a document. */
export type PdfProblem = 'password' | 'damaged';

interface Outline {
    title: string;
    dest: string | unknown[] | null;
    items: Outline[];
}

// openPdf
// Opens a PDF.
//
// Inputs
// options [PdfOptions]: The file, and what pdf.js needs from the page.
//
// Output
// [Promise<PagesBook>]: The book, or the reason it does not open.
export async function openPdf({ source, worker, data, password }: PdfOptions): Promise<PagesBook | { problem: PdfProblem; cause?: unknown }> {
    GlobalWorkerOptions.workerSrc = worker;

    class Range extends PDFDataRangeTransport {
        override requestDataRange(begin: number, end: number) {
            source.read(begin, end).then(
                bytes => this.onDataRange(begin, bytes.slice()),
                // pdf.js has no word for a part that never comes, so the document is let go and the page says why.
                error => { failure ??= error; task.destroy(); });
        }
    }

    class Data {
        fetch({ kind, filename }: { kind: string; filename: string }) {
            return data(kind, filename);
        }
    }

    let failure: unknown = null;
    let gaveUp = false;
    const small = source.size <= CHUNK * 4;
    const task = getDocument({
        ...small ? { data: (await source.read(0, source.size)).slice() } : { range: new Range(source.size, null) },
        rangeChunkSize: CHUNK, disableAutoFetch: true, disableStream: true,
        BinaryDataFactory: Data, useWorkerFetch: false, cMapUrl: 'cmaps/', cMapPacked: true, standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/', iccUrl: 'iccs/',
        enableXfa: false
    });
    // pdf.js leaves out what it passes from its types.
    (task as { onPassword: unknown }).onPassword = (answer: (password: string) => void, reason: number) => {
        password(reason === 2).then(given => {
            if (given === null) {
                gaveUp = true;
                task.destroy();
            } else answer(given);
        });
    };
    let pdf: PDFDocumentProxy;
    try {
        pdf = await task.promise;
    } catch (error) {
        if (gaveUp) return { problem: 'password' };
        if (failure) throw failure;
        return { problem: 'damaged', cause: error };
    }
    const [facing, wishes] = await Promise.all([pdf.getPageLayout().catch(() => ''), pdf.getViewerPreferences().catch(() => null)]);
    return {
        kind: 'pages', format: 'pdf', count: pdf.numPages, rightToLeft: wishes?.get('Direction') === 'R2L',
        pairsFrom: /Left$/.test(facing) ? 0 : 1,
        alone: () => false,
        leaf: async page => {
            try {
                return pdfLeaf(pdf, await pdf.getPage(page + 1), page);
            } catch (error) {
                throw failure ?? error;
            }
        },
        ticksOf: page => page * PAGE_TICKS,
        pageAt: ticks => Math.min(Math.round(ticks / PAGE_TICKS), pdf.numPages - 1),
        contents: async () => entriesOf(pdf, await pdf.getOutline() as Outline[] | null),
        close: () => { task.destroy(); }
    };
}

// pageOf
// Finds the page a place in the document is on, or null.
async function pageOf(pdf: PDFDocumentProxy, dest: string | unknown[] | null): Promise<number | null> {
    try {
        const place = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
        const ref = place?.[0];
        if (typeof ref === 'number') return ref >= 0 && ref < pdf.numPages ? ref : null;
        return ref ? await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]) : null;
    } catch {
        return null;
    }
}

// entriesOf
// Lists a document's outline with the page each entry opens.
async function entriesOf(pdf: PDFDocumentProxy, items: Outline[] | null, depth = 0): Promise<Entry[]> {
    const lists = await Promise.all((items || []).map(async item => [
        { name: item.title.trim(), depth, page: await pageOf(pdf, item.dest) }, ...await entriesOf(pdf, item.items, depth + 1)
    ]));
    return lists.flat().filter(entry => entry.name);
}

// namedPage
// Finds the page a link by name leads to, such as the next one, or null.
export function namedPage(name: string | undefined, page: number, count: number): number | null {
    const found = { NextPage: page + 1, PrevPage: page - 1, FirstPage: 0, LastPage: count - 1 }[name ?? ''] ?? -1;
    return found >= 0 && found < count ? found : null;
}

// pdfLeaf
// One page of a PDF, drawn as sharp as it is shown.
async function pdfLeaf(pdf: PDFDocumentProxy, page: PDFPageProxy, index: number): Promise<Leaf> {
    const whole = page.getViewport({ scale: 1 });
    const links: { box: number[]; to: Link }[] = [];
    // Links are not worth waiting for, and a broken one never stops its page.
    page.getAnnotations().then(async (notes: { subtype: string; rect: number[]; url?: string; action?: string; dest?: string | unknown[] }[]) => {
        for (const note of notes) {
            if (note.subtype !== 'Link') continue;
            const to = note.url ? null : namedPage(note.action, index, pdf.numPages) ?? await pageOf(pdf, note.dest ?? null);
            const [x1, y1, x2, y2] = note.rect as [number, number, number, number];
            const [left, top] = whole.convertToViewportPoint(x1, y1) as [number, number];
            const [right, bottom] = whole.convertToViewportPoint(x2, y2) as [number, number];
            const box = [Math.min(left, right) / whole.width, Math.min(top, bottom) / whole.height, Math.max(left, right) / whole.width, Math.max(top, bottom) / whole.height];
            if (note.url) links.push({ box, to: { url: note.url } });
            else if (to !== null) links.push({ box, to: { page: to } });
        }
    }).catch(() => undefined);
    let sharp = 0;
    return {
        width: whole.width,
        height: whole.height,
        draw: async (host, width, density, signal) => {
            const wanted = width / whole.width * density;
            const scale = Math.min(wanted, Math.sqrt(MOST_PIXELS / (whole.width * whole.height)));
            if (host.firstChild && !host.hasAttribute('data-old') && Math.abs(scale - sharp) / scale < 0.02) return;
            const canvas = document.createElement('canvas');
            const viewport = page.getViewport({ scale });
            canvas.width = Math.max(Math.floor(viewport.width), 1);
            canvas.height = Math.max(Math.floor(viewport.height), 1);
            const drawing = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE });
            const stop = () => drawing.cancel();
            signal.addEventListener('abort', stop);
            try {
                await drawing.promise;
            } finally {
                signal.removeEventListener('abort', stop);
            }
            signal.throwIfAborted();
            const before = host.firstChild;
            host.replaceChildren(canvas);
            host.removeAttribute('data-old');
            sharp = scale;
            // Safari gives a canvas's memory back only once it is empty.
            if (before instanceof HTMLCanvasElement) before.width = before.height = 0;
        },
        linkAt: (x, y) => links.find(({ box }) => x >= (box[0] as number) && y >= (box[1] as number) && x <= (box[2] as number) && y <= (box[3] as number))?.to ?? null,
        close: () => { page.cleanup(); }
    };
}
