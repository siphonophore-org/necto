// necto_app_text.js
// Shows a book of flowing text in the reader's own letters and colors. The text is laid out for the screen, so it has no fixed pages.

import { h, icon, isStill, t } from './core.js?v={{VERSION}}';
import { fitChapter, prepare } from './fit.js?v={{VERSION}}';
import { clamp, shareAt, spotAt, zoneOf } from './leaves.js?v={{VERSION}}';

const SLOP = 10;
const TAP = 400;
const TURN_PAUSE = 350;
// The turns that wait while a page moves.
const MOST_WAITING = 3;
// The room over and under a chapter that scrolls, in pixels, where its buttons stand clear of the text.
const ENDS = 88;
// How far past the end of a chapter a finger pulls to open the next, where the text scrolls.
const PULL = 70;
// How far a finger goes across to turn a page.
const SWIPE = 30;
// How often a page that was let go is looked at, in milliseconds, and how many times at most.
const LOOK = 60;
const MOST_LOOKS = 160;
const FONTS = { Serif: 'Georgia, "Times New Roman", serif', Sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' };
const LINES = { Tight: 1.35, Medium: 1.55, Loose: 1.85 };
const MARGINS = { Narrow: ['5%', '20px'], Medium: ['9%', '32px'], Wide: ['16%', '48px'] };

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
// look [object]: size in percent, font, line, scroll, and dark, with color, link, and whether the book keeps its own colors as original.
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
    let turned = 0;
    let pulled = 0;
    let closed = false;
    const view = await book.open();
    const before = h('button', { type: 'button', className: 'chip chapter before', hidden: true, onclick: () => openChapter(-1) }, icon('right'), h('span', {}, t('PreviousChapter')));
    const after = h('button', { type: 'button', className: 'chip chapter after', hidden: true, onclick: () => openChapter(1) }, h('span', {}), icon('right'));
    const element = h('div', { className: 'flowing' }, view, before, after);

    function dress() {
        const { renderer } = view;
        const [gap, margin] = MARGINS[look.margin];
        renderer.toggleAttribute('animated', !isStill());
        renderer.setAttribute('gap', gap);
        renderer.setAttribute('margin', margin);
        renderer.setAttribute('max-inline-size', Math.round(7.2 * clamp(look.size, 90, 160)) + 'px');
        renderer.setAttribute('flow', look.scroll ? 'scrolled' : 'paginated');
        renderer.setStyles(lettersOf(look));
        element.classList.toggle('scrolls', !!look.scroll);
        fit();
        drawEnds();
    }

    // fit
    // Fits the chapter on screen to its room.
    const fit = () => view.renderer.getContents().forEach(({ doc }) => fitChapter(doc, look.dark));

    // drawEnds
    // Offers the chapter before and the one after at the ends of a chapter that scrolls.
    function drawEnds() {
        const { renderer } = view;
        // A chapter has no length until it is loaded.
        const scrolls = look.scroll && renderer.getContents().length > 0;
        before.hidden = !scrolls || renderer.start > ENDS / 2 || renderer.atStart;
        after.hidden = !scrolls || renderer.viewSize - renderer.end > ENDS / 2;
        if (scrolls) after.firstChild.textContent = t(renderer.atEnd ? 'Done' : 'NextChapter');
    }

    // openChapter
    // Opens the chapter before or after this one at its start. After the last one, the book is finished.
    function openChapter(step) {
        const { renderer } = view;
        if (step > 0 && renderer.atEnd) options.onEnd(step);
        else queue(() => (step > 0 ? renderer.nextSection() : renderer.prevSection())).catch(() => undefined);
    }

    // queue
    // Moves through the book one step at a time. A chapter that is still loading when another is asked for would never answer, and the reader would stand still.
    let last = Promise.resolve();
    let steps = 0;
    let loading = false;
    function queue(step) {
        steps++;
        const own = last.then(() => (closed ? undefined : step()));
        last = own.catch(() => undefined).then(() => { steps--; });
        return own;
    }

    // turn
    // Turns the page once the turns before it are done, so quick taps each count.
    let waiting = 0;
    function turn(step) {
        if (waiting >= MOST_WAITING) return;
        waiting++;
        queue(() => turnOnce(step)).catch(() => undefined).finally(() => { waiting--; });
    }

    async function turnOnce(step) {
        const { renderer } = view;
        if (!element.isConnected) return;
        if (step > 0 ? atLast() : renderer.atStart && !(look.scroll && renderer.start > 0)) {
            options.onEnd(step);
            return;
        }
        await (step > 0 ? view.next() : view.prev());
    }

    // atLast
    // Tells whether the end of the book is on screen.
    const atLast = () => view.renderer.atEnd && !below();

    // goToShare
    // Opens the page that holds a share of the book.
    async function goToShare(share) {
        const [index, inside] = spotAt(book.sizes, share);
        const { renderer } = view;
        // How many pages a chapter has is only known once it is laid out.
        const target = { index, anchor: () => {
            const pages = renderer.pages - 2;
            return look.scroll || pages < 2 ? inside : clamp(Math.floor(inside * pages + 1e-6), 0, pages - 1) / (pages - 1);
        } };
        await renderer.goTo(target);
        // Fitting its pictures can change how long a chapter is. A reader who has moved on by then is left alone.
        const { viewSize, start } = renderer;
        await new Promise(resolve => setTimeout(resolve, 60));
        if (element.isConnected && renderer.viewSize !== viewSize && renderer.start === start && renderer.getContents()[0]?.index === index) await renderer.goTo(target);
    }

    // below
    // Tells whether a chapter that scrolls has more text under the screen.
    const below = () => look.scroll && view.renderer.viewSize - view.renderer.end > 2;

    // feel
    // Follows the fingers in a chapter or beside it, before the view does. The view drags its page along and lets it land, and everything else is done here.
    //
    // Inputs
    // target [EventTarget]: What is touched.
    // across [function]: Reads how far across the screen a finger or a click is.
    // tap [function]: Takes a tap, and answers whether it did.
    function feel(target, across, tap) {
        const apart = event => Math.hypot(event.touches[0].clientX - event.touches[1].clientX, event.touches[0].clientY - event.touches[1].clientY);
        const take = event => event.stopImmediatePropagation();
        let touch = null;
        target.addEventListener('touchstart', event => {
            touch = event.touches.length === 1 ? { x: across(event.touches[0]), y: event.touches[0].screenY, time: event.timeStamp, moved: false, busy: steps > 0 && !look.scroll }
                : event.touches.length === 2 ? { apart: Math.max(apart(event), 1), moved: true } : null;
            // The page under the finger is still on its way.
            if (touch?.busy) take(event);
        }, { capture: true, passive: true });
        target.addEventListener('touchmove', event => {
            if (!touch) return;
            if (touch.apart) {
                event.preventDefault();
                take(event);
                if (event.touches.length < 2) return;
                const by = apart(event) / touch.apart;
                if (by < 1.18 && by > 0.85) return;
                touch.apart = Math.max(apart(event), 1);
                options.onPinch(by > 1 ? 1 : -1);
                return;
            }
            const finger = event.touches[0];
            if (Math.hypot(across(finger) - touch.x, finger.screenY - touch.y) > SLOP) touch.moved = true;
            if (!touch.busy) return;
            event.preventDefault();
            take(event);
        }, { capture: true, passive: false });
        // A tap is taken before the text does, which would settle the page it is on.
        target.addEventListener('touchend', event => {
            const own = touch;
            if (event.touches.length) return;
            touch = null;
            if (!own) return;
            if (own.apart) {
                settle();
                return;
            }
            const finger = event.changedTouches[0];
            if (!own.moved) {
                if (event.timeStamp - own.time < TAP && tap?.(event, own.x)) {
                    event.preventDefault();
                    take(event);
                }
                return;
            }
            const [right, down] = [across(finger) - own.x, own.y - finger.screenY];
            if (look.scroll) {
                if (down > PULL && !below()) turn(1);
                else if (down < -PULL && view.renderer.start <= 0) turn(-1);
                return;
            }
            // A page that was brought back to where it was stays, whatever speed the view has seen last.
            if (!own.busy && Math.max(Math.abs(right), Math.abs(down)) <= SWIPE) {
                take(event);
                settle();
                return;
            }
            const step = Math.abs(right) > SWIPE && Math.abs(right) > Math.abs(down) ? (right < 0) === !book.rightToLeft ? 1 : -1 : 0;
            if (own.busy || (step > 0 && atLast())) {
                take(event);
                if (step) turn(step);
            } else queue(land).catch(() => undefined);
        }, true);
        target.addEventListener('touchcancel', () => {
            touch = null;
            settle();
        }, true);
    }

    // settle
    // Puts back a page that was dragged and never let go, such as when the phone takes the finger or a second one comes down.
    const settle = () => queue(() => {
        if (!look.scroll && view.renderer.getContents().length) view.renderer.snap(0, 0);
        return land();
    }).catch(() => undefined);

    // land
    // Waits until the view has let a page go that a finger moved, and has opened the chapter it led to.
    async function land() {
        let [before, still] = [-1, 0];
        for (let i = 0; i < MOST_LOOKS && still < 2; i++) {
            await new Promise(resolve => setTimeout(resolve, LOOK));
            const now = loading || closed ? -1 : view.renderer.start;
            still = now === before && !loading ? still + 1 : 0;
            before = now;
        }
    }

    // listen
    // Follows the fingers, the mouse, and the keys inside a chapter, which is a page of its own.
    function listen(doc) {
        const frame = doc.defaultView.frameElement;
        const across = event => event.clientX + frame.getBoundingClientRect().left;
        const tap = (event, x) => {
            if (event.target.closest?.('a[href], audio, video, button, input, select, textarea') || doc.getSelection()?.toString()) return false;
            const box = element.getBoundingClientRect();
            const zone = look.scroll ? 0 : zoneOf(x - box.left, box.width, book.rightToLeft);
            if (zone) turn(zone);
            else options.onTap(event.type === 'click' ? 'mouse' : 'touch');
            return true;
        };
        feel(doc.defaultView, across, tap);
        doc.addEventListener('click', event => tap(event, across(event)));
        doc.addEventListener('wheel', wheel, { passive: false });
        doc.addEventListener('keydown', options.onKey);
        doc.addEventListener('gesturestart', event => event.preventDefault());
    }

    function wheel(event) {
        if (event.ctrlKey) {
            event.preventDefault();
            pulled += event.deltaY;
            if (Math.abs(pulled) < 40) return;
            options.onPinch(pulled < 0 ? 1 : -1);
            pulled = 0;
            return;
        }
        const down = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX * (book.rightToLeft ? -1 : 1) : event.deltaY;
        if (look.scroll && (down > 0 ? below() : view.renderer.start > 0)) return;
        event.preventDefault();
        if (event.timeStamp - turned < TURN_PAUSE || Math.abs(down) < 8) return;
        turned = event.timeStamp;
        turn(down > 0 ? 1 : -1);
    }

    view.addEventListener('load', event => {
        prepare(event.detail.doc);
        listen(event.detail.doc);
    });
    // The chapter has its layout by now, and has not been moved to the reader's place yet.
    view.renderer.addEventListener('create-overlayer', event => {
        loading = false;
        fitChapter(event.detail.doc, look.dark);
        // The book's own letters can come later, and are wider or narrower than the ones that stood in for them.
        event.detail.doc.fonts?.ready.then(() => { if (!closed) fit(); });
    });
    view.addEventListener('opening', () => { loading = true; });
    const room = new ResizeObserver(fit);
    room.observe(element);
    view.addEventListener('external-link', event => {
        event.preventDefault();
        options.onLink(event.detail.a.href);
    });
    view.addEventListener('link', event => {
        event.preventDefault();
        options.onJump();
        queue(() => view.goTo(event.detail.href)).catch(() => undefined);
    });
    view.renderer.addEventListener('scroll', drawEnds);
    view.renderer.addEventListener('relocate', event => {
        drawEnds();
        const { index, fraction, size } = event.detail;
        const { cfi, tocItem } = view.lastLocation || {};
        const end = atLast();
        options.onPlace({ share: end ? 1 : shareAt(book.sizes, index, fraction || 0, size), spot: cfi, chapter: tocItem?.label?.trim() || '', href: tocItem?.href, end });
    });
    // The room beside the text turns pages too.
    feel(element, finger => finger.clientX);
    element.addEventListener('click', event => {
        if (event.target.closest('.chapter')) return;
        const box = element.getBoundingClientRect();
        const zone = look.scroll ? 0 : zoneOf(event.clientX - box.left, box.width, book.rightToLeft);
        if (zone) turn(zone); else options.onTap(event.pointerType);
    });
    element.addEventListener('wheel', wheel, { passive: false });

    return {
        element,
        // start
        // Opens the place the reader left, once the text has a room to be laid out in.
        start: () => queue(async () => {
            dress();
            if (options.spot) await view.init({ lastLocation: options.spot }).catch(() => undefined);
            // A place in a file the book no longer has opens its share of the book instead.
            if (!view.lastLocation) await goToShare(options.share || 0);
        }),
        turn,
        step: direction => turn(direction),
        goTo: place => queue(() => (place.href ? view.goTo(place.href) : place.spot ? view.goTo(place.spot) : goToShare(place.share))),
        set: next => {
            look = { ...look, ...next };
            queue(dress).catch(() => undefined);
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
