// foliate.d.ts
// The parts of foliate-js the reader uses, which comes without types.

declare module 'foliate-js/epub.js' {
    export interface Section {
        id: string;
        load: () => Promise<string>;
        /** The page itself, for a chapter so long that it is shown in parts. */
        loadContent?: () => Promise<string | undefined>;
        unload: () => void;
        createDocument: () => Promise<Document>;
        size: number;
        linear?: string;
        pageSpread?: 'left' | 'right' | 'center';
        resolveHref: (href: string) => string;
    }

    export interface Item {
        id: string;
        href: string;
        mediaType: string;
        properties?: string[];
    }

    export interface TocItem {
        label?: string;
        href?: string;
        subitems?: TocItem[] | null;
    }

    export class EPUB {
        constructor(loader: {
            entries: { filename: string }[];
            loadText: (name: string) => Promise<string | null>;
            loadBlob: (name: string, type?: string) => Promise<Blob | null>;
            getSize: (name: string) => number;
            sha1?: (text: string) => Promise<Uint8Array>;
        });
        init(): Promise<this>;
        destroy(): void;
        resolveHref(href: string): { index: number; anchor: (doc: Document) => unknown } | null;
        isExternal(href: string): boolean;
        sections: Section[];
        resources: { manifest: Item[] };
        transformTarget?: EventTarget;
        toc?: TocItem[] | null;
        dir?: string;
        metadata?: { title?: string | Record<string, string>; language?: string | string[] };
        rendition?: { layout?: string; viewport?: Record<string, string> };
    }
}

declare module 'foliate-js/view.js';
declare module 'foliate-js/paginator.js';
