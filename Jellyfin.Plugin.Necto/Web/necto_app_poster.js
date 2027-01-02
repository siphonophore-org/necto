// necto_app_poster.js
// The one way an app draws an item's picture. Every cover, backdrop, and tile goes through frame, so all of them fall
// back, take their own shape, and fill their frame alike. No other script makes an image.

import { ROOT, appear, h, icon, progressBar, shown, t } from './core.js?v={{VERSION}}';
import { coverOf } from './downloads.js?v={{VERSION}}';
import { barsIn, fade, fillFrame } from './fade.js?v={{VERSION}}';
import { imageOf, progressOf } from './query.js?v={{VERSION}}';

// The pictures that were on screen before, which show at once the next time.
const seen = new Set();

// The shape of each picture drawn so far, so one drawn again has its own from the start.
const shapes = new Map();

// A picture that took a moment fades in over what held its place.
document.addEventListener('load', ({ target }) => {
    if (target.tagName !== 'IMG' || seen.has(target.src) || target.closest('.player, #mini')) return;
    seen.add(target.src);
    appear(target);
}, true);

// frame
// Puts an item's picture in an element, over the item's colors.
//
// Inputs
// element [HTMLElement]: The frame. It gets the picture's own shape as --own.
// item [object]: The item, with Id, Name, and ImageBlurHashes.
// sources [string|Array<string>]: The picture's address, and what to try when it cannot be read. Empty ones are passed over.
// options [object]: words, which show without a picture. whole, whether a picture of another shape is fitted inside and
// not cut. colors, false for no colors. keep, whether to remember colors that are not the item's own. own, the shape
// to start from. loading, decoding, and alt go to the image. onShape is told the picture's shape.
// over [Array<HTMLElement>]: What goes over the picture.
//
// Output
// [HTMLElement]: The frame.
export function frame(element, item, sources, { words = '', whole = false, colors = true, keep, own, loading = 'lazy', decoding = 'auto', alt = '', onShape } = {}, ...over) {
    const left = [sources].flat().filter(Boolean);
    const first = left.shift();
    const known = shapes.get(first) || own;
    const image = first && h('img', {
        src: first, alt, loading, decoding,
        onload: ({ target }) => {
            const shape = target.naturalWidth / target.naturalHeight || 1;
            shapes.set(target.getAttribute('src'), shape);
            element.style.setProperty('--own', shape);
            onShape?.(shape);
            const room = target.clientWidth / target.clientHeight;
            const fitted = whole && Math.abs(shape / room - 1) > 0.12;
            target.classList.toggle('whole', fitted);
            fillFrame(target, fitted ? room / shape : 1);
        },
        onerror: ({ target }) => (left.length ? target.src = left.shift() : target.remove())
    });
    element.classList.add('picture');
    if (known) element.style.setProperty('--own', known);
    element.replaceChildren(...shown([words, image, ...over]));
    return colors ? fade(element, item, keep ?? !first) : element;
}

// art
// An item's image in a shape, with its watched mark and its progress over it. A book's cover is never cut.
export function art(item, shape, width) {
    const image = imageOf(item, shape, width);
    const heard = progressOf(item);
    const left = item.UserData?.UnplayedItemCount;
    return frame(h('div', { className: 'art ' + shape }), item, [coverOf(item.Id), image && ROOT + image], { words: item.Name, whole: item.Type === 'AudioBook', own: shape === 'square' && item.PrimaryImageAspectRatio },
        item.UserData?.Played ? h('div', { className: 'mark done', title: t('Watched') }, icon('done')) : left > 0 && h('div', { className: 'mark' }, left > 99 ? '99+' : String(left)),
        heard > 0 && progressBar(heard));
}

// logoOf
// An item's logo, which its title takes the place of when it cannot be read.
export function logoOf(item, title) {
    return item.ImageTags?.Logo && h('img', {
        className: 'logo', src: ROOT + 'Items/' + item.Id + '/Images/Logo?maxWidth=800&quality=90&tag=' + encodeURIComponent(item.ImageTags.Logo), alt: title, onerror: event => event.target.replaceWith(title)
    });
}

// The lock screen's covers, by the address each was made from.
const artworks = new Map();

// artworkOf
// Makes a cover for the lock screen, which draws a file as it is. One with black bars in its file is copied without them.
//
// Inputs
// source [string]: The cover's address.
//
// Output
// [Promise<string>]: The address to give to the phone.
export function artworkOf(source) {
    if (!artworks.has(source)) {
        artworks.set(source, new Promise(resolve => {
            h('img', { onload: async ({ target }) => resolve(withoutBars(target, await barsIn(target)) || source), onerror: () => { artworks.delete(source); resolve(source); }, src: source });
        }));
    }
    return artworks.get(source);
}

// withoutBars
// Copies a picture without the black bars in its file, or answers null when it has none.
function withoutBars(image, { top, bottom }) {
    if (!top) return null;
    const { naturalWidth: width, naturalHeight: height } = image;
    const canvas = h('canvas', { width, height: Math.round(height * (1 - top - bottom)) });
    canvas.getContext('2d').drawImage(image, 0, height * top, width, canvas.height, 0, 0, width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.92);
}

const MOST_PIXELS = 2000;

// readPicture
// Reads a picture from the device as a JPEG no larger than a cover needs.
//
// Inputs
// file [Blob]: The picture.
//
// Output
// [Promise<string>]: The picture as a data address.
export async function readPicture(file) {
    const picture = await createImageBitmap(file);
    const scale = Math.min(MOST_PIXELS / Math.max(picture.width, picture.height), 1);
    const canvas = h('canvas', { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return canvas.toDataURL('image/jpeg', 0.9);
}

// tilePicture
// One picture out of the sheets a film's timeline is made of.
//
// Inputs
// trick [object]: What trickplayOf found.
// at [number]: The place in the film, in seconds.
// address [function]: Writes the address of a sheet from its number.
//
// Output
// [HTMLElement]: The picture.
export function tilePicture(trick, at, address) {
    const index = Math.min(Math.max(Math.floor(at / trick.every), 0), Math.max(trick.count - 1, 0));
    const whole = trick.across * trick.down;
    const [x, y] = [index % whole % trick.across, Math.floor(index % whole / trick.across)];
    const element = h('div', { className: 'scene-tile' });
    element.style.aspectRatio = trick.shown.join(' / ');
    element.style.backgroundImage = 'url("' + address(Math.floor(index / whole)) + '")';
    element.style.backgroundSize = trick.across * 100 + '% ' + trick.down * 100 + '%';
    element.style.backgroundPosition = (trick.across > 1 ? x / (trick.across - 1) * 100 : 0) + '% ' + (trick.down > 1 ? y / (trick.down - 1) * 100 : 0) + '%';
    return element;
}
