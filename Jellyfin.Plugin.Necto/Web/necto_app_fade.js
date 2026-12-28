// necto_app_fade.js
// The fade of colors behind an item's image, which shows where the image is missing or does not fill its place.

const KEY = 'necto_apps_palettes';
const MOST_POSTERS = 60;
const MOST_REMEMBERED = 500;
// White text reads on any color up to this light, at 4.5 to 1.
const LIGHTEST = 0.18;
// How far apart the channels of three colors are on average, and two of the colors are, before an image lends them.
const COLORFUL = 30;
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~';
// Where on an image its three colors are read, as shares of its width and height.
const SPOTS = [[0.2, 0.15], [0.8, 0.45], [0.35, 0.85]];

// The colors of the posters seen so far by their blur hash.
const posters = new Map();
let remembered = null;

const toLinear = value => (value <= 10.31475 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const toByte = value => Math.round(255 * Math.min(Math.max(value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055, 0), 1));
const hex = linear => '#' + linear.map(value => toByte(value).toString(16).padStart(2, '0')).join('');
const channelsOf = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const spreadOf = color => Math.max(...channelsOf(color)) - Math.min(...channelsOf(color));
const nameOf = colors => String([...colors].sort());

// tame
// Darkens a color, in linear light, until white text reads on it.
function tame(linear) {
    const light = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    return light > LIGHTEST ? linear.map(value => value * LIGHTEST / light) : linear;
}

// lentColors
// Makes an image's colors stand on their own. A blur hash averages an image toward gray, so each color is pulled away from it.
//
// Inputs
// hash [string]: The image's blur hash.
//
// Output
// [Array<string>]: The colors as #rrggbb, or null when the image is too gray or too even to make a fade.
export function lentColors(hash) {
    const colors = hashColors(hash)?.map(channelsOf);
    if (!colors) return null;
    const spread = colors.reduce((sum, c) => sum + Math.max(...c) - Math.min(...c), 0) / 3;
    const apart = Math.max(...colors.flatMap(a => colors.map(b => Math.max(...a.map((value, i) => Math.abs(value - b[i]))))));
    if (spread < COLORFUL || apart < COLORFUL) return null;
    return colors.map(c => {
        const gray = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        return hex(tame(c.map(value => toLinear(Math.min(Math.max(gray + (value - gray) * 2, 0), 255)))));
    });
}

// hashColors
// Reads three colors out of a blur hash, from the top, the middle, and the bottom of its image.
//
// Inputs
// hash [string]: The blur hash.
//
// Output
// [Array<string>]: The colors as #rrggbb, or null when it is not a blur hash.
export function hashColors(hash) {
    if (typeof hash !== 'string' || hash.length < 6 || [...hash].some(c => !DIGITS.includes(c))) return null;
    const read = (from, to) => [...hash.slice(from, to)].reduce((sum, c) => sum * 83 + DIGITS.indexOf(c), 0);
    const across = read(0, 1) % 9 + 1;
    const down = Math.floor(read(0, 1) / 9) + 1;
    if (hash.length !== 4 + 2 * across * down) return null;
    const most = (read(1, 2) + 1) / 166;
    const parts = [];
    for (let i = 0; i < across * down; i++) {
        const value = i ? read(4 + i * 2, 6 + i * 2) : read(2, 6);
        parts.push(i ? [Math.floor(value / 361), Math.floor(value / 19) % 19, value % 19].map(v => Math.sign(v - 9) * ((v - 9) / 9) ** 2 * most) : [value >> 16, value >> 8 & 255, value & 255].map(toLinear));
    }
    return SPOTS.map(([x, y]) => {
        const sum = [0, 0, 0];
        parts.forEach((part, i) => {
            const share = Math.cos(Math.PI * x * (i % across)) * Math.cos(Math.PI * y * Math.floor(i / across));
            part.forEach((value, channel) => { sum[channel] += value * share; });
        });
        return hex(tame(sum.map(value => Math.min(Math.max(value, 0), 1))));
    });
}

// randomOf
// Makes numbers from 0 to 1 out of a text, the same ones each time.
function randomOf(text) {
    let state = 2166136261;
    for (const c of String(text || '').toLowerCase()) state = Math.imul(state ^ c.codePointAt(0), 16777619) >>> 0;
    state ||= 1;
    return () => {
        state = (state ^ state << 13) >>> 0;
        state = (state ^ state >>> 17) >>> 0;
        state = (state ^ state << 5) >>> 0;
        return state / 4294967296;
    };
}

// nameColors
// Makes three colors out of a name, the same ones each time.
//
// Inputs
// name [string]: The item's name.
//
// Output
// [Array<string>]: The colors as #rrggbb.
export function nameColors(name) {
    const next = randomOf(name);
    const base = Math.floor(next() * 360);
    return [0, 1, 2].map(n => {
        const hue = base + n * (70 + Math.floor(next() * 50));
        const strength = 0.55 + next() * 0.25;
        const light = 0.38 + next() * 0.2;
        const channel = offset => {
            const k = (offset + hue / 30) % 12;
            return light - strength * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        };
        return hex(tame([channel(0), channel(8), channel(4)].map(value => toLinear(value * 255))));
    });
}

const hashesOf = item => {
    const { Primary, ...others } = item.ImageBlurHashes || {};
    return { own: Object.values(Primary || {}), others: Object.values(others).flatMap(tags => Object.values(tags || {})) };
};

// learnPosters
// Keeps the colors of the posters in a list, for the items near them that have none. Gray posters are left out.
export function learnPosters(items) {
    for (const item of items) {
        const [hash] = hashesOf(item).own;
        if (!hash || posters.has(hash)) continue;
        const colors = lentColors(hash);
        if (!colors) continue;
        if (posters.size >= MOST_POSTERS) posters.delete(posters.keys().next().value);
        posters.set(hash, colors);
    }
}

// recall
// Reads the borrowed and made up colors this browser keeps, so an item looks the same the next time.
function recall() {
    if (remembered) return remembered;
    try {
        remembered = new Map(Object.entries(JSON.parse(localStorage.getItem(KEY)) || {}).filter(([, colors]) => Array.isArray(colors) && colors.length === 3 && colors.every(c => /^#[0-9a-f]{6}$/.test(c))));
    } catch {
        remembered = new Map();
    }
    return remembered;
}

// forgetFades
// Drops every color and every measured picture this browser keeps.
export function forgetFades() {
    remembered = null;
    posters.clear();
    measured = null;
    localStorage.removeItem(KEY);
    localStorage.removeItem(BARS_KEY);
}

// colorsFor
// Picks an item's three colors: from its own images, else from a poster no other item borrowed from, else from its name.
//
// Inputs
// item [object]: The item, with Id, Name, and ImageBlurHashes.
// keep [boolean]: Whether to remember colors that are not its own, for an item without an image.
//
// Output
// [Array<string>]: The colors as #rrggbb.
export function colorsFor(item, keep) {
    const { own, others } = hashesOf(item);
    const found = own.map(hashColors).find(Boolean) || others.map(lentColors).find(Boolean);
    if (found) return found;
    const known = recall().get(item.Id);
    if (known) return known;
    const next = randomOf(item.Name);
    // Each poster lends its colors to one item, so items side by side differ.
    const taken = new Set([...remembered.values()].map(nameOf));
    const free = [...posters.values()].filter(colors => !taken.has(nameOf(colors)));
    const lent = free[Math.floor(next() * free.length)];
    const colors = lent || nameColors(item.Name);
    if (keep && item.Id) {
        if (remembered.size >= MOST_REMEMBERED) remembered.delete(remembered.keys().next().value);
        remembered.set(item.Id, colors);
        try {
            localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(remembered)));
        } catch { /* the colors last until the page closes */ }
    }
    return colors;
}

// fade
// Paints an item's colors into each other behind an element. The most colorful one takes most of it, with a light, a
// gray, and a dark corner around it and the other two between them. The light ends before the middle, where a title goes.
//
// Inputs
// element [HTMLElement]: What to paint.
// item [object]: The item, with Id, Name, and ImageBlurHashes.
// keep [boolean]: Whether to remember colors that are not the item's own.
//
// Output
// [HTMLElement]: The element.
export function fade(element, item, keep) {
    const [main, second, third] = [...colorsFor(item, keep)].sort((a, b) => spreadOf(b) - spreadOf(a));
    const next = randomOf(item.Name);
    next();
    const right = next() < 0.5;
    const spot = (far, down) => `circle at ${Math.round(far === right ? 88 + next() * 12 : next() * 12)}% ${Math.round(down + next() * 12)}%`;
    element.classList.add('fade');
    element.style.background = [
        `radial-gradient(${spot(true, 0)}, rgba(255, 255, 255, 0.8), transparent 34%)`,
        `radial-gradient(${spot(false, 88)}, rgba(0, 0, 0, 0.9), transparent 58%)`,
        `radial-gradient(${spot(true, 80)}, rgba(125, 125, 125, 0.75), transparent 38%)`,
        `radial-gradient(${spot(false, 8)}, ${second}, transparent 48%)`,
        `radial-gradient(${spot(true, 45)}, ${third}, transparent 34%)`,
        main
    ].join(', ');
    return element;
}

const BLACK = 24;
const MOST_BAR = 0.2;
const SAMPLE = [48, 240];
const BARS_KEY = 'necto_apps_bars';
const MOST_MEASURED = 3000;
let measured = null;

// barsOf
// Finds the black bars a cover was padded with, which end on a straight edge. A dark cover has no such edge and is left alone.
//
// Inputs
// data [Uint8ClampedArray]: The pixels, four numbers each.
// width [number]: How many are in a row.
// height [number]: How many rows there are.
//
// Output
// [object]: The share of the height each bar takes: top and bottom.
export function barsOf(data, width, height) {
    const bright = y => {
        let count = 0;
        for (let i = y * width * 4; i < (y + 1) * width * 4; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) > BLACK) count++;
        return count / width;
    };
    const bar = row => {
        let n = 0;
        while (n <= height * MOST_BAR && bright(row(n)) < 0.02) n++;
        // The row on the edge can be a mix of both, so the one after it has to be bright.
        return n && n <= height * MOST_BAR && bright(row(n + 1)) > 0.6 ? (n + 1) / height : 0;
    };
    const [top, bottom] = [bar(n => n), bar(n => height - 1 - n)];
    // Padding is the same on both ends.
    return top && bottom && Math.abs(top - bottom) < 0.03 ? { top, bottom } : { top: 0, bottom: 0 };
}

// hideBars
// Says how to draw a picture without the black bars in its file. One that fills its frame is zoomed past them. One that
// is fitted inside, with room over and under it, has them cut off, so it is still whole.
//
// Inputs
// bars [object]: The share of the height each bar takes: top and bottom.
// share [number]: How much of the frame's height the picture takes, from 0 to 1.
//
// Output
// [object]: The styles for the picture: transform and clipPath.
export function hideBars({ top, bottom }, share = 1) {
    if (!top) return { transform: '', clipPath: '' };
    if (share >= 1) return { transform: 'scale(' + (1 / (1 - top - bottom)).toFixed(4) + ') translateY(' + ((bottom - top) * 50).toFixed(2) + '%)', clipPath: '' };
    const cut = bar => (((1 - share) / 2 + bar * share) * 100).toFixed(2) + '%';
    return { transform: '', clipPath: 'inset(' + cut(top) + ' 0 ' + cut(bottom) + ')' };
}

// markFor
// A short name for a picture's address, which stays the same for the same file at the same size.
function markFor(address) {
    let state = 2166136261;
    for (let i = 0; i < address.length; i++) state = Math.imul(state ^ address.charCodeAt(i), 16777619) >>> 0;
    return state.toString(36);
}

// recallBars
// Reads the bars this browser measured before.
function recallBars() {
    if (measured) return measured;
    try {
        measured = new Map(JSON.parse(localStorage.getItem(BARS_KEY)) || []);
    } catch {
        measured = new Map();
    }
    return measured;
}

let writing = 0;
// keepBars
// Remembers a picture's bars. A list full of pictures is written once.
function keepBars(mark, bars) {
    recallBars().set(mark, bars.top ? [bars.top, bars.bottom] : 0);
    while (measured.size > MOST_MEASURED) measured.delete(measured.keys().next().value);
    clearTimeout(writing);
    writing = setTimeout(() => {
        try {
            localStorage.setItem(BARS_KEY, JSON.stringify([...measured]));
        } catch { /* they are measured again the next time */ }
    }, 1000);
}

let line = Promise.resolve();

// barsIn
// Measures the black bars in a picture that has loaded, one picture at a time. The browser reads it small and away from
// the page, since reading a whole cover here holds up a list that scrolls.
//
// Inputs
// image [HTMLImageElement]: The picture.
//
// Output
// [object|Promise<object>]: The bars, at once for a picture measured before.
export function barsIn(image) {
    const { src } = image;
    const mark = markFor(src);
    const known = recallBars().get(mark);
    if (known !== undefined) return known ? { top: known[0], bottom: known[1] } : { top: 0, bottom: 0 };
    const measure = async () => {
        const [width, height] = SAMPLE;
        try {
            // The page may not fetch a download kept on the device, which is read from the picture itself.
            const from = src.startsWith('http') ? await (await fetch(src)).blob() : image;
            const small = await createImageBitmap(from, { resizeWidth: width, resizeHeight: height });
            const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
            context.drawImage(small, 0, 0);
            small.close();
            const bars = barsOf(context.getImageData(0, 0, width, height).data, width, height);
            if (src.startsWith('http')) keepBars(mark, bars);
            return bars;
        } catch {
            // A picture that cannot be read shows as it is.
            return { top: 0, bottom: 0 };
        }
    };
    const mine = line.then(() => (image.isConnected || !image.dataset.framed ? measure() : { top: 0, bottom: 0 }));
    line = mine;
    return mine;
}

// fillFrame
// Draws a picture without the black bars in its file.
export function fillFrame(image, share) {
    image.dataset.framed = '';
    const bars = barsIn(image);
    const { src } = image;
    if (bars instanceof Promise) bars.then(found => image.src === src && found.top && Object.assign(image.style, hideBars(found, share)));
    else Object.assign(image.style, hideBars(bars, share));
}
