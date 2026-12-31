// necto_app_shelf.js
// Finds a book to read: its file, downloaded first, and the place the reader left it at, from the server or from this device.

import { HttpError, bus, readJson, server, session } from './core.js?v={{VERSION}}';
import { blobOf, canKeep, fetchNow, percentOf, readJob, saved, withMark } from './downloads.js?v={{VERSION}}';
import { bookAfter } from './leaves.js?v={{VERSION}}';
import { imageOf } from './query.js?v={{VERSION}}';

const MOST_PLACES = 300;
// How long the server may take to say where the reader was, once the book is on the device.
const PATIENCE = 4000;

// The page's own files that only a book needs, read the first time one is opened.
const LAZY = ['engine.js', 'pdf.js', 'pdfworker.js', 'pdfdata.zip', 'unpack.js'].map(name => new URL(name + '?v={{VERSION}}', document.baseURI).href);
const [ENGINE, PDF, PDF_WORKER, PDF_DATA, UNPACKER] = LAZY;

// keepReader
// Reads the files a book is opened with, so a downloaded one opens without the server.
export const keepReader = () => Promise.allSettled(LAZY.map(address => fetch(address)));

// openEngine
// Reads the reader's engine.
export const openEngine = () => import(ENGINE);

// openFile
// Opens a book's file.
//
// Inputs
// engine [object]: The reader's engine.
// source [object]: The file, as findBook answers it.
// options [object]: unread, for a chapter that cannot be read, and password, which asks for one.
//
// Output
// [Promise<object>]: The book.
export const openFile = (engine, source, options) => engine.openBook(source, { pdf: () => import(PDF), pdfWorker: PDF_WORKER, pdfData: async () => (await fetch(PDF_DATA)).blob(), unpacker: UNPACKER, ...options });

const placesKey = () => 'necto_apps_reading_' + session.userId;
export const clearReading = () => localStorage.removeItem(placesKey());

// ownPlace
// Reads what this device knows of a book.
export const ownPlace = id => (readJson(placesKey()) || {})[id];

// keepPlace
// Keeps what only this device knows of a book: the exact line, and the way its pages turn. The oldest give way.
export function keepPlace(id, place) {
    const all = { ...readJson(placesKey()) };
    const own = { ...all[id], ...place };
    delete all[id];
    localStorage.setItem(placesKey(), JSON.stringify(Object.fromEntries([...Object.entries(all), [id, own]].slice(-MOST_PLACES))));
}

// findBook
// Reads a book's item and its file. The book is downloaded first, and read from the device from then on.
//
// Inputs
// id [string]: The book.
// engine [object]: The reader's engine.
// onMove [function]: Takes how much of the book is here, in percent.
//
// Output
// [Promise<object>]: item, source, and whether the server answered, so its place is the latest there is.
export async function findBook(id, engine, onMove) {
    const { item, asked } = await askPlace(id, saved.get(id)?.complete);
    let kept = saved.get(id)?.complete ? await blobOf(id) : null;
    // A file that came back empty was cleared by the browser, and is downloaded again.
    if (!kept?.size && asked && canKeep()) {
        const show = () => { const record = saved.get(id); if (record) onMove(percentOf(record)); };
        bus.addEventListener('downloads', show);
        keepReader();
        kept = await fetchNow(readJob(item, imageOf(item, 'poster'))).then(() => blobOf(id), () => null);
        bus.removeEventListener('downloads', show);
    }
    // An account that may not download, or a device without room, reads from the server.
    return { item, asked, source: kept?.size ? engine.fromBlob(kept) : await engine.fromServer((start, end) => server.readFile(id, start, end)) };
}

// nextBook
// Finds the book after this one in its series, or else in its folder.
export async function nextBook(item) {
    if (!item.SeriesName && !item.ParentId) return null;
    const { Items } = await server.items({ parentId: item.ParentId, includeItemTypes: ['Book'], sortBy: ['SortName'], enableImages: false });
    return bookAfter(item, Items);
}

// askPlace
// Asks the server for a book and the place in it. Without the server, a downloaded book has its own copy of both.
export async function askPlace(id, here) {
    try {
        const waited = here && new Promise((_, reject) => { setTimeout(() => reject(new Error('The server is slow.')), PATIENCE); });
        const item = await Promise.race([server.item(id), waited].filter(Boolean));
        return { item: withMark(item), asked: true };
    } catch (error) {
        const record = saved.get(id);
        if (!here || !record || error instanceof HttpError) throw error;
        return { item: withMark(record.item), asked: false };
    }
}
