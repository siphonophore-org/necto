// necto_app_fit.js
// Fits a chapter to the screen where a stylesheet alone cannot: pictures sized for paper, wide tables, and black drawings on dark paper.

// The smallest a table is drawn before its words break instead.
const LEAST_TABLE = 0.6;
// The side of the small copy a picture is looked at in.
const LOOK = 24;
// Pictures this thin are lines and gaps, which are meant to be stretched.
const THIN = 4;

// What a book wrote on an element itself, for when it is fitted anew.
const wrote = new WeakMap();
const inks = new WeakMap();

// restore
// Puts back what the book wrote for some of an element's styles.
function restore(element, names) {
    const own = wrote.get(element) || names.map(name => [name, element.style.getPropertyValue(name), element.style.getPropertyPriority(name)]);
    wrote.set(element, own);
    for (const [name, value, priority] of own) {
        if (value) element.style.setProperty(name, value, priority);
        else element.style.removeProperty(name);
    }
}

const force = (element, name, value) => element.style.setProperty(name, value, 'important');

// fitInside
// Finds the size a picture is really drawn at in a box of another shape, or null when the box has its shape already.
//
// Inputs
// box [object]: The width and height the book gives it.
// own [object]: The picture's own width and height.
//
// Output
// [object]: width and height.
export function fitInside(box, own) {
    if (!(box.width > 0 && box.height > 0 && own.width > THIN && own.height > THIN)) return null;
    const scale = Math.min(box.width / own.width, box.height / own.height);
    const size = { width: own.width * scale, height: own.height * scale };
    return box.width - size.width > 1.5 || box.height - size.height > 1.5 ? size : null;
}

// inkOf
// Tells a drawing that only shows on light paper from its pixels: mostly clear, and dark where it is not.
//
// Inputs
// pixels [Uint8ClampedArray]: Red, green, blue, and how solid, for each pixel.
//
// Output
// [string]: gray for one in black, color for one in dark colors, or nothing for any other picture.
export function inkOf(pixels) {
    let [clear, solid, light, tint] = [0, 0, 0, 0];
    for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b, a] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]];
        if (a < 48) clear++;
        if (a < 48) continue;
        solid++;
        light += 0.3 * r + 0.59 * g + 0.11 * b;
        tint += Math.max(r, g, b) - Math.min(r, g, b);
    }
    if (!solid || clear < (clear + solid) * 0.15 || light / solid > 100) return '';
    return tint / solid < 24 ? 'gray' : 'color';
}

// lookAt
// Reads a small copy of a picture, once.
function lookAt(picture) {
    if (!inks.has(picture)) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = LOOK;
        let ink = '';
        try {
            const pen = canvas.getContext('2d', { willReadFrequently: true });
            pen.drawImage(picture, 0, 0, LOOK, LOOK);
            ink = inkOf(pen.getImageData(0, 0, LOOK, LOOK).data);
        } catch {
            // A picture that cannot be read is shown as it is.
        }
        inks.set(picture, ink);
    }
    return inks.get(picture);
}

// fitPictures
// Takes away the empty room around pictures that were made smaller, and shows black ones on dark paper.
//
// Inputs
// pictures [Array<HTMLImageElement>]: The pictures, which have loaded.
// dark [boolean]: Whether the paper is dark.
// room [number]: The width of a page's text.
function fitPictures(pictures, dark, room) {
    pictures.forEach(picture => restore(picture, ['width', 'height', 'flex-shrink', 'filter', 'background-color', 'object-fit']));
    // All are measured before any is changed, since one beside another moves with it.
    const sizes = pictures.map(picture => {
        // A picture that is placed by hand measures itself against every page at once.
        const box = { width: Math.min(picture.width, room), height: picture.height };
        return fitInside(box, { width: picture.naturalWidth, height: picture.naturalHeight }) || (box.width < picture.width ? box : null);
    });
    pictures.forEach((picture, i) => {
        const size = sizes[i];
        if (Math.min(picture.naturalWidth, picture.naturalHeight) <= THIN) force(picture, 'object-fit', 'fill');
        if (size) {
            force(picture, 'width', size.width + 'px');
            force(picture, 'height', size.height + 'px');
            force(picture, 'flex-shrink', '0');
        }
        const ink = dark && picture.naturalWidth ? lookAt(picture) : '';
        if (ink === 'gray') force(picture, 'filter', 'invert(1)');
        if (ink === 'color') force(picture, 'background-color', '#fff');
    });
}

// fitDrawing
// Takes the empty room around a drawing in the page away too, and shows it on dark paper: in the color of the text when it has no colors of its own, and on white when it has.
function fitDrawing(drawing, dark) {
    restore(drawing, ['width', 'height', 'fill', 'color', 'background-color']);
    const [, , width, height] = (drawing.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    const size = drawing.getAttribute('preserveAspectRatio') !== 'none' && drawing.hasAttribute('width') && fitInside(drawing.getBoundingClientRect(), { width, height });
    if (size && !/%/.test(drawing.getAttribute('width'))) {
        force(drawing, 'width', size.width + 'px');
        force(drawing, 'height', size.height + 'px');
    }
    if (!dark || drawing.querySelector('image')) return;
    const own = [drawing, ...drawing.querySelectorAll('*')].some(part => part.localName === 'style' || part.style?.fill || part.style?.stroke
        || ['fill', 'stroke'].some(name => part.hasAttribute(name) && !/^(none|currentcolor)$/i.test(part.getAttribute(name).trim())));
    if (own) {
        force(drawing, 'background-color', '#fff');
        force(drawing, 'color', '#000');
    } else force(drawing, 'fill', 'currentColor');
}

// fitTable
// Makes a table that is wider than its place smaller, and lets its words break when that is not enough.
function fitTable(table) {
    restore(table, ['zoom', 'overflow-wrap', 'max-inline-size']);
    const widthOf = () => table.rows[0]?.getBoundingClientRect().width || 0;
    const wide = widthOf();
    const room = table.parentElement.clientWidth;
    if (!room || wide <= room + 1) return;
    force(table, 'zoom', String(Math.max(room / wide, LEAST_TABLE)));
    if (room / wide < LEAST_TABLE || widthOf() > room + 1) force(table, 'overflow-wrap', 'anywhere');
}

// fitEdge
// Moves text back in that a book pulls over the edge of its page.
function fitEdge(block, body, view) {
    const style = view.getComputedStyle(block);
    const [start, indent] = [parseFloat(style.marginInlineStart) || 0, parseFloat(style.textIndent) || 0];
    if (start >= 0 && indent >= 0) return;
    let room = start + Math.min(indent, 0);
    for (let around = block.parentElement; around && around !== body; around = around.parentElement) {
        const { marginInlineStart, paddingInlineStart } = view.getComputedStyle(around);
        room += (parseFloat(marginInlineStart) || 0) + (parseFloat(paddingInlineStart) || 0);
    }
    if (room < -1) force(block, 'margin-inline-start', start - room + 'px');
}

// prepare
// Changes what the reader cannot show into something it can, before the chapter is laid out.
export function prepare(doc) {
    // A picture that waits to be seen has no size when the pages are counted.
    for (const picture of doc.querySelectorAll('img[loading]')) picture.removeAttribute('loading');
    // The app's page shows no embedded files, and a drawing in one is a picture all the same.
    for (const file of doc.querySelectorAll('object[data], embed[src]')) {
        const address = file.getAttribute('data') || file.getAttribute('src');
        if (!/^image\//.test(file.getAttribute('type') || '') && !/\.(svg|png|jpe?g|gif|webp)$/i.test(address)) continue;
        const picture = doc.createElement('img');
        for (const { name, value } of file.attributes) if (/^(width|height|style|class|id)$/.test(name)) picture.setAttribute(name, value);
        picture.src = address;
        picture.alt = file.textContent.trim();
        file.replaceWith(picture);
    }
    // A page from outside the book never loads.
    for (const frame of doc.querySelectorAll('iframe:not([src^="blob:"])')) frame.remove();
}

// fitChapter
// Fits a chapter that is laid out.
//
// Inputs
// doc [Document]: The chapter.
// dark [boolean]: Whether the paper is dark.
export function fitChapter(doc, dark) {
    const { body, defaultView: view } = doc;
    if (!body || !view) return;
    const vertical = /^vertical/.test(view.getComputedStyle(body).writingMode);
    const room = (!vertical && parseFloat(view.getComputedStyle(doc.documentElement).columnWidth)) || Infinity;
    const pictures = [...body.querySelectorAll('img')];
    fitPictures(pictures.filter(picture => picture.complete), dark, room);
    // One that arrives late is fitted when it does.
    for (const picture of pictures) if (!picture.complete) picture.addEventListener('load', () => fitPictures([picture], dark, room), { once: true });
    for (const drawing of body.querySelectorAll('svg')) if (!drawing.parentElement.closest('svg')) fitDrawing(drawing, dark);
    if (vertical) return;
    for (const table of body.querySelectorAll('table')) if (!table.parentElement.closest('table')) fitTable(table);
    for (const block of body.querySelectorAll('p, div, ul, ol, dl, blockquote, h1, h2, h3, h4, h5, h6, figure, section')) fitEdge(block, body, view);
}
