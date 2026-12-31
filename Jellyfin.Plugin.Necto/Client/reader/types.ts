// types.ts
// What the reader's engines answer with, whatever the format.

/** Why a book does not open. */
export type Reason = 'format' | 'damaged' | 'protected' | 'password';

// ReaderError
// A book that cannot be shown, with the reason the page puts in words.
export class ReaderError extends Error {
    readonly reason: Reason;

    constructor(reason: Reason, cause?: unknown) {
        super('The book cannot be shown: ' + reason, { cause });
        this.reason = reason;
    }
}

export interface Entry {
    name: string;
    /** How deep it stands under other entries, from 0. */
    depth: number;
    /** The page it opens, counted from 0. Null for one that opens nothing. */
    page: number | null;
    /** Where it leads in a book of flowing text. */
    href?: string;
}

/** The ticks Jellyfin's clients count for each page of a PDF or a comic. */
export const PAGE_TICKS = 10000;

/** The ticks of a whole EPUB, which has no pages of its own. */
export const WHOLE_TICKS = 10000000;

/** Where a link on a page leads. */
export type Link = { page: number } | { url: string };

export interface Leaf {
    /** The page's own size, which gives its shape. */
    width: number;
    height: number;
    /** Draws the page into an element at a width in CSS pixels, with so many device pixels to each. */
    draw: (host: HTMLElement, width: number, density: number, signal: AbortSignal) => Promise<void>;
    /** Finds the link at a point, from 0 to 1 across and down. */
    linkAt: (x: number, y: number) => Link | null;
    /** Lets go of what the page holds. */
    close: () => void;
}

/** A book made of pages that keep their layout. */
export interface PagesBook {
    kind: 'pages';
    format: 'pdf' | 'comic' | 'epub';
    count: number;
    rightToLeft: boolean;
    /** The page the first pair of pages starts with, 1 when the cover stands alone. */
    pairsFrom: number;
    /** Whether a page always stands alone. */
    alone: (page: number) => boolean;
    /** Reads a page, without its empty borders when they are to be cut. */
    leaf: (page: number, trim?: boolean) => Promise<Leaf>;
    contents: () => Promise<Entry[]>;
    /** Writes a page as the ticks Jellyfin keeps for it, which its other clients read. */
    ticksOf: (page: number) => number;
    /** Finds the page for the ticks Jellyfin keeps. */
    pageAt: (ticks: number) => number;
    close: () => void;
}

/** A book whose text flows to fit the screen. */
export interface TextBook {
    kind: 'text';
    format: 'epub';
    rightToLeft: boolean;
    /** How long each of its files is, where one outside the text has none. */
    sizes: number[];
    contents: () => Promise<Entry[]>;
    /** Makes the element that shows the text. */
    open: () => Promise<HTMLElement>;
    close: () => void;
}

export type Book = PagesBook | TextBook;
