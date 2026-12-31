// epub.ts
// Opens an EPUB with foliate-js: flowing text in its own element, and a book with a fixed layout as pages.

import { EPUB } from 'foliate-js/epub.js';
import type { Section, TocItem } from 'foliate-js/epub.js';
import type { Archive } from './archive';
import { ReaderError, WHOLE_TICKS } from './types';
import type { Book, Entry, Leaf, PagesBook, TextBook } from './types';

const CONTAINER = 'META-INF/container.xml';
const ENCRYPTION = 'META-INF/encryption.xml';
// Fonts scrambled in these ways open without a key.
const OPEN_WAYS = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'];
// The names XML knows by itself.
const XML_NAMES = ['amp', 'lt', 'gt', 'quot', 'apos'];
const FIXED_WIDTH = 1000;
const FIXED_HEIGHT = 1400;

// isEpub
// Tells whether an archive is an EPUB, even one that lost its container.
export function isEpub(archive: Archive): boolean {
    return !!archive.find(CONTAINER) || archive.names.some(name => /\.opf$/i.test(name));
}

// spellOut
// Writes the names HTML has for signs, such as &nbsp;, as the signs, since XML knows none of them.
export function spellOut(text: string): string {
    const box = document.createElement('textarea');
    return text.replace(/&([a-z][a-z0-9]*);/gi, (whole, name: string) => {
        if (XML_NAMES.includes(name)) return whole;
        box.innerHTML = whole;
        return box.value === whole ? '' : box.value;
    });
}

// containerOf
// Writes the container a book lost, or one whose package it names in a way no reader takes.
function containerOf(path: string): string {
    const safe = path.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    return '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="' + safe + '" media-type="application/oebps-package+xml"/></rootfiles></container>';
}

// readContainer
// Reads a book's container, and mends one that points nowhere.
async function readContainer(archive: Archive): Promise<string | null> {
    const text = await archive.text(CONTAINER);
    const paths = text ? [...text.matchAll(/full-path\s*=\s*["']([^"']+)["']/gi)].map(found => found[1] as string) : [];
    const named = paths.find(path => /\.opf$/i.test(path) && archive.find(path)) || paths.find(path => archive.find(path));
    const path = (named && archive.find(named)) || archive.names.find(name => /\.opf$/i.test(name));
    return path ? containerOf(path) : text;
}

// isProtected
// Tells whether the book's text is locked for a store's own reader. Scrambled fonts are not a lock.
async function isProtected(archive: Archive): Promise<boolean> {
    if (archive.find('META-INF/sinf.xml')) return true;
    const text = await archive.text(ENCRYPTION).catch(() => null);
    if (!text) return false;
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    return [...doc.getElementsByTagNameNS('*', 'EncryptedData')].some(data => {
        const way = data.getElementsByTagNameNS('*', 'EncryptionMethod')[0]?.getAttribute('Algorithm') || '';
        const file = data.getElementsByTagNameNS('*', 'CipherReference')[0]?.getAttribute('URI') || '';
        return !OPEN_WAYS.includes(way) && /\.(x?html?|xml|css|opf|ncx)$/i.test(file);
    });
}

// flatten
// Lists a table of contents with how deep each entry stands.
function flatten(items: TocItem[] | null | undefined, book: EPUB, depth = 0): Entry[] {
    return (items || []).flatMap(item => {
        const page = item.href ? indexOf(book, item.href) : null;
        const own = item.label?.trim() ? [{ name: item.label.trim(), depth, page, ...item.href ? { href: item.href } : {} }] : [];
        return [...own, ...flatten(item.subitems, book, depth + own.length)];
    });
}

// indexOf
// Finds the file an address in the book opens, or null.
function indexOf(book: EPUB, href: string): number | null {
    try {
        const found = book.resolveHref(href)?.index ?? -1;
        return found < 0 ? null : found;
    } catch {
        return null;
    }
}

// openEpub
// Opens an EPUB.
export async function openEpub(archive: Archive): Promise<Book> {
    if (await isProtected(archive)) throw new ReaderError('protected');
    const book = new EPUB({
        loadText: async name => {
            if (name === CONTAINER) return readContainer(archive);
            const text = await archive.text(name);
            return text && /\.(opf|ncx|x?html?|xml)$/i.test(name) ? spellOut(text) : text;
        },
        loadBlob: (name, type) => archive.blob(name, type),
        getSize: name => archive.size(name),
        // The browser's own way is missing on a page served without https.
        ...crypto.subtle ? {} : { sha1: async () => new Uint8Array(20) }
    });
    try {
        await book.init();
        // A file the package names and the archive lost would stop the book, so its page is passed over.
        book.sections = book.sections.filter(section => archive.find(section.id));
        if (!book.sections.length) throw new Error('The book has no text.');
    } catch (error) {
        if (typeof (error as { status?: unknown }).status === 'number' || (error as Error).name === 'AxiosError') throw error;
        throw error instanceof ReaderError ? error : new ReaderError('damaged', error);
    }
    const close = () => {
        book.destroy();
        archive.close();
    };
    return book.rendition?.layout === 'pre-paginated' ? fixedBook(book, close) : textBook(book, close);
}

// scalable
// Writes the letter sizes of a stylesheet as shares of the page's own, which the reader changes.
export function scalable(css: string): string {
    return css.replace(/(font-size\s*:\s*)([\d.]+)(px|pt)/gi, (_, name: string, size: string, unit: string) => name + Number(size) / (unit.toLowerCase() === 'px' ? 16 : 12) + 'rem');
}

// quiet
// Takes the scripts out of a page.
export function quiet(page: string): string {
    return page.replace(/<((?:\w+:)?script)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi, '');
}

// textBook
// A book of flowing text.
function textBook(book: EPUB, close: () => void): TextBook {
    let view: (HTMLElement & { open: (book: EPUB) => Promise<void>; close: () => void }) | null = null;
    return {
        kind: 'text', format: 'epub', rightToLeft: book.dir === 'rtl',
        sizes: book.sections.map(section => (section.linear !== 'no' && section.size > 0 ? section.size : 0)),
        contents: async () => flatten(book.toc, book),
        open: async () => {
            await import('foliate-js/view.js');
            view = document.createElement('foliate-view') as NonNullable<typeof view>;
            // Letters sized in pixels or points follow the reader's text size too, and a book's own scripts never run.
            (book as EPUB & { transformTarget?: EventTarget }).transformTarget?.addEventListener('data', event => {
                const { detail } = event as CustomEvent<{ type: string; data: string | Promise<string> }>;
                if (detail.type === 'text/css') detail.data = Promise.resolve(detail.data).then(scalable);
                else if (/html|svg/.test(detail.type)) detail.data = Promise.resolve(detail.data).then(quiet);
            });
            await view.open(book);
            return view;
        },
        close: () => {
            try {
                view?.close();
            } catch {
                // A chapter that is still being laid out has nothing to let go of.
            }
            close();
        }
    };
}

// ---- Fixed layout

// fixedBook
// A book whose pages were drawn to a size, such as a picture book.
function fixedBook(book: EPUB, close: () => void): PagesBook {
    const pages = book.sections.filter(section => section.linear !== 'no');
    const sections = pages.length ? pages : book.sections;
    const pageOf = (index: number | null) => {
        const page = index === null ? -1 : sections.indexOf(book.sections[index] as Section);
        return page < 0 ? null : page;
    };
    // The first page names the side it stands on, and a cover on its own takes the second.
    const second = book.dir === 'rtl' ? 'left' : 'right';
    const pairsFrom = sections[0]?.pageSpread && sections[0].pageSpread !== second && sections[0].pageSpread !== 'center' ? 0 : 1;
    return {
        kind: 'pages', format: 'epub', count: sections.length, rightToLeft: book.dir === 'rtl', pairsFrom,
        alone: page => sections[page]?.pageSpread === 'center',
        leaf: page => fixedLeaf(book, sections[page] as Section, href => pageOf(indexOf(book, href))),
        ticksOf: page => Math.round(page / sections.length * WHOLE_TICKS),
        pageAt: ticks => Math.min(Math.round(ticks / WHOLE_TICKS * sections.length), sections.length - 1),
        contents: async () => flatten(book.toc, book).map(entry => ({ ...entry, page: pageOf(entry.page) })),
        close
    };
}

// sizeOf
// Reads the size a page was drawn to, from its own notes, its drawing, its picture, or the book.
async function sizeOf(book: EPUB, doc: Document): Promise<[number, number]> {
    const pair = (width: unknown, height: unknown): [number, number] | null => {
        const [w, h] = [parseFloat(String(width)), parseFloat(String(height))];
        return w > 0 && h > 0 ? [w, h] : null;
    };
    const note = doc.querySelector('meta[name="viewport" i]')?.getAttribute('content') || '';
    const read = (name: string) => new RegExp(name + '\\s*[=:]\\s*([\\d.]+)', 'i').exec(note)?.[1];
    const drawing = doc.documentElement.localName === 'svg' ? doc.documentElement : null;
    const box = drawing?.getAttribute('viewBox')?.trim().split(/[\s,]+/);
    const own = pair(read('width'), read('height')) || (box && pair(box[2], box[3])) || (drawing && pair(drawing.getAttribute('width'), drawing.getAttribute('height')));
    if (own) return own;
    const shared = book.rendition?.viewport;
    const inner = doc.querySelector('svg[viewBox]')?.getAttribute('viewBox')?.trim().split(/[\s,]+/);
    return pair(shared?.['width'], shared?.['height']) || (inner && pair(inner[2], inner[3])) || [FIXED_WIDTH, FIXED_HEIGHT];
}

// fixedLeaf
// One page of a book with a fixed layout, drawn at its own size and scaled to fit.
async function fixedLeaf(book: EPUB, section: Section, pageOf: (href: string) => number | null): Promise<Leaf> {
    const [address, source] = await Promise.all([section.load(), section.createDocument()]);
    const [width, height] = await sizeOf(book, source);
    const frame = document.createElement('iframe');
    // A book's own scripts never run.
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('scrolling', 'no');
    frame.tabIndex = -1;
    Object.assign(frame.style, { width: width + 'px', height: height + 'px', border: '0', transformOrigin: '0 0', pointerEvents: 'none', position: 'absolute', inset: '0 auto auto 0', background: '#fff' });
    return {
        width,
        height,
        draw: async (host, wide) => {
            frame.style.transform = 'scale(' + wide / width + ')';
            if (frame.parentNode === host) return;
            const loaded = new Promise<void>(resolve => { frame.onload = () => resolve(); });
            frame.src = address;
            host.replaceChildren(frame);
            await loaded;
        },
        linkAt: (x, y) => {
            const link = frame.contentDocument?.elementFromPoint(x * width, y * height)?.closest('a');
            const href = link?.getAttribute('href') || link?.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
            if (!href) return null;
            if (book.isExternal(href)) return { url: href };
            const page = pageOf(section.resolveHref(href));
            return page === null ? null : { page };
        },
        close: () => {
            frame.remove();
            section.unload();
        }
    };
}
