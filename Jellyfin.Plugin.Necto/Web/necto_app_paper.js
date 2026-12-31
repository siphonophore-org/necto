// necto_app_paper.js
// Reads the pages of a book and draws each one, whichever way they are laid out.

import { appear, h, icon, t } from './core.js?v={{VERSION}}';

const MOST_DENSITY = 3;
const density = () => Math.min(devicePixelRatio || 1, MOST_DENSITY);

// paperOf
// Holds the pages of an open book, with what every layout shares.
//
// Inputs
// book [object]: The book, as the engine opened it.
// element [HTMLElement]: What the pages are laid out in.
// chosen [object]: The options, as pagesView takes them.
//
// Output
// [object]: book, element, chosen, and page, which the layouts read and change, with what is done to a page. learned is called with a page whose size was
//   read, and whether it is the first time.
export function paperOf(book, element, chosen) {
    const sizes = new Map();
    const leaves = new Map();
    // The pages that have been read, for what has to answer at once.
    const ready = new Map();
    const paper = { book, element, chosen, page: chosen.page, closed: false, learned: () => undefined };

    // leafOf
    // Reads a page once, and learns its size.
    function leafOf(index) {
        if (!leaves.has(index)) {
            const leaf = book.leaf(index, paper.chosen.trim);
            leaves.set(index, leaf);
            leaf.then(found => {
                if (paper.closed || leaves.get(index) !== leaf) return found.close();
                const known = sizes.get(index);
                sizes.set(index, { width: found.width, height: found.height });
                ready.set(index, found);
                if (known?.width !== found.width || known.height !== found.height) paper.learned(index, !known);
            }, () => leaves.get(index) === leaf && leaves.delete(index));
        }
        return leaves.get(index);
    }

    // drop
    // Lets go of the pages that are far from the ones that show.
    function drop(keep) {
        for (const [index, leaf] of leaves) {
            if (keep(index)) continue;
            leaves.delete(index);
            ready.delete(index);
            leaf.then(found => found.close(), () => undefined);
        }
    }

    // sizeOf
    // Says how large a page is. One that has not been read is taken to be like the one that shows.
    const sizeOf = index => sizes.get(index) || sizes.get(paper.page) || [...sizes.values()][0] || { width: 2, height: 3 };

    // makeHost
    // Makes the place a page is drawn in.
    function makeHost(index) {
        const host = h('div', { className: 'leaf waiting', role: 'img', 'aria-label': t('PageNumber', index + 1) }, h('div', { className: 'spinner' }));
        const sheet = h('div', { className: 'paper' });
        host.prepend(sheet);
        let abort = null;
        let last = 0;
        const forgive = () => host.querySelector(':scope > .problem')?.remove();
        // draw
        // Draws the page at a width. A newer size stops the one before it, and an error is only shown on a page that has nothing yet.
        async function draw(width, sharpness = 1) {
            const wanted = Math.round(width * density() * sharpness);
            if (wanted === last) return;
            last = wanted;
            abort?.abort();
            const mine = abort = new AbortController();
            try {
                const leaf = await leafOf(index);
                if (mine.signal.aborted) return;
                await leaf.draw(sheet, width, density() * sharpness, mine.signal);
                if (host.classList.contains('waiting')) appear(sheet);
                host.classList.remove('waiting', 'failed');
                forgive();
            } catch (error) {
                if (mine.signal.aborted || paper.closed) return;
                last = 0;
                if (!host.classList.contains('waiting')) return;
                host.classList.replace('waiting', 'failed');
                forgive();
                host.append(h('div', { className: 'problem' }, icon('problem'), h('p', {}, t('PageFailed', index + 1))));
            }
        }
        return {
            index, host, draw,
            // A page that failed is tried again when the reader comes back to it.
            again: () => {
                if (!host.classList.replace('failed', 'waiting')) return;
                forgive();
                last = 0;
            },
            // A phone can empty a picture it no longer shows, so a page is drawn again behind the old one.
            refresh: () => { sheet.setAttribute('data-old', ''); last = 0; },
            clear: () => { abort?.abort(); last = 0; sheet.replaceChildren(); host.classList.add('waiting'); }
        };
    }

    // follow
    // Opens the link under a point, and tells whether there was one.
    function follow(x, y) {
        const host = document.elementsFromPoint(x, y).map(found => found.closest('.leaf')).find(Boolean);
        if (!host || !element.contains(host)) return false;
        const box = host.getBoundingClientRect();
        const found = ready.get(Number(host.dataset.page))?.linkAt((x - box.left) / box.width, (y - box.top) / box.height);
        if (found) paper.chosen.onLink(found);
        return !!found;
    }

    // preview
    // Draws a small picture of a page, for the slider. A newer one stops the one before it.
    let peeking = null;
    async function preview(index, host) {
        peeking?.abort();
        const mine = peeking = new AbortController();
        const leaf = await book.leaf(index, paper.chosen.trim).catch(() => null);
        if (!leaf) return;
        if (mine.signal.aborted || paper.closed) {
            leaf.close();
            return;
        }
        host.style.aspectRatio = leaf.width + ' / ' + leaf.height;
        mine.signal.addEventListener('abort', leaf.close);
        await leaf.draw(host, host.clientWidth, density(), mine.signal).catch(() => undefined);
    }

    return Object.assign(paper, {
        leafOf, drop, sizeOf, makeHost, follow, preview,
        knows: index => sizes.has(index),
        // How many pages have been read, since the first one stands in for the others.
        known: () => sizes.size,
        endPreview: () => peeking?.abort(),
        close: () => {
            paper.closed = true;
            peeking?.abort();
            drop(() => false);
        }
    });
}
