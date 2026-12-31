// necto_app_strip.js
// Lays the pages of a book out as one long strip that scrolls.

import { h, isStill, t } from './core.js?v={{VERSION}}';
import { DOUBLE, between, clamp, middle } from './leaves.js?v={{VERSION}}';

const MOST_ZOOM = 4;

// stripOf
// Draws the strip. Only the pages near the screen are read.
//
// Inputs
// paper [object]: The book's pages, as paperOf holds them.
//
// Output
// [object]: What pagesView asks of a layout.
export function stripOf(paper) {
    const { book, element, drop, follow, sizeOf } = paper;
    const hosts = Array.from({ length: book.count }, (_, index) => paper.makeHost(index));
    const strip = h('div', { className: paper.chosen.tight ? 'strip tight' : 'strip' }, hosts.map(({ host }) => host), h('div', { className: 'after' }, h('button', { type: 'button', className: 'button', onclick: () => paper.chosen.onEnd(1) }, t('Done'))));
    const scroller = h('div', { className: 'scroller', tabIndex: -1 }, strip);
    const near = new Set();
    let scale = 1;
    let pinch = null;
    let waiting = 0;
    let moving = 0;
    let jump = 0;
    // How far into its page the middle of the screen is, for a page longer than the screen.
    let inside = 0;
    hosts.forEach(({ host, index }) => {
        host.dataset.page = index;
        shapeHost(index);
    });

    function shapeHost(index) {
        const { width, height } = sizeOf(index);
        hosts[index].host.style.aspectRatio = width + ' / ' + height;
    }

    const watcher = new IntersectionObserver(entries => {
        for (const entry of entries) {
            const index = Number(entry.target.dataset.page);
            if (entry.isIntersecting) {
                near.add(index);
                hosts[index].again();
                hosts[index].draw(entry.target.clientWidth);
            } else if (near.delete(index)) hosts[index].clear();
        }
        drop(index => near.has(index));
    }, { root: scroller, rootMargin: '120% 0px' });

    // tell
    // Says which page is in the middle of the screen.
    function tell() {
        const line = scroller.scrollTop + scroller.clientHeight / 2;
        let [low, high] = [0, hosts.length - 1];
        while (low < high) {
            const half = Math.ceil((low + high) / 2);
            if (hosts[half].host.offsetTop <= line) low = half; else high = half - 1;
        }
        const last = scroller.scrollTop + scroller.clientHeight >= hosts.at(-1).host.offsetTop + hosts.at(-1).host.offsetHeight - 4;
        paper.page = last ? book.count - 1 : low;
        inside = clamp((line - hosts[paper.page].host.offsetTop) / Math.max(hosts[paper.page].host.offsetHeight, 1), 0, 1);
        paper.chosen.onPlace(paper.page, last);
    }

    // hold
    // Changes the layout without moving what the reader sees.
    function hold(change) {
        const line = scroller.scrollTop + scroller.clientHeight / 3;
        const anchor = hosts.find(({ host }) => host.offsetTop + host.offsetHeight > line)?.host;
        const [top, share] = anchor ? [anchor.offsetTop, (line - anchor.offsetTop) / Math.max(anchor.offsetHeight, 1)] : [0, 0];
        change();
        if (!anchor || top === anchor.offsetTop && share < 0) return;
        const next = anchor.offsetTop + Math.max(share, 0) * anchor.offsetHeight - scroller.clientHeight / 3;
        if (Math.abs(next - scroller.scrollTop) > 1) scroller.scrollTop = next;
    }

    function redraw() {
        near.forEach(index => hosts[index].draw(hosts[index].host.clientWidth));
    }

    // enlarge
    // Widens the pages around a point on the screen, which stays where it is.
    function enlarge(next, point) {
        const wanted = clamp(next, 1, MOST_ZOOM);
        const box = scroller.getBoundingClientRect();
        const [x, y] = point ? [point.x - box.left, point.y - box.top] : [box.width / 2, box.height / 2];
        const [across, down] = [(scroller.scrollLeft + x) / strip.offsetWidth, (scroller.scrollTop + y) / strip.offsetHeight];
        scale = wanted;
        strip.style.setProperty('--scale', scale);
        element.classList.toggle('zoomed', scale > 1);
        scroller.scrollLeft = across * strip.offsetWidth - x;
        scroller.scrollTop = down * strip.offsetHeight - y;
        clearTimeout(jump);
        jump = setTimeout(redraw, 200);
    }

    function touch(event) {
        if (event.touches.length < 2) {
            pinch = null;
            return;
        }
        // Two fingers zoom the page, and never the whole app.
        event.preventDefault();
        const [a, b] = [...event.touches].map(finger => ({ x: finger.clientX, y: finger.clientY }));
        pinch ??= { apart: Math.max(between(a, b), 1), scale };
        enlarge(pinch.scale * between(a, b) / pinch.apart, middle(a, b));
    }

    function click(event) {
        if (event.target.closest('button')) return;
        clearTimeout(waiting);
        if (event.detail > 1) {
            enlarge(scale > 1 ? 1 : 2, { x: event.clientX, y: event.clientY });
            return;
        }
        waiting = setTimeout(() => { if (!paper.closed && !follow(event.clientX, event.clientY)) paper.chosen.onTap(event.pointerType); }, DOUBLE);
    }

    function wheel(event) {
        if (!event.ctrlKey) return;
        event.preventDefault();
        enlarge(scale * Math.exp(-event.deltaY / 100), { x: event.clientX, y: event.clientY });
    }

    function goTo(next, smooth) {
        paper.page = clamp(next, 0, book.count - 1);
        scroller.scrollTo({ top: hosts[paper.page].host.offsetTop - parseFloat(getComputedStyle(strip).paddingTop), behavior: smooth && !isStill() ? 'smooth' : 'instant' });
        paper.chosen.onPlace(paper.page, paper.page === book.count - 1);
    }

    scroller.addEventListener('scroll', () => { moving ||= requestAnimationFrame(() => { moving = 0; if (!paper.closed) tell(); }); }, { passive: true });
    for (const name of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) scroller.addEventListener(name, touch, { passive: false });
    scroller.addEventListener('click', click);
    scroller.addEventListener('wheel', wheel, { passive: false });
    element.replaceChildren(scroller);
    hosts.forEach(({ host }) => watcher.observe(host));
    // The scroller has a size once it is on the page.
    return {
        scroll: true, two: false, goTo: next => goTo(next, false), turn: step => goTo(paper.page + step, true),
        draw: () => { goTo(paper.page, false); },
        learned: index => {
            hold(() => {
                // Pages that have not been read are taken to be like the first that was.
                if (paper.known() === 1) hosts.forEach((_, i) => shapeHost(i));
                else shapeHost(index);
            });
            if (near.has(index)) hosts[index].draw(hosts[index].host.clientWidth);
        },
        wake: () => { near.forEach(index => { hosts[index].again(); hosts[index].refresh(); }); redraw(); },
        // The same part of the page stays in the middle of a screen that changed its size.
        resize: () => {
            const { host } = hosts[paper.page];
            scroller.scrollTop = host.offsetTop + inside * host.offsetHeight - scroller.clientHeight / 2;
            redraw();
        },
        step: direction => scroller.scrollBy({ top: direction * scroller.clientHeight * 0.85, behavior: isStill() ? 'instant' : 'smooth' }),
        zoom: by => enlarge(by ? scale * by : 1),
        stop: () => {
            watcher.disconnect();
            clearTimeout(waiting);
            clearTimeout(jump);
            element.classList.remove('zoomed');
            hosts.forEach(host => host.clear());
        }
    };
}
