// libarchive.d.ts
// The parts of libarchive.js the reader uses, which its own types leave out.

declare module 'libarchive.js/src/webworker/wasm-gen/libarchive.js' {
    export interface Libarchive {
        HEAPU8: Uint8Array<ArrayBuffer>;
        _malloc: (size: number) => number;
        _free: (at: number) => void;
        cwrap: (name: string, answer: 'number' | 'string' | null, takes: string[]) => (...values: unknown[]) => any;
    }

    export default function libarchive(options: object): Promise<Libarchive>;
}

declare module '*.wasm' {
    const bytes: Uint8Array;
    export default bytes;
}
