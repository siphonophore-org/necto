// necto_app_pages.js
// Shows a book whose pages keep their layout: a PDF, a comic, or an EPUB drawn to a size. It picks between pages that turn and one strip that scrolls.

import { h } from './core.js?v={{VERSION}}';
import { layoutFor } from './leaves.js?v={{VERSION}}';
import { paperOf } from './paper.js?v={{VERSION}}';
import { stripOf } from './strip.js?v={{VERSION}}';
import { turningOf } from './turning.js?v={{VERSION}}';

// How long the screen keeps its size before the pages are laid out for it, in milliseconds.
const SETTLED = 120;

// pagesView
// Draws a book's pages.
//
// Inputs
// book [object]: The book, as the engine opened it.
// options [object]: page to start on, layout and pair as layoutFor takes them, fit as Whole or Fill, motion as Slide, Flip, or None,
//   split and trim as booleans, tight for a strip without gaps, taps as zoneOf takes them, rightToLeft, and what to call: onPlace with the page and whether
//   the last one shows, onTap for a tap in the middle, onLink with where a link leads, and onEnd when the reader turns past either end.
//
// Output
// [object]: element, turn, goTo, step for a key, set for new options, zoom, wake after the app was out of sight, preview, endPreview, and close.
export function pagesView(book, options) {
    const element = h('div', { className: 'pages' });
    const paper = paperOf(book, element, options);
    let shown = null;
    let laid = '';
    paper.learned = (index, first) => shown?.learned(index, first);

    // arrange
    // Lays the book out for the screen it is on, and starts over only when the way it is shown changed.
    function arrange() {
        if (paper.closed || !element.clientWidth) return;
        const { chosen } = paper;
        const { width, height } = paper.sizeOf(paper.page);
        const { scroll, two } = layoutFor({ width: element.clientWidth, height: element.clientHeight }, width / height, chosen);
        const next = [scroll, two, chosen.rightToLeft, chosen.split, chosen.trim, chosen.tight, chosen.pair, chosen.motion].join();
        if (next === laid) {
            shown.resize();
            return;
        }
        laid = next;
        if (shown) {
            shown.stop();
            paper.drop(() => false);
        }
        element.classList.toggle('scrolls', scroll);
        shown = scroll ? stripOf(paper) : turningOf(paper, two);
        shown.draw();
    }

    let resizing = 0;
    const observer = new ResizeObserver(() => { clearTimeout(resizing); resizing = setTimeout(arrange, laid ? SETTLED : 0); });
    // The first page's shape decides how the book is shown.
    paper.leafOf(paper.page).catch(() => undefined).then(() => { if (!paper.closed) observer.observe(element); });
    // Safari zooms the whole page with two fingers unless it is told not to.
    element.addEventListener('gesturestart', event => event.preventDefault());

    return {
        element,
        turn: step => shown?.turn(step),
        step: direction => shown?.step(direction),
        goTo: next => { paper.page = next; shown?.goTo(next); },
        zoom: by => shown?.zoom(by),
        set: next => { Object.assign(paper.chosen, next); arrange(); },
        wake: () => shown?.wake(),
        preview: paper.preview,
        endPreview: paper.endPreview,
        close: () => {
            observer.disconnect();
            shown?.stop();
            paper.close();
        }
    };
}
