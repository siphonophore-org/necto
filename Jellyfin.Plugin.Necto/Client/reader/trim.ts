// trim.ts
// Finds the empty borders around a scanned page, which are cut off so the drawing fills the screen.

/** What is left of a page, as shares of its width and height. */
export interface Trim { left: number; top: number; width: number; height: number }

// The side of the small copy a page is looked at in.
const LOOK = 320;
// How far a color may be from the border's own, for each of its parts.
const CLOSE = 26;
// The share of a line that has to be empty. A speck of dust does not end a border.
const EMPTY = 0.985;
// The most that is cut from one side, and the least that is worth it.
const MOST = 0.3;
const LEAST = 0.012;

// bordersOf
// Finds what is left of a picture without its borders, each of one color of its own.
//
// Inputs
// data [ArrayLike<number>]: Red, green, blue, and alpha for each point.
// width [number]: The width of the picture.
// height [number]: The height of the picture.
//
// Output
// [Trim | null]: What is left, or null when there is no border.
export function bordersOf(data: ArrayLike<number>, width: number, height: number): Trim | null {
    // depth
    // Counts the empty lines from one side on.
    const depth = (lines: number, length: number, at: (line: number, i: number) => number) => {
        const color = [0, 1, 2].map(part => {
            const values = Array.from({ length }, (_, i) => data[at(0, i) * 4 + part] as number).sort((a, b) => a - b);
            return values[length >> 1] as number;
        });
        const empty = (line: number) => {
            let same = 0;
            for (let i = 0; i < length; i++) {
                const point = at(line, i) * 4;
                if (color.every((value, part) => Math.abs((data[point + part] as number) - value) <= CLOSE)) same++;
            }
            return same >= length * EMPTY;
        };
        let line = 0;
        while (line < lines * MOST && empty(line)) line++;
        // The last line can hold the edge of the drawing.
        return Math.max(line - 1, 0);
    };
    const top = depth(height, width, (line, i) => line * width + i);
    const bottom = depth(height, width, (line, i) => (height - 1 - line) * width + i);
    const left = depth(width, height, (line, i) => i * width + line);
    const right = depth(width, height, (line, i) => i * width + width - 1 - line);
    // A page that is all of one color is meant to be empty.
    const blank = [top, bottom].every(cut => cut >= height * MOST - 2) && [left, right].every(cut => cut >= width * MOST - 2);
    if (blank || (top + bottom < height * LEAST && left + right < width * LEAST)) return null;
    return { left: left / width, top: top / height, width: (width - left - right) / width, height: (height - top - bottom) / height };
}

// trimOf
// Looks at a picture in small and finds its borders. One the browser does not read this way stays whole.
export async function trimOf(picture: Blob, width: number, height: number): Promise<Trim | null> {
    const scale = Math.min(LOOK / Math.max(width, height), 1);
    const [wide, high] = [Math.max(Math.round(width * scale), 1), Math.max(Math.round(height * scale), 1)];
    try {
        const small = await createImageBitmap(picture, { resizeWidth: wide, resizeHeight: high, resizeQuality: 'medium' });
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [wide, high];
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context?.drawImage(small, 0, 0);
        small.close();
        return context && bordersOf(context.getImageData(0, 0, wide, high).data, wide, high);
    } catch {
        return null;
    }
}
