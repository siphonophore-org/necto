// necto_app_pages.js
// Shows a book whose pages keep their layout: a PDF, a comic, or an EPUB drawn to a size. Its pages turn under a finger or scroll, and grow with a pinch.

import { appear, h, icon, isStill, t } from './core.js?v={{VERSION}}';
import { clamp, fillAt, fitIn, isWide, keepIn, layoutFor, nextTo, spreadAt, turnOf, zoneOf, zoomAt } from './leaves.js?v={{VERSION}}';

const MOST_ZOOM = 6;
const TAP_ZOOM = 2.5;
const SLOP = 8;
const TAP = 400;
const DOUBLE = 280;
const MOST_DENSITY = 3;
const GLIDE = 280;
// The pages kept ready on each side of the ones that show.
const AHEAD = 2;

const between = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// pagesView
// Draws a book's pages.
//
// Inputs
// book [object]: The book, as the engine opened it.
// options [object]: page to start on, layout and pair as layoutFor takes them, fit as Whole or Fill, motion as Slide or Flip, rightToLeft, and what to call: onPlace with the page and whether
//   the last one shows, onTap for a tap in the middle, onLink with where a link leads, and onEnd when the reader turns past either end.
//
// Output
// [object]: element, turn, goTo, step for a key, set for new options, zoom, and close.
export function pagesView(book, options) {
    let { page } = options;
    let chosen = options;
    let shown = null;
    let closed = false;
    const sizes = new Map();
    const leaves = new Map();
    const element = h('div', { className: 'pages' });

    // ---- Pages

    // leafOf
    // Reads a page once, and learns its size.
    function leafOf(index) {
        if (!leaves.has(index)) {
            const leaf = book.leaf(index);
            leaves.set(index, leaf);
            leaf.then(found => {
                if (closed || leaves.get(index) !== leaf) return found.close();
                const known = sizes.get(index);
                sizes.set(index, { width: found.width, height: found.height });
                if (!known) shown?.learned(index);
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
            leaf.then(found => found.close(), () => undefined);
        }
    }

    const sizeOf = index => sizes.get(index) || sizes.get(page) || [...sizes.values()][0] || { width: 2, height: 3 };
    const density = () => Math.min(devicePixelRatio || 1, MOST_DENSITY);

    // makeHost
    // Makes the place a page is drawn in.
    function makeHost(index) {
        const host = h('div', { className: 'leaf waiting', role: 'img', 'aria-label': t('PageNumber', index + 1) }, h('div', { className: 'spinner' }));
        const sheet = h('div', { className: 'paper' });
        host.prepend(sheet);
        let abort = null;
        let last = 0;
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
                host.querySelector(':scope > .problem')?.remove();
            } catch (error) {
                if (mine.signal.aborted || closed) return;
                last = 0;
                if (!host.classList.contains('waiting')) return;
                host.classList.replace('waiting', 'failed');
                host.querySelector(':scope > .problem')?.remove();
                host.append(h('div', { className: 'problem' }, icon('problem'), h('p', {}, t('PageFailed', index + 1))));
            }
        }
        return {
            index, host, draw,
            // A page that failed is tried again when the reader comes back to it.
            again: () => { if (host.classList.contains('failed')) { host.classList.replace('failed', 'waiting'); host.querySelector(':scope > .problem')?.remove(); last = 0; } },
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
        const found = known.get(Number(host.dataset.page))?.linkAt((x - box.left) / box.width, (y - box.top) / box.height);
        if (found) chosen.onLink(found);
        return !!found;
    }
    // The pages that have been read, for what has to answer at once.
    const known = { get: index => ready.get(index) };
    const ready = new Map();
    const remember = index => leafOf(index).then(leaf => { if (leaves.has(index)) ready.set(index, leaf); }, () => undefined);

    // ---- Pages that turn

    function turning(two) {
        const track = h('div', { className: 'sheets' });
        const sheets = new Map();
        const room = () => {
            const style = getComputedStyle(element);
            const side = name => parseFloat(style['padding' + name]) || 0;
            return { width: Math.max(element.clientWidth - side('Left') - side('Right'), 1), height: Math.max(element.clientHeight - side('Top') - side('Bottom'), 1) };
        };
        const shape = () => ({ count: book.count, two, pairsFrom: book.pairsFrom, alone: index => book.alone(index) || (sizes.has(index) && isWide(sizes.get(index))) });
        const way = () => (chosen.rightToLeft ? -1 : 1);
        let zoom = { scale: 1, x: 0, y: 0 };
        // The sheet the zoom belongs to.
        let settled = null;
        let sharpening = 0;

        // baseOf
        // How a page is shown before it is enlarged: whole, or filling the screen.
        const baseOf = size => (chosen.fit === 'Fill' ? fillAt(size, room(), chosen.rightToLeft) : { scale: 1, x: 0, y: 0 });
        const write = ({ scale, x, y }) => (scale === 1 ? '' : 'translate(' + x + 'px, ' + y + 'px) scale(' + scale + ')');

        // drag
        // Moves the sheets along with a finger, from where they stand.
        const drag = distance => {
            track.style.setProperty('--drag', distance + 'px');
            track.style.setProperty('--turn', clamp(distance / Math.max(element.clientWidth, 1) * way(), -1, 1));
        };
        const glide = on => track.classList.toggle('gliding', on && !isStill());

        function makeSheet(pages) {
            const hosts = pages.map(makeHost);
            hosts.forEach(({ host, index }) => { host.dataset.page = index; });
            const body = h('div', { className: 'spread' }, (chosen.rightToLeft ? [...hosts].reverse() : hosts).map(({ host }) => host));
            return { pages, hosts, body, element: h('div', { className: 'sheet' }, body), size: { width: 0, height: 0 } };
        }

        // draw
        // Shows the current pages with the ones before and after them beside, so a turn has nothing to wait for.
        function draw() {
            if (closed) return;
            track.classList.toggle('flips', chosen.motion === 'Flip');
            track.style.setProperty('--way', way());
            const now = spreadAt(page, shape());
            page = now[0];
            const [before, after] = [nextTo(page, -1, shape()), nextTo(page, 1, shape())];
            const wanted = [[now, 0], after !== null && [spreadAt(after, shape()), 1], before !== null && [spreadAt(before, shape()), -1]].filter(Boolean);
            const keys = new Set(wanted.map(([pages]) => pages.join('-')));
            for (const [key, sheet] of sheets) {
                if (keys.has(key)) continue;
                sheet.element.remove();
                sheet.hosts.forEach(host => host.clear());
                sheets.delete(key);
            }
            const space = room();
            for (const [pages, at] of wanted) {
                const key = pages.join('-');
                const sheet = sheets.get(key) || makeSheet(pages);
                sheet.element.style.setProperty('--at', at * way());
                sheet.element.dataset.side = at < 0 ? 'before' : at > 0 ? 'after' : 'now';
                sheet.element.inert = at !== 0;
                sheet.element.toggleAttribute('data-now', at === 0);
                const fitted = fitIn(pages.map(sizeOf), space);
                sheet.size = { width: fitted.reduce((sum, { width }) => sum + width, 0), height: fitted[0].height };
                sheet.hosts.forEach((host, i) => {
                    host.host.style.width = fitted[i].width + 'px';
                    host.host.style.height = fitted[i].height + 'px';
                    if (at === 0) host.again();
                });
                const base = baseOf(sheet.size);
                if (at !== 0) sheet.body.style.transform = write(base);
                else if (sheet !== settled) {
                    settled = sheet;
                    zoom = base;
                    sheet.body.style.transform = write(base);
                }
                if (!sheets.has(key)) {
                    sheets.set(key, sheet);
                    track.append(sheet.element);
                }
                // The pages on screen are drawn first.
                const start = () => sheet.hosts.forEach((host, i) => { remember(host.index); host.draw(fitted[i].width, Math.max(base.scale, 1)); });
                if (at === 0) start();
                else Promise.allSettled(now.map(leafOf)).then(() => sheets.get(key) === sheet && !closed && start());
            }
            const near = new Set(wanted.flatMap(([pages]) => pages));
            const [low, high] = [Math.min(...near) - AHEAD + 1, Math.max(...near) + AHEAD - 1];
            drop(index => index >= low && index <= high);
            for (const index of ready.keys()) if (!leaves.has(index)) ready.delete(index);
            chosen.onPlace(page, now.at(-1) === book.count - 1);
        }

        function current() {
            return sheets.get(spreadAt(page, shape()).join('-'));
        }

        // enlarge
        // Shows the page at a zoom, and draws it sharp again once the fingers rest.
        function enlarge(next, settle = true) {
            const sheet = current();
            if (!sheet) return;
            zoom = next.scale <= 1.01 && settle ? { scale: 1, x: 0, y: 0 } : settle ? keepIn(next, sheet.size, room()) : next;
            sheet.body.style.transform = write(zoom);
            element.classList.toggle('zoomed', zoomed());
            clearTimeout(sharpening);
            sharpening = setTimeout(() => current() === sheet && sheet.hosts.forEach(host => host.draw(host.host.offsetWidth, Math.max(zoom.scale, 1))), 200);
        }

        function rest() {
            clearTimeout(sharpening);
            settled = null;
            element.classList.remove('zoomed');
        }

        // goTo
        // Opens a page. The ones beside this one glide in, and a jump shows at once.
        function goTo(next) {
            const index = clamp(next, 0, book.count - 1);
            const now = spreadAt(page, shape());
            if (index !== page) rest();
            glide(Math.abs(index - now[0]) <= 2 && index !== page);
            page = index;
            drag(0);
            draw();
        }

        function turn(step) {
            const next = nextTo(page, step, shape());
            if (next === null) {
                glide(true);
                drag(0);
                chosen.onEnd(step);
                return;
            }
            goTo(next);
        }

        // ---- Fingers

        const fingers = new Map();
        let start = null;
        let pinch = null;
        let moves = [];
        let tapped = null;
        let waiting = 0;
        const at = event => ({ x: event.clientX, y: event.clientY, time: event.timeStamp });
        const fromMiddle = point => {
            const box = element.getBoundingClientRect();
            return { x: point.x - box.left - box.width / 2, y: point.y - box.top - box.height / 2 };
        };

        function down(event) {
            if (event.button > 0) return;
            // Two pages turned quickly after each other never wait for the first to land.
            element.setPointerCapture(event.pointerId);
            fingers.set(event.pointerId, at(event));
            glide(false);
            if (fingers.size === 1) {
                start = { ...at(event), moved: false, zoom };
                moves = [at(event)];
                return;
            }
            const [a, b] = [...fingers.values()];
            pinch = { apart: Math.max(between(a, b), 1), point: middle(a, b), zoom };
            clearTimeout(waiting);
            drag(0);
        }

        function move(event) {
            if (!fingers.has(event.pointerId)) return;
            fingers.set(event.pointerId, at(event));
            if (pinch && fingers.size >= 2) {
                const [a, b] = [...fingers.values()];
                const point = middle(a, b);
                const scale = clamp(pinch.zoom.scale * between(a, b) / pinch.apart, 0.7, MOST_ZOOM);
                const next = zoomAt(pinch.zoom, scale, fromMiddle(pinch.point));
                enlarge({ scale, x: next.x + point.x - pinch.point.x, y: next.y + point.y - pinch.point.y }, false);
                return;
            }
            if (!start) return;
            const now = at(event);
            const [x, y] = [now.x - start.x, now.y - start.y];
            if (!start.moved && Math.hypot(x, y) < SLOP) return;
            start.moved = true;
            moves.push(now);
            if (moves.length > 6) moves.shift();
            // A page that is larger than the screen moves under the finger first.
            if (start.zoom.scale > 1.01) {
                const wanted = { ...start.zoom, x: start.zoom.x + x, y: start.zoom.y + y };
                enlarge(wanted);
                // Pulled past its edge, an enlarged page starts to turn.
                drag((wanted.x - zoom.x) * 0.6);
                return;
            }
            const next = nextTo(page, (x < 0 ? 1 : -1) * way(), shape());
            drag(Math.abs(x) > Math.abs(y) * 0.6 || start.sideways ? (start.sideways = true, next === null ? x * 0.25 : x) : 0);
        }

        function up(event) {
            if (!fingers.delete(event.pointerId)) return;
            if (pinch) {
                if (fingers.size >= 2) return;
                pinch = null;
                enlarge(zoom.scale < 1 ? { scale: 1, x: 0, y: 0 } : zoom);
                // The finger that stays goes on to move the page.
                const [left] = fingers.values();
                start = left ? { ...left, moved: true, zoom } : null;
                moves = left ? [left] : [];
                return;
            }
            if (!start) return;
            const own = start;
            start = null;
            if (event.type === 'pointercancel') {
                glide(true);
                drag(0);
                return;
            }
            if (!own.moved) {
                if (event.timeStamp - own.time < TAP) tap(at(event), event);
                return;
            }
            const last = moves.at(-1);
            const first = moves.find(point => last.time - point.time < 120) || moves[0];
            const quiet = event.timeStamp - last.time > 80;
            const speed = quiet || last === first ? 0 : (last.x - first.x) / Math.max(last.time - first.time, 1);
            const moved = parseFloat(track.style.getPropertyValue('--drag')) || 0;
            const step = turnOf(moved, own.zoom.scale > 1.01 && Math.abs(moved) < 24 ? 0 : speed, element.clientWidth, chosen.rightToLeft);
            if (step) turn(step);
            else {
                glide(true);
                drag(0);
            }
        }

        function tap(point, event) {
            const box = element.getBoundingClientRect();
            const zone = zoomed() ? 0 : zoneOf(point.x - box.left, box.width, chosen.rightToLeft);
            const double = tapped && point.time - tapped.time < DOUBLE && between(point, tapped) < 40;
            clearTimeout(waiting);
            if (zone) {
                if (!follow(point.x, point.y)) turn(zone);
                return;
            }
            if (double) {
                tapped = null;
                element.classList.add('growing');
                setTimeout(() => element.classList.remove('growing'), GLIDE);
                enlarge(zoomed() ? baseOf(current().size) : zoomAt(zoom, zoom.scale * TAP_ZOOM, fromMiddle(point)));
                return;
            }
            tapped = point;
            // A second tap may still make it a double one.
            waiting = setTimeout(() => { if (!closed && !follow(point.x, point.y)) chosen.onTap(event.pointerType); }, DOUBLE);
        }

        const zoomed = () => zoom.scale > baseOf(current()?.size || { width: 1, height: 1 }).scale * 1.05;
        let rolled = 0;
        let restedAt = 0;
        function wheel(event) {
            event.preventDefault();
            if (event.ctrlKey) {
                enlarge(zoomAt(zoom, clamp(zoom.scale * Math.exp(-event.deltaY / 100), 1, MOST_ZOOM), fromMiddle({ x: event.clientX, y: event.clientY })));
                return;
            }
            // A page that fills the screen moves to its end before the wheel turns it.
            const wanted = keepIn({ ...zoom, x: zoom.x - event.deltaX, y: zoom.y - event.deltaY }, current().size, room());
            if (zoomed() || Math.hypot(wanted.x - zoom.x, wanted.y - zoom.y) > 1) {
                enlarge({ ...zoom, x: zoom.x - event.deltaX, y: zoom.y - event.deltaY });
                return;
            }
            // One turn for one push, however long a trackpad keeps rolling.
            if (event.timeStamp - restedAt < 350) return;
            const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
            rolled += sideways ? event.deltaX * way() : event.deltaY;
            if (Math.abs(rolled) < 50) return;
            restedAt = event.timeStamp;
            turn(rolled > 0 ? 1 : -1);
            rolled = 0;
        }

        const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up };
        for (const [name, run] of Object.entries(listeners)) element.addEventListener(name, run);
        element.addEventListener('wheel', wheel, { passive: false });
        element.replaceChildren(track);
        return {
            scroll: false, two, draw, turn, goTo,
            learned: index => {
                // A size that changes what stands beside what, or how large it is, has the pages laid out again.
                if ([...sheets.values()].some(sheet => sheet.pages.includes(index))) draw();
            },
            refit: () => { rest(); draw(); },
            wake: () => {
                fingers.clear();
                start = pinch = null;
                sheets.forEach(sheet => sheet.hosts.forEach(host => { host.again(); host.refresh(); }));
                glide(false);
                drag(0);
                draw();
            },
            resize: () => { rest(); glide(false); drag(0); draw(); },
            step: direction => turn(direction),
            zoom: by => enlarge(zoomAt(zoom, clamp(by ? zoom.scale * by : baseOf(current().size).scale, 1, MOST_ZOOM), { x: 0, y: 0 })),
            stop: () => {
                clearTimeout(waiting);
                clearTimeout(sharpening);
                for (const [name, run] of Object.entries(listeners)) element.removeEventListener(name, run);
                element.removeEventListener('wheel', wheel);
                element.classList.remove('zoomed');
                sheets.forEach(sheet => sheet.hosts.forEach(host => host.clear()));
            }
        };
    }

    // ---- Pages that scroll

    function scrolling() {
        const hosts = Array.from({ length: book.count }, (_, index) => makeHost(index));
        const strip = h('div', { className: 'strip' }, hosts.map(({ host }) => host), h('div', { className: 'after' }, h('button', { type: 'button', className: 'button', onclick: () => chosen.onEnd(1) }, t('Done'))));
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
                    remember(index);
                    hosts[index].again();
                    hosts[index].draw(entry.target.clientWidth);
                } else if (near.delete(index)) hosts[index].clear();
            }
            drop(index => near.has(index));
            for (const index of ready.keys()) if (!leaves.has(index)) ready.delete(index);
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
            page = last ? book.count - 1 : low;
            inside = clamp((line - hosts[page].host.offsetTop) / Math.max(hosts[page].host.offsetHeight, 1), 0, 1);
            chosen.onPlace(page, last);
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
            const wanted = clamp(next, 1, 4);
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
            waiting = setTimeout(() => { if (!closed && !follow(event.clientX, event.clientY)) chosen.onTap(event.pointerType); }, DOUBLE);
        }

        function wheel(event) {
            if (!event.ctrlKey) return;
            event.preventDefault();
            enlarge(scale * Math.exp(-event.deltaY / 100), { x: event.clientX, y: event.clientY });
        }

        function goTo(next, smooth) {
            page = clamp(next, 0, book.count - 1);
            scroller.scrollTo({ top: hosts[page].host.offsetTop - parseFloat(getComputedStyle(strip).paddingTop), behavior: smooth && !isStill() ? 'smooth' : 'instant' });
            chosen.onPlace(page, page === book.count - 1);
        }

        scroller.addEventListener('scroll', () => { moving ||= requestAnimationFrame(() => { moving = 0; if (!closed) tell(); }); }, { passive: true });
        for (const name of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) scroller.addEventListener(name, touch, { passive: false });
        scroller.addEventListener('click', click);
        scroller.addEventListener('wheel', wheel, { passive: false });
        element.replaceChildren(scroller);
        hosts.forEach(({ host }) => watcher.observe(host));
        // The scroller has a size once it is on the page.
        return {
            scroll: true, two: false, goTo: next => goTo(next, false), turn: step => goTo(page + step, true),
            draw: () => { goTo(page, false); },
            learned: index => {
                hold(() => {
                    // Pages that have not been read are taken to be like the first that was.
                    if (sizes.size === 1) hosts.forEach((_, i) => shapeHost(i));
                    else shapeHost(index);
                });
                if (near.has(index)) hosts[index].draw(hosts[index].host.clientWidth);
            },
            wake: () => { near.forEach(index => { hosts[index].again(); hosts[index].refresh(); }); redraw(); },
            // The same part of the page stays in the middle of a screen that changed its size.
            resize: () => {
                const { host } = hosts[page];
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

    // ---- Together

    // arrange
    // Lays the book out for the screen it is on, and starts over only when the way it is shown changed.
    let laid = '';
    function arrange() {
        if (closed || !element.clientWidth) return;
        const { width, height } = sizeOf(page);
        const { scroll, two } = layoutFor({ width: element.clientWidth, height: element.clientHeight }, width / height, chosen);
        const next = [scroll, two, chosen.rightToLeft].join();
        if (next === laid) {
            shown.resize();
            return;
        }
        laid = next;
        if (shown) {
            shown.stop();
            drop(() => false);
            ready.clear();
        }
        element.classList.toggle('scrolls', scroll);
        shown = scroll ? scrolling() : turning(two);
        shown.draw();
    }
    // The first page's shape decides how the book is shown.
    const first = leafOf(page).catch(() => undefined);
    let resizing = 0;
    const observer = new ResizeObserver(() => { clearTimeout(resizing); resizing = setTimeout(arrange, laid ? 120 : 0); });
    first.then(() => { if (!closed) observer.observe(element); });
    // Safari zooms the whole page with two fingers unless it is told not to.
    element.addEventListener('gesturestart', event => event.preventDefault());

    return {
        element,
        turn: step => shown?.turn(step),
        step: direction => shown?.step(direction),
        goTo: next => { page = next; shown?.goTo(next); },
        zoom: by => shown?.zoom(by),
        set: next => { chosen = { ...chosen, ...next }; arrange(); },
        // wake
        // Draws the pages again after the app was out of sight.
        wake: () => shown?.wake(),
        get scrolls() { return !!shown?.scroll; },
        close: () => {
            closed = true;
            observer.disconnect();
            shown?.stop();
            drop(() => false);
        }
    };
}
