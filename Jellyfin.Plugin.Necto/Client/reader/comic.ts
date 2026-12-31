// comic.ts
// Opens a comic: an archive of pictures, one for each page.

import type { Archive } from './archive';
import { typeIn, typeOf } from './images';
import { trimOf } from './trim';
import { PAGE_TICKS } from './types';
import type { Entry, Leaf, PagesBook } from './types';

const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// inOrder
// Sorts files the way a reader counts, so page 2 comes before page 10 and a folder's pages stay together.
export function inOrder(names: string[]): string[] {
    const parts = new Map(names.map(name => [name, name.split('/')]));
    return [...names].sort((a, b) => {
        const [left, right] = [parts.get(a) as string[], parts.get(b) as string[]];
        for (let i = 0; i < Math.min(left.length, right.length); i++) {
            // A folder's own pictures come before the folders in it.
            const ends = Number(i < left.length - 1) - Number(i < right.length - 1);
            if (ends) return ends;
            const found = order.compare(left[i] as string, right[i] as string);
            if (found) return found;
        }
        return a < b ? -1 : 1;
    });
}

// pagesIn
// Lists the pictures of an archive that are pages, in order. What a Mac or a phone adds to an archive is not one.
export function pagesIn(names: string[]): string[] {
    return inOrder(names.filter(name => typeOf(name) && !/(^|\/)(__MACOSX\/|\.|Thumbs\.db)/i.test(name)));
}

// The kinds of picture Jellyfin's web client shows in a comic.
const SHOWN = /\.(jpe?g|jpe|jif|jfif|jfi|png|avif|gif|bmp|dib|tiff?|webp)$/i;
const fileName = (path: string) => path.split('/').at(-1) as string;

// placesIn
// Converts pages to the places Jellyfin keeps. Its web client sorts pictures by their bare names, so page 10 comes before page 2 there,
// and it counts pictures a Mac hid in the archive. The number that is kept is the one that opens the same picture in it.
//
// Inputs
// names [string[]]: Every file in the archive.
// pages [string[]]: The pages, in the order they are read here.
//
// Output
// [object]: ticksOf and pageAt, as a book has them.
export function placesIn(names: string[], pages: string[]): Pick<PagesBook, 'ticksOf' | 'pageAt'> {
    const there = names.filter(name => SHOWN.test(name)).sort((a, b) => (fileName(a) < fileName(b) ? -1 : fileName(a) > fileName(b) ? 1 : 0));
    const here = new Map(pages.map((name, page) => [name, page]));
    const spots = new Map(there.map((name, spot) => [name, spot]));
    return {
        ticksOf: page => (spots.get(pages[page] as string) ?? page) * PAGE_TICKS,
        pageAt: ticks => {
            const spot = Math.round(ticks / PAGE_TICKS);
            const found = there.slice(spot).find(name => here.has(name));
            return found === undefined ? Math.min(spot, pages.length - 1) : here.get(found) as number;
        }
    };
}

// readInfo
// Reads the notes some comics carry: which way it reads, and the pages that start a chapter.
async function readInfo(archive: Archive): Promise<{ rightToLeft: boolean; marks: Entry[] }> {
    const name = archive.names.find(entry => /(^|\/)ComicInfo\.xml$/i.test(entry));
    const text = name && await archive.text(name).catch(() => null);
    if (!text) return { rightToLeft: false, marks: [] };
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    const manga = doc.querySelector('Manga')?.textContent?.trim().toLowerCase();
    const marks = [...doc.querySelectorAll('Pages > Page[Bookmark]')]
        .map(page => ({ name: page.getAttribute('Bookmark') || '', depth: 0, page: Number(page.getAttribute('Image')) }))
        .filter(mark => mark.name && Number.isInteger(mark.page));
    return { rightToLeft: manga === 'yesandrighttoleft' || manga === 'righttoleft', marks };
}

// chaptersIn
// Lists the folders of a comic that has several, each with its first page.
export function chaptersIn(pages: string[]): Entry[] {
    const found: Entry[] = [];
    let last: string | null = null;
    pages.forEach((name, page) => {
        const folder = name.split('/').slice(0, -1).join('/');
        if (folder === last) return;
        last = folder;
        if (folder) found.push({ name: folder.split('/').at(-1) as string, depth: 0, page });
    });
    return found.length > 1 ? found : [];
}

// openComic
// Opens a comic, or answers with nothing when the archive holds no pictures.
export async function openComic(archive: Archive): Promise<PagesBook | null> {
    const pages = pagesIn(archive.names);
    if (!pages.length) return null;
    const { rightToLeft, marks } = await readInfo(archive);
    const contents = marks.filter(mark => mark.page as number < pages.length);
    return {
        kind: 'pages', format: 'comic', count: pages.length, rightToLeft, pairsFrom: 1,
        alone: () => false,
        leaf: (page, trim) => pictureLeaf(archive, pages[page] as string, trim),
        ...placesIn(archive.names, pages),
        contents: async () => (contents.length ? contents : chaptersIn(pages)),
        close: () => archive.close()
    };
}

// pictureLeaf
// One page that is a picture, whole or without its borders.
async function pictureLeaf(archive: Archive, name: string, trim = false): Promise<Leaf> {
    const bytes = await archive.bytes(name);
    if (!bytes) throw new Error('The page is missing.');
    const file = new Blob([bytes], { type: typeIn(bytes) || typeOf(name) || '' });
    const address = URL.createObjectURL(file);
    const picture = document.createElement('img');
    picture.alt = '';
    picture.draggable = false;
    // A page is drawn on white, which shows where its picture is clear.
    picture.style.background = '#fff';
    picture.src = address;
    try {
        await picture.decode();
    } catch (error) {
        // Safari can refuse to decode a large picture ahead of time that it shows all the same.
        if (!picture.naturalWidth) {
            URL.revokeObjectURL(address);
            throw error;
        }
    }
    // A drawing may name no size of its own.
    const [width, height] = [picture.naturalWidth || 1000, picture.naturalHeight || 1500];
    const cut = trim ? await trimOf(file, width, height) : null;
    if (cut) {
        const share = (part: number, of: number) => part / of * 100 + '%';
        Object.assign(picture.style, { position: 'absolute', maxWidth: 'none', width: share(1, cut.width), height: share(1, cut.height), left: share(-cut.left, cut.width), top: share(-cut.top, cut.height) });
    }
    return {
        width: width * (cut?.width ?? 1),
        height: height * (cut?.height ?? 1),
        draw: async host => {
            if (host.querySelector('img')?.src === address) return;
            // The two halves of a split page each show the picture.
            host.replaceChildren(picture.isConnected ? picture.cloneNode() : picture);
        },
        linkAt: () => null,
        close: () => {
            URL.revokeObjectURL(address);
            picture.remove();
        }
    };
}
