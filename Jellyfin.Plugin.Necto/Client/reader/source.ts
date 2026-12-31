// source.ts
// Where a book's bytes come from: a file on the server read in pieces, or a download on the device.

export type Bytes = Uint8Array<ArrayBuffer>;

export interface Source {
    /** How long the file is, in bytes. */
    size: number;
    /** Reads from a byte up to another, which is left out. */
    read: (start: number, end: number) => Promise<Bytes>;
}

export interface Piece {
    bytes: Bytes;
    /** How long the whole file is. */
    total: number;
    /** Whether the server sent the part that was asked for, and not the whole file. */
    partial: boolean;
}

/** Asks the server for a part of a file. */
export type ReadFile = (start: number, end: number) => Promise<Piece>;

const BLOCK = 1024 * 1024;
const MOST_BLOCKS = 48;
// A file up to this size is read whole, so its pages turn without waiting on the network.
const WHOLE = 24 * BLOCK;
const TRIES = 3;

// holding
// Reads from bytes that are already here.
export function holding(bytes: Bytes): Source {
    return { size: bytes.length, read: async (start, end) => bytes.subarray(start, end) };
}

// fromBlob
// Reads a download the browser keeps.
export function fromBlob(blob: Blob): Source {
    return { size: blob.size, read: async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()) };
}

// again
// Tries a read a few times, since a phone drops its connection as it moves between networks. A refusal from the server is final.
async function again<T>(step: () => Promise<T>): Promise<T> {
    for (let left = TRIES; ; left--) {
        try {
            return await step();
        } catch (error) {
            if (left <= 1 || typeof (error as { status?: unknown }).status === 'number') throw error;
            await new Promise(resolve => setTimeout(resolve, 600 * (TRIES - left + 1)));
        }
    }
}

// fromServer
// Reads a file on the server. A small one is read whole, and a large one in blocks as they are needed.
//
// Inputs
// ask [ReadFile]: Asks the server for a part of the file.
//
// Output
// [Source]: The file.
export async function fromServer(ask: ReadFile): Promise<Source> {
    const first = await again(() => ask(0, BLOCK));
    if (!first.partial || first.total <= first.bytes.length) return holding(first.bytes);
    const { total } = first;
    if (total <= WHOLE) {
        const rest = await again(() => ask(first.bytes.length, total));
        if (!rest.partial) return holding(rest.bytes);
        const all = new Uint8Array(total);
        all.set(first.bytes);
        all.set(rest.bytes, first.bytes.length);
        return holding(all);
    }

    const blocks = new Map<number, Promise<Bytes>>([[0, Promise.resolve(first.bytes)]]);
    // Blocks that stand next to each other are asked for at once.
    const load = (from: number, to: number) => {
        const run = again(() => ask(from * BLOCK, Math.min((to + 1) * BLOCK, total)));
        for (let index = from; index <= to; index++) {
            const block = run.then(({ bytes, partial }) => {
                const start = partial ? (index - from) * BLOCK : index * BLOCK;
                return bytes.slice(start, start + BLOCK);
            });
            block.catch(() => blocks.delete(index));
            blocks.set(index, block);
        }
    };
    return {
        size: total,
        read: async (start, end) => {
            const stop = Math.min(end, total);
            if (stop <= start) return new Uint8Array(0);
            const [from, to] = [Math.floor(start / BLOCK), Math.floor((stop - 1) / BLOCK)];
            for (let index = from; index <= to; index++) {
                const known = blocks.get(index);
                if (known) {
                    // The blocks used last stay the longest.
                    blocks.delete(index);
                    blocks.set(index, known);
                    continue;
                }
                let last = index;
                while (last < to && !blocks.has(last + 1)) last++;
                load(index, last);
                index = last;
            }
            const parts = await Promise.all(Array.from({ length: to - from + 1 }, (_, i) => blocks.get(from + i) as Promise<Bytes>));
            for (const index of blocks.keys()) {
                if (blocks.size <= MOST_BLOCKS) break;
                if (index < from || index > to) blocks.delete(index);
            }
            const answer = new Uint8Array(stop - start);
            parts.forEach((part, i) => {
                const at = (from + i) * BLOCK;
                const cut = part.subarray(Math.max(start - at, 0), Math.min(stop - at, part.length));
                answer.set(cut, Math.max(at - start, 0));
            });
            return answer;
        }
    };
}
