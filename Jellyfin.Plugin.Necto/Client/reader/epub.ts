// epub.ts
// Opens an EPUB with foliate-js: flowing text in its own element, and a book with a fixed layout as pages.

import { EPUB } from 'foliate-js/epub.js';
import type { Section, TocItem } from 'foliate-js/epub.js';
import type { Archive } from './archive';
import { plain } from './archive';
import { typeOf } from './images';
import { ReaderError, WHOLE_TICKS } from './types';
import type { Book, Entry, Leaf, PagesBook, TextBook } from './types';

const CONTAINER = 'META-INF/container.xml';
const ENCRYPTION = 'META-INF/encryption.xml';
// Fonts scrambled in these ways open without a key.
const OPEN_WAYS = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'];
// The names XML knows by itself.
const XML_NAMES = ['amp', 'lt', 'gt', 'quot', 'apos'];
const XHTML = 'application/xhtml+xml';
const PAGE_FILE = /\.x?html?$/i;
// The bytes of a chapter that foliate-js shows in parts.
const LONG = 512 * 1024;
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

// mendPackage
// Puts every page a package lists in its reading order, when it names none.
export function mendPackage(text: string): string {
    if (/<(?:\w+:)?itemref\b/i.test(text)) return text;
    const pages = [...text.matchAll(/<((?:\w+:)?)item\b[^>]*>/gi)].flatMap(([item, prefix]) => {
        const read = (name: string) => new RegExp('\\s' + name + '\\s*=\\s*["\']([^"\']+)["\']', 'i').exec(item)?.[1] || '';
        return read('id') && PAGE_FILE.test(read('href')) && !/\bnav\b/.test(read('properties')) ? ['<' + prefix + 'itemref idref="' + read('id') + '"/>'] : [];
    });
    if (!pages.length) return text;
    const bare = text.replace(/<(?:\w+:)?spine\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?spine\s*>)/gi, '');
    return bare.replace(/<\/((?:\w+:)?)manifest\s*>/i, (end, prefix: string) => end + '<' + prefix + 'spine>' + pages.join('') + '</' + prefix + 'spine>');
}

// mendLinks
// Points the addresses in a page or a stylesheet at the files they mean, when they are written in another case than the file is.
//
// Inputs
// text [string]: The page or the stylesheet.
// base [string]: Its own name in the archive.
// known [Map]: Every file the book has, from its plain name to the one it goes by.
//
// Output
// [string]: The text, where only the addresses that led nowhere have changed.
export function mendLinks(text: string, base: string, known: Map<string, string>): string {
    const names = new Set(known.values());
    const mend = (written: string) => {
        const address = written.replaceAll('&amp;', '&').trim();
        if (!address || /^(#|\/\/|[\w+.-]+:)/.test(address)) return written;
        const [path = '', hash] = address.split('#');
        try {
            const named = decodeURI(new URL(path, 'https://book.invalid/' + encodeURI(base)).pathname.slice(1));
            const found = !names.has(named) && known.get(plain(named));
            return found ? '/' + encodeURI(found).replaceAll('&', '&amp;') + (hash === undefined ? '' : '#' + hash) : written;
        } catch {
            return written;
        }
    };
    return text
        .replace(/(\s(?:src|href|xlink:href|poster|data)\s*=\s*)(["'])(.*?)\2/gi, (_, name: string, quote: string, address: string) => name + quote + mend(address) + quote)
        .replace(/(url\(\s*["']?)([^'")]+?)(["']?\s*\))/gi, (_, open: string, address: string, end: string) => open + mend(address) + end);
}

// onePicture
// Leaves a picture that comes in several sizes the one every reader takes. Safari loses the others inside a book.
export function onePicture(page: string): string {
    return page
        .replace(/<source\b[^>]*\ssrcset\b[^>]*?(?:\/>|>(?:\s*<\/source\s*>)?)/gi, '')
        .replace(/<img\b[^>]*>/gi, picture => (/\ssrc\s*=/i.test(picture) ? picture.replace(/\s(?:srcset|sizes)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '') : picture));
}

// mendManifest
// Gives every file its right kind, and lists the pictures, fonts, and stylesheets a package forgot.
function mendManifest(book: EPUB, archive: Archive): Map<string, string> {
    const { manifest } = book.resources;
    const kindOf = (name: string) => typeOf(name) || (/\.css$/i.test(name) ? 'text/css' : /\.(ttf|otf|woff2?)$/i.test(name) ? 'font/' + name.split('.').at(-1)?.toLowerCase() : null);
    for (const item of manifest) {
        if (PAGE_FILE.test(item.href) && !/html/.test(item.mediaType || '')) item.mediaType = XHTML;
        else if (!/html/.test(item.mediaType || '')) item.mediaType = kindOf(item.href) || item.mediaType;
    }
    const known = new Map(manifest.map(item => [plain(item.href), item.href]));
    for (const name of archive.names) {
        const mediaType = kindOf(name);
        if (!mediaType || known.has(plain(name))) continue;
        // These two signs would end the address.
        const href = name.replace(/[#?]/g, encodeURIComponent);
        manifest.push({ id: 'unlisted-' + manifest.length, href, mediaType });
        known.set(plain(name), href);
    }
    return known;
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
export async function openEpub(archive: Archive, unread = ''): Promise<Book> {
    if (await isProtected(archive)) throw new ReaderError('protected');
    let known: Map<string, string> | null = null;
    const book = new EPUB({
        entries: archive.names.map(filename => ({ filename })),
        loadText: async name => {
            if (name === CONTAINER) return readContainer(archive);
            const text = await archive.text(name);
            if (!text) return text;
            if (/\.opf$/i.test(name)) return mendPackage(spellOut(text));
            if (!/\.(ncx|x?html?|xml|css|svg)$/i.test(name)) return text;
            const spelled = /\.(css|svg)$/i.test(name) ? text : onePicture(spellOut(text));
            return book.resources ? mendLinks(spelled, name, known ??= mendManifest(book, archive)) : spelled;
        },
        loadBlob: (name, type) => archive.blob(name, type),
        getSize: name => archive.size(name),
        // The browser's own way is missing on a page served without https.
        ...crypto.subtle ? {} : { sha1: async () => new Uint8Array(20) }
    });
    try {
        await book.init();
        known ??= mendManifest(book, archive);
        // The text is UTF-8 by now, whatever a page says of itself.
        book.transformTarget?.addEventListener('data', event => {
            const { detail } = event as CustomEvent<{ type: string }>;
            if (/html|svg/.test(detail.type)) detail.type += ';charset=utf-8';
        });
        // A file the package names and the archive lost, or one with nothing in it, would stop the book, so its page is passed over.
        book.sections = book.sections.filter(section => archive.size(section.id) > 0);
        if (!book.sections.length) throw new Error('The book has no text.');
    } catch (error) {
        if (typeof (error as { status?: unknown }).status === 'number' || (error as Error).name === 'AxiosError') throw error;
        throw error instanceof ReaderError ? error : new ReaderError('damaged', error);
    }
    const close = () => {
        book.destroy();
        archive.close();
    };
    return book.rendition?.layout === 'pre-paginated' ? fixedBook(book, close) : textBook(book, close, unread);
}

// scalable
// Writes the letter sizes of a stylesheet as shares of the page's own, which the reader changes, and shares of the screen in pixels.
// A chapter stands in a frame as long as its text, so one with a part as tall as its frame would grow without end.
export function scalable(css: string): string {
    return css.replace(/(font-size\s*:\s*)([\d.]+)(px|pt)/gi, (_, name: string, size: string, unit: string) => name + Number(size) / (unit.toLowerCase() === 'px' ? 16 : 12) + 'rem')
        .replace(/(\d*\.?\d+)[sld]?v([wh])\b/gi, (_, share: string, side: string) => Number(share) / 100 * (side.toLowerCase() === 'w' ? innerWidth : innerHeight) + 'px');
}

// scalableIn
// Does the same for the styles a page carries in itself.
export function scalableIn(page: string): string {
    return page.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>|\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi, scalable);
}

// whole
// Gives a page the head and the body a book left out, which the reader's own style needs.
export function whole(page: string): string {
    const bodied = /<(?:\w+:)?body\b/i.test(page) ? page : page.replace(/(<html\b[^>]*>)([\s\S]*)(<\/html\s*>)/i, '$1<body>$2</body>$3');
    return /<(?:\w+:)?head\b/i.test(bodied) ? bodied : bodied.replace(/<html\b[^>]*[^/]>|<html>/i, '$&<head><title></title></head>');
}

// pageAround
// Writes a page that holds one thing, such as a drawing that is a page of its own.
const pageAround = (inside: string) => '<html xmlns="http://www.w3.org/1999/xhtml"><head><title></title><style>body { margin: 0; text-align: center; }</style></head><body>' + inside + '</body></html>';

// quiet
// Takes the scripts out of a page.
export function quiet(page: string): string {
    return page.replace(/<((?:\w+:)?script)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi, '');
}

// textBook
// A book of flowing text.
function textBook(book: EPUB, close: () => void, unread: string): TextBook {
    const own = new Map(book.sections.map(section => [section.id, '']));
    const made: string[] = [];
    // A page written as an address, which the book lets go of when it closes.
    const addressOf = (data: Blob) => {
        const address = URL.createObjectURL(data);
        made.push(address);
        return address;
    };
    // dress
    // Changes a file on its way to the screen. A book's own scripts never run, and letters sized in pixels or points follow the reader's text size.
    const dress = (detail: { type: string; name: string; data: unknown }) => {
        const then = <T>(change: (data: T) => unknown) => { detail.data = Promise.resolve(detail.data as T).then(change); };
        const { type } = detail;
        if (type === 'text/css') then(scalable);
        else if (/svg/.test(type)) then(quiet);
        else if (/html/.test(type)) then((page: string) => whole(scalableIn(quiet(page))));
        // Only a page with a body has a layout, so a picture that is a page gets one.
        const alone = own.has(detail.name) && /^image\//.test(type);
        if (alone && /svg/.test(type)) then((drawing: string) => pageAround(drawing.replace(/^[\s\S]*?(?=<(?:\w+:)?svg\b)/i, '')));
        else if (alone) then((picture: Blob) => pageAround('<img alt="" src="' + addressOf(picture) + '"/>'));
        if (alone) detail.type = XHTML + ';charset=utf-8';
    };
    const sorry = pageAround('<p>' + unread.replace(/[<&]/g, sign => (sign === '<' ? '&lt;' : '&amp;')) + '</p>');
    for (const section of book.sections) {
        const { load, loadContent } = section;
        // The reader would stand still at a chapter that does not load, so a page says so instead.
        section.load = async () => await load().catch(() => null) || addressOf(new Blob([sorry], { type: XHTML }));
        // Only a chapter shown in parts is read as text. Read that way, a page loses the strict rules it was written by.
        if (loadContent && section.size > LONG) section.loadContent = () => loadContent().catch(() => sorry);
        else delete section.loadContent;
    }
    let view: (HTMLElement & { open: (book: EPUB) => Promise<void>; close: () => void }) | null = null;
    return {
        kind: 'text', format: 'epub', rightToLeft: book.dir === 'rtl',
        sizes: book.sections.map(section => (section.linear !== 'no' && section.size > 0 ? section.size : 0)),
        contents: async () => flatten(book.toc, book),
        open: async () => {
            await import('foliate-js/view.js');
            view = document.createElement('foliate-view') as NonNullable<typeof view>;
            book.transformTarget?.addEventListener('data', event => dress((event as CustomEvent).detail));
            await view.open(book);
            return view;
        },
        close: () => {
            try {
                view?.close();
            } catch {
                // A chapter that is still being laid out has nothing to let go of.
            }
            made.forEach(address => URL.revokeObjectURL(address));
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
// Reads the size a page was drawn to, from its own notes, its drawing, or the book. One that names none has it measured.
async function sizeOf(book: EPUB, doc: Document, address: string): Promise<[number, number]> {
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
    return pair(shared?.['width'], shared?.['height']) || (inner && pair(inner[2], inner[3])) || measure(address);
}

// measure
// Lays a page out of sight to see how large it is: as its only picture, or as long as its text runs.
async function measure(address: string): Promise<[number, number]> {
    const frame = pageFrame(FIXED_WIDTH, FIXED_HEIGHT);
    frame.style.visibility = 'hidden';
    const loaded = new Promise<void>(resolve => { frame.onload = () => resolve(); });
    frame.src = address;
    document.body.append(frame);
    await loaded;
    const page = frame.contentDocument;
    const pictures = page?.images;
    const only = pictures?.length === 1 && !page?.body.textContent?.trim() ? pictures[0] : null;
    // A little room under the picture, where a line of text would stand, is not part of it.
    const size: [number, number] = only?.naturalWidth
        ? [only.offsetLeft + only.offsetWidth, only.offsetTop + only.offsetHeight]
        : [Math.max(page?.documentElement.scrollWidth || 0, FIXED_WIDTH), Math.max(page?.documentElement.scrollHeight || 0, FIXED_HEIGHT)];
    frame.remove();
    return size;
}

// pageFrame
// Makes the frame a page is shown in. A book's own scripts never run.
function pageFrame(width: number, height: number): HTMLIFrameElement {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('scrolling', 'no');
    frame.tabIndex = -1;
    Object.assign(frame.style, { width: width + 'px', height: height + 'px', border: '0', transformOrigin: '0 0', pointerEvents: 'none', position: 'absolute', inset: '0 auto auto 0', background: '#fff' });
    return frame;
}

// fixedLeaf
// One page of a book with a fixed layout, drawn at its own size and scaled to fit.
async function fixedLeaf(book: EPUB, section: Section, pageOf: (href: string) => number | null): Promise<Leaf> {
    const [address, source] = await Promise.all([section.load(), section.createDocument()]);
    const [width, height] = await sizeOf(book, source, address);
    const frame = pageFrame(width, height);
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
