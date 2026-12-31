// necto_app_text.js
// Shows a book of flowing text in the reader's own letters and colors. The text is laid out for the screen, so it has no fixed pages.

import { h, isStill, t } from './core.js?v={{VERSION}}';
import { hidesPointer } from './controls.js?v={{VERSION}}';
import { fitChapter, prepare } from './fit.js?v={{VERSION}}';
import { clamp, releaseOf, shareAt, spotAt, wheelTurns, zoneOf } from './leaves.js?v={{VERSION}}';

const SLOP = 10;
const TAP = 400;
// The room over and under each chapter that scrolls, in pixels.
const ENDS = 32;
// How far past the end of the book a finger pulls to finish it, where the text scrolls.
const PAST_END = 70;
// How far a finger goes across to turn past the last page.
const SWIPE = 30;
// WebKit moves long chapters smoothly on the graphics chip, where other browsers stand still for a moment.
const IS_WEBKIT = typeof GestureEvent !== 'undefined';
const FONTS = { Serif: 'Georgia, "Times New Roman", serif', Sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' };
const LINES = { Tight: 1.35, Medium: 1.55, Loose: 1.85 };
// The room beside the text, between two pages, and over and under them.
const MARGINS = { Narrow: ['12px', '5%', '20px'], Medium: ['20px', '7%', '32px'], Wide: ['36px', '10%', '48px'] };

// SIZES
// The text sizes a reader picks from, in percent.
export const SIZES = [70, 80, 90, 100, 110, 125, 140, 160, 180, 210, 250];

// sizeBeside
// Finds the text size one step away from another.
export function sizeBeside(size, step) {
    const at = SIZES.reduce((best, value, i) => (Math.abs(value - size) < Math.abs(SIZES[best] - size) ? i : best), 0);
    return SIZES[clamp(at + step, 0, SIZES.length - 1)];
}

// lettersOf
// Writes the stylesheet that dresses a book's own pages.
//
// Inputs
// look [object]: size in percent, font, line, scroll, motion, taps, and dark, with color, link, and whether the book keeps its own colors as original.
//
// Output
// [string]: The stylesheet.
export function lettersOf({ size, font, line, scroll, color, link, dark }) {
    const own = font === 'Book' ? '' : 'body, body *:not(pre, code, kbd, samp, pre *, code *, math, math *) { font-family: ' + FONTS[font] + ' !important; }\n';
    const spaced = line === 'Book' ? '' : 'p, li, blockquote, dd, div:not(:has(p, div)) { line-height: ' + LINES[line] + ' !important; }\n';
    return 'html { color-scheme: ' + (dark ? 'dark' : 'light') + '; font-size: ' + size + '% !important; color: ' + color + ' !important; background: transparent !important; overflow-wrap: break-word; -webkit-text-size-adjust: 100%; }\n'
        + 'body { color: inherit !important; background: transparent !important; }\n'
        // A book's own black letters would be lost on a dark page, and a white panel would shine.
        + 'body *:not(a, a *, svg, svg *) { color: inherit !important; background-color: transparent !important; border-color: currentColor !important; }\n'
        + 'a, a * { color: ' + link + ' !important; }\n'
        + 'img, svg, video { max-width: 100% !important; max-height: 100%; min-width: 0 !important; min-height: 0 !important; object-fit: contain; }\n'
        // A width made for paper would run over the edge of the screen, where its text is lost.
        + 'body { inline-size: auto !important; min-inline-size: 0 !important; padding-inline: 0 !important; float: none !important; }\n'
        + 'body *:not(img, svg, svg *, video, math, math *, table, tbody, thead, tfoot, tr, td, th) { max-inline-size: 100% !important; min-inline-size: 0 !important; text-wrap-mode: wrap !important; }\n'
        + 'html.resting, html.resting * { cursor: none !important; }\n'
        + 'pre { white-space: pre-wrap !important; }\n'
        + (scroll ? 'body { padding-top: ' + ENDS + 'px !important; padding-bottom: ' + ENDS + 'px !important; }\n' : '')
        + own + spaced;
}

// textView
// Draws a book of flowing text.
//
// Inputs
// book [object]: The book, as the engine opened it.
// options [object]: spot and share to start at, look as lettersOf takes it with margin and scroll, and what to call: onPlace with share, spot,
//   chapter, and whether it is the end, onTap, onPinch with a step of text size, onJump before a link moves the reader, onLink with an address outside,
//   onKey, and onEnd when the reader turns past either end.
//
// Output
// [Promise<object>]: element, turn, goTo, step, set, and close.
export async function textView(book, options) {
    let { look } = options;
    let pulled = 0;
    let closed = false;
    const view = await book.open();
    // The last page of a book that scrolls ends with the way out.
    const done = h('div', { className: 'finish', slot: 'end-page' }, h('button', { type: 'button', className: 'button', onclick: () => options.onEnd(1) }, t('Done')));
    view.append(done);
    const element = h('div', { className: 'flowing' }, view);
    const snap = view.renderer.snap;
    // A book in vertical lines keeps the paginator's own rule, which already waits for half a page or a flick.
    view.renderer.snap = (vx, vy, dx, dy, dt) => {
        const chapter = view.renderer.getContents()[0]?.doc;
        if (chapter && getComputedStyle(chapter.body).writingMode.startsWith('vertical')) return snap.call(view.renderer, vx, vy, dx, dy, dt);
        const [speed, far] = Math.abs(dx) > Math.abs(dy) ? releaseOf(vx, dx, view.renderer.size) : [0, 0];
        return snap.call(view.renderer, speed, 0, far, 0, 1);
    };

    function dress() {
        const { renderer } = view;
        const [side, gap, ends] = MARGINS[look.margin];
        const wanted = {
            gap, 'margin-left': side, 'margin-right': side, 'margin-top': ends, 'margin-bottom': ends,
            'max-inline-size': Math.round(7.2 * clamp(look.size, 90, 160)) + 'px', flow: look.scroll ? 'scrolled' : 'paginated'
        };
        renderer.toggleAttribute('animated', !isStill() && look.motion !== 'None');
        renderer.toggleAttribute('gpu-composite', IS_WEBKIT);
        renderer.toggleAttribute('end-page', !!look.scroll);
        renderer.setStyles(lettersOf(look));
        // Each of these lays the text out again, so only what changed is written.
        for (const [name, value] of Object.entries(wanted)) if (renderer.getAttribute(name) !== value) renderer.setAttribute(name, value);
        element.classList.toggle('scrolls', !!look.scroll);
        fit();
    }

    // fit
    // Fits the chapter on screen to its room.
    const fit = () => view.renderer.getContents().forEach(({ doc }) => fitChapter(doc, look.dark));

    // turn
    // Turns the page. A quick tap takes the page on from wherever the last turn has it.
    function turn(step) {
        if (closed || !element.isConnected) return;
        if (step > 0 ? atLast() : view.renderer.atStart) options.onEnd(step);
        else (step > 0 ? view.next(undefined, { discrete: true }) : view.prev(undefined, { discrete: true })).catch(() => undefined);
    }

    // atLast
    // Tells whether the end of the book is on screen.
    const atLast = () => view.renderer.atEnd;

    // goToShare
    // Opens the page that holds a share of the book.
    function goToShare(share) {
        const [index, inside] = spotAt(book.sizes, share);
        const { renderer } = view;
        // How many pages a chapter has is only known once it is laid out.
        return renderer.goTo({ index, anchor: () => {
            const { pages } = renderer;
            return look.scroll || pages < 2 ? inside : clamp(Math.floor(inside * pages + 1e-6), 0, pages - 1) / (pages - 1);
        } });
    }

    // feel
    // Follows the fingers in a chapter or beside it, before the view does. The view drags its page along and lets it land, and taps, pinches, and the end of the book are done here.
    //
    // Inputs
    // target [EventTarget]: What is touched.
    // across [function]: Reads how far across the screen a finger or a click is.
    // tap [function]: Takes a tap, and answers whether it did.
    function feel(target, across, tap) {
        const apart = event => Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY);
        let touch = null;
        target.addEventListener('touchstart', event => {
            touch = event.touches.length === 1 ? { x: across(event.touches[0]), y: event.touches[0].screenY, time: event.timeStamp, moved: false, last: atLast() }
                : event.touches.length === 2 ? { apart: Math.max(apart(event), 1), moved: true } : null;
        }, { capture: true, passive: true });
        target.addEventListener('touchmove', event => {
            if (!touch) return;
            if (touch.apart) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.touches.length < 2) return;
                const by = apart(event) / touch.apart;
                if (by < 1.18 && by > 0.85) return;
                touch.apart = Math.max(apart(event), 1);
                options.onPinch(by > 1 ? 1 : -1);
                return;
            }
            const finger = event.touches[0];
            if (Math.hypot(across(finger) - touch.x, finger.screenY - touch.y) > SLOP) touch.moved = true;
        }, { capture: true, passive: false });
        // What a touch does waits until the view has let go of the page.
        target.addEventListener('touchend', event => {
            const own = touch;
            if (event.touches.length) return;
            touch = null;
            if (!own) return;
            if (own.apart) {
                setTimeout(settle);
                return;
            }
            const finger = event.changedTouches[0];
            if (!own.moved) {
                if (event.timeStamp - own.time < TAP && tap?.(event, own.x)) event.preventDefault();
                return;
            }
            const [right, down] = [across(finger) - own.x, own.y - finger.screenY];
            const on = look.scroll ? down > PAST_END : Math.abs(right) > SWIPE && Math.abs(right) > Math.abs(down) && (right < 0) === !book.rightToLeft;
            if (own.last && on) setTimeout(() => turn(1));
        }, true);
        target.addEventListener('touchcancel', () => {
            if (touch?.apart) setTimeout(settle);
            touch = null;
        }, true);
    }

    // settle
    // Puts back a page that a second finger stopped on its way.
    const settle = () => { if (!closed && !look.scroll && view.renderer.getContents().length) view.renderer.snap(0, 0, 0, 0, 1); };

    // listen
    // Follows the fingers, the mouse, and the keys inside a chapter, which is a page of its own.
    function listen(doc) {
        const frame = doc.defaultView.frameElement;
        const across = event => event.clientX + frame.getBoundingClientRect().left;
        const tap = (event, x) => {
            if (event.target.closest?.('a[href], audio, video, button, input, select, textarea') || doc.getSelection()?.toString()) return false;
            const box = element.getBoundingClientRect();
            const zone = look.scroll ? 0 : zoneOf(x - box.left, box.width, book.rightToLeft, look.taps);
            setTimeout(() => (zone ? turn(zone) : options.onTap(event.type === 'click' ? 'mouse' : 'touch')));
            return true;
        };
        feel(doc.defaultView, across, tap);
        doc.addEventListener('click', event => tap(event, across(event)));
        doc.addEventListener('wheel', wheel, { passive: false });
        hidesPointer(doc, doc.documentElement);
        doc.addEventListener('keydown', options.onKey);
        doc.addEventListener('gesturestart', event => event.preventDefault());
    }

    const rolling = wheelTurns();
    function wheel(event) {
        if (event.ctrlKey) {
            event.preventDefault();
            pulled += event.deltaY;
            if (Math.abs(pulled) < 40) return;
            options.onPinch(pulled < 0 ? 1 : -1);
            pulled = 0;
            return;
        }
        // Text that scrolls is moved by the browser.
        if (look.scroll) return;
        event.preventDefault();
        const step = rolling(Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX * (book.rightToLeft ? -1 : 1) : event.deltaY, event.timeStamp);
        if (step) turn(step);
    }

    view.addEventListener('load', event => {
        prepare(event.detail.doc);
        listen(event.detail.doc);
    });
    // The chapter has its layout by now, and has not been moved to the reader's place yet.
    view.renderer.addEventListener('create-overlayer', event => {
        fitChapter(event.detail.doc, look.dark);
        // The book's own letters can come later, and are wider or narrower than the ones that stood in for them.
        event.detail.doc.fonts?.ready.then(() => { if (!closed) fit(); });
    });
    const room = new ResizeObserver(fit);
    room.observe(element);
    view.addEventListener('external-link', event => {
        event.preventDefault();
        options.onLink(event.detail.a.href);
    });
    view.addEventListener('link', event => {
        event.preventDefault();
        options.onJump();
        view.goTo(event.detail.href);
    });
    view.renderer.addEventListener('relocate', event => {
        const { index, fraction, size } = event.detail;
        const { cfi, tocItem } = view.lastLocation || {};
        const end = atLast();
        options.onPlace({ share: end ? 1 : shareAt(book.sizes, index, fraction || 0, size), spot: cfi, chapter: tocItem?.label?.trim() || '', href: tocItem?.href, end });
    });
    // The room beside the text turns pages too.
    feel(element, finger => finger.clientX);
    element.addEventListener('click', event => {
        if (event.target.closest('.finish')) return;
        const box = element.getBoundingClientRect();
        const zone = look.scroll ? 0 : zoneOf(event.clientX - box.left, box.width, book.rightToLeft, look.taps);
        if (zone) turn(zone); else options.onTap(event.pointerType);
    });
    element.addEventListener('wheel', wheel, { passive: false });

    return {
        element,
        // start
        // Opens the place the reader left, once the text has a room to be laid out in.
        start: async () => {
            dress();
            if (options.spot) await view.init({ lastLocation: options.spot }).catch(() => undefined);
            // A place in a file the book no longer has opens its share of the book instead.
            if (!view.lastLocation) await goToShare(options.share || 0);
        },
        turn,
        // step
        // Moves on by a screen, for a key.
        step: direction => (look.scroll && !atLast() ? view[direction > 0 ? 'next' : 'prev'](element.clientHeight * 0.85) : turn(direction)),
        goTo: async place => (place.href ? view.goTo(place.href) : place.spot ? view.goTo(place.spot) : goToShare(place.share)),
        set: next => {
            look = { ...look, ...next };
            if (view.renderer) dress();
        },
        close: () => {
            closed = true;
            room.disconnect();
            try {
                // The view stops watching its chapter while the chapter is still there.
                view.close();
            } catch {
                // A chapter that is still being laid out has nothing to let go of.
            }
            element.remove();
        }
    };
}
