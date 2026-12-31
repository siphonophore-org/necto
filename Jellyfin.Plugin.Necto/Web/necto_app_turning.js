// necto_app_turning.js
// Lays the pages of a book out as sheets that turn: one page or two at a time, with the ones beside them ready.

import { h, isStill } from './core.js?v={{VERSION}}';
import { MOST_ZOOM, followFingers } from './fingers.js?v={{VERSION}}';
import { clamp, fillAt, fitIn, frameAt, isWide, keepIn, nextStop, rollFrames, rollTo, spreadAt, springFrames, zoomAt } from './leaves.js?v={{VERSION}}';

const GROW = 250;
const FRAME = 1000 / 60;
// The pages kept ready on each side of the ones that show.
const AHEAD = 2;

// turningOf
// Draws the sheets, and moves them.
//
// Inputs
// paper [object]: The book's pages, as paperOf holds them.
// two [boolean]: Whether pages stand side by side.
//
// Output
// [object]: What pagesView asks of a layout.
export function turningOf(paper, two) {
    const { book, element, drop, leafOf, sizeOf } = paper;
    const track = h('div', { className: 'sheets' });
    const sheets = new Map();
    const room = () => {
        const style = getComputedStyle(element);
        const side = name => parseFloat(style['padding' + name]) || 0;
        return { width: Math.max(element.clientWidth - side('Left') - side('Right'), 1), height: Math.max(element.clientHeight - side('Top') - side('Bottom'), 1) };
    };
    const wide = index => paper.knows(index) && isWide(sizeOf(index));
    const shape = () => ({
        count: book.count, two, pairsFrom: paper.chosen.pair === 'Shift' ? 1 - book.pairsFrom : book.pairsFrom, alone: index => book.alone(index) || wide(index),
        // A wide page is only split where the screen is a tall one.
        split: index => paper.chosen.split && !two && wide(index) && room().height > room().width
    });
    const way = () => (paper.chosen.rightToLeft ? -1 : 1);
    let zoom = { scale: 1, x: 0, y: 0 };
    // The sheet the zoom belongs to.
    let settled = null;
    let sharpening = 0;
    // The half of a split page that shows, and the way the reader came to it.
    let part = 0;
    let came = 1;

    // baseOf
    // How a page is shown before it is enlarged: whole, or filling the screen.
    const baseOf = size => (paper.chosen.fit === 'Fill' ? fillAt(size, room(), paper.chosen.rightToLeft) : { scale: 1, x: 0, y: 0 });
    const write = ({ scale, x, y }) => (scale === 1 ? '' : 'translate(' + x + 'px, ' + y + 'px) scale(' + scale + ')');

    // place
    // Puts the sheets a distance from where they rest.
    let offset = 0;
    let running = null;
    const looks = distance => (paper.chosen.motion === 'Flip' ? { '--turn': clamp(distance / Math.max(element.clientWidth, 1) * way(), -1, 1) } : { transform: 'translate3d(' + distance + 'px, 0, 0)' });
    function place(distance) {
        running?.motion.cancel();
        running = null;
        offset = distance;
        for (const [name, value] of Object.entries(looks(distance))) track.style.setProperty(name, value);
    }

    // where
    // Says how far the sheets are from where they rest, also while they move.
    const where = () => (running ? frameAt(running.frames, (running.motion.currentTime ?? 0) / running.pace) : offset);

    // land
    // Lets the sheets move on to where they rest, from where they are and as fast as they were let go. The browser moves them by itself, so they never wait for a page that is being drawn.
    function land(from, speed = 0) {
        place(0);
        if (Math.abs(from) < 1 || isStill() || paper.chosen.motion === 'None') {
            rested();
            return;
        }
        const frames = springFrames(from, speed);
        // A page that folds over takes a little longer than one that slides.
        const pace = paper.chosen.motion === 'Flip' ? 1.5 : 1;
        const motion = track.animate(frames.map(looks), { duration: (frames.length - 1) * FRAME * pace, easing: 'linear' });
        running = { frames, motion, pace };
        motion.onfinish = () => {
            if (running?.motion !== motion) return;
            running = null;
            rested();
        };
    }

    // later
    // Draws the pages beside this one once the sheets rest, so a moving page is never held up.
    let later = [];
    function rested() {
        const steps = later;
        later = [];
        steps.forEach(step => step());
    }

    const keyOf = (pages, half) => pages.join('-') + (half === null ? '' : '/' + half);
    function makeSheet(pages) {
        const hosts = pages.map(paper.makeHost);
        hosts.forEach(({ host, index }) => { host.dataset.page = index; });
        const body = h('div', { className: 'spread' }, (paper.chosen.rightToLeft ? [...hosts].reverse() : hosts).map(({ host }) => host));
        return { pages, hosts, body, element: h('div', { className: 'sheet' }, body), size: { width: 0, height: 0 } };
    }

    // draw
    // Shows the current pages with the ones before and after them beside, so a turn has nothing to wait for.
    function draw() {
        if (paper.closed) return;
        track.classList.toggle('flips', paper.chosen.motion === 'Flip');
        track.style.setProperty('--way', way());
        const rules = shape();
        const now = spreadAt(paper.page, rules);
        paper.page = now[0];
        if (!rules.split(paper.page)) part = 0;
        const from = { page: paper.page, part };
        const [before, after] = [nextStop(from, -1, rules), nextStop(from, 1, rules)];
        // What is two turns away stays while it is still on its way out.
        const far = [after && nextStop(after, 1, rules), before && nextStop(before, -1, rules)];
        const stop = (found, at) => found && { pages: spreadAt(found.page, rules), half: rules.split(found.page) ? found.part : null, at };
        const wanted = [stop(from, 0), stop(after, 1), stop(before, -1)].filter(Boolean);
        const leaving = new Map([stop(far[0], 2), stop(far[1], -2)].filter(Boolean).map(({ pages, half, at }) => [keyOf(pages, half), at]));
        const keys = new Set(wanted.map(({ pages, half }) => keyOf(pages, half)));
        for (const [key, sheet] of sheets) {
            if (keys.has(key)) continue;
            if (leaving.has(key) && where() && paper.chosen.motion !== 'Flip') {
                sheet.element.style.setProperty('--at', leaving.get(key) * way());
                continue;
            }
            sheet.element.remove();
            sheet.hosts.forEach(host => host.clear());
            sheets.delete(key);
        }
        const space = room();
        for (const { pages, half, at } of wanted) {
            const key = keyOf(pages, half);
            const sheet = sheets.get(key) || makeSheet(pages);
            sheet.element.style.setProperty('--at', at * way());
            sheet.element.dataset.side = at < 0 ? 'before' : at > 0 ? 'after' : 'now';
            sheet.element.inert = at !== 0;
            sheet.element.toggleAttribute('data-now', at === 0);
            const halved = half === null ? 1 : 2;
            const fitted = fitIn(pages.map(index => ({ width: sizeOf(index).width / halved, height: sizeOf(index).height })), space);
            sheet.size = { width: fitted.reduce((sum, { width }) => sum + width, 0), height: fitted[0].height };
            sheet.body.classList.toggle('half', halved === 2);
            sheet.body.style.width = halved === 2 ? sheet.size.width + 'px' : '';
            sheet.hosts.forEach((host, i) => {
                host.host.style.width = fitted[i].width * halved + 'px';
                host.host.style.height = fitted[i].height + 'px';
                host.host.style.marginLeft = halved === 2 && (half === 1) !== !!paper.chosen.rightToLeft ? -fitted[i].width + 'px' : '';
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
            const start = () => sheet.hosts.forEach((host, i) => host.draw(fitted[i].width * halved, Math.max(base.scale, 1)));
            const soon = () => Promise.allSettled(now.map(leafOf)).then(() => sheets.get(key) === sheet && !paper.closed && start());
            if (at === 0) start();
            else if (running) later.push(soon);
            else soon();
        }
        const near = wanted.flatMap(({ pages }) => pages);
        const [low, high] = [Math.min(...near) - AHEAD + 1, Math.max(...near) + AHEAD - 1];
        drop(index => index >= low && index <= high);
        paper.chosen.onPlace(paper.page, now.at(-1) === book.count - 1 && !nextStop(from, 1, rules));
    }

    function current() {
        return sheets.get(keyOf(spreadAt(paper.page, shape()), shape().split(paper.page) ? part : null));
    }

    // roll
    // Lets an enlarged page that was flicked move on by itself, up to its edge.
    let rolling = null;
    function roll(speed) {
        const sheet = current();
        const from = zoom;
        const to = keepIn({ ...zoom, x: rollTo(zoom.x, speed.x), y: rollTo(zoom.y, speed.y) }, sheet.size, room());
        if (isStill() || Math.hypot(to.x - from.x, to.y - from.y) < 2) return;
        const [across, down] = [rollFrames(from.x, to.x, speed.x), rollFrames(from.y, to.y, speed.y)];
        const frames = Array.from({ length: Math.max(across.length, down.length) }, (_, i) => ({ ...from, x: across[i] ?? to.x, y: down[i] ?? to.y }));
        enlarge(to);
        const motion = sheet.body.animate(frames.map(at => ({ transform: write(at) || 'none' })), { duration: (frames.length - 1) * FRAME, easing: 'linear' });
        rolling = {
            cancel: () => motion.cancel(),
            at: () => frames[clamp(Math.round((motion.currentTime ?? 0) / FRAME), 0, frames.length - 1)]
        };
        motion.onfinish = () => { rolling = null; };
    }

    // grow
    // Shows the page at a zoom it grows or shrinks to.
    let growing = 0;
    function grow(next) {
        element.classList.add('growing');
        clearTimeout(growing);
        growing = setTimeout(() => element.classList.remove('growing'), GROW);
        enlarge(next);
    }

    // enlarge
    // Shows the page at a zoom, and draws it sharp again once the fingers rest.
    function enlarge(next, settle = true) {
        const sheet = current();
        if (!sheet) return;
        rolling?.cancel();
        rolling = null;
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
    // Opens a page at once.
    function goTo(next) {
        const index = clamp(next, 0, book.count - 1);
        if (index !== paper.page) rest();
        paper.page = index;
        part = 0;
        came = 1;
        place(0);
        draw();
        rested();
    }

    // turn
    // Goes on or back by a page, which moves in from where the last one is and as fast as the finger went.
    function turn(step, speed = 0) {
        const next = nextStop({ page: paper.page, part }, step, shape());
        const from = where();
        if (next === null) {
            land(from, speed);
            paper.chosen.onEnd(step);
            return;
        }
        rest();
        ({ page: paper.page, part } = next);
        came = step;
        const width = element.clientWidth;
        // The sheets stand where they were, counted from the page that is next.
        const start = clamp(from + step * way() * width, -2 * width, 2 * width);
        place(start);
        land(start, speed);
        draw();
    }

    const zoomed = () => zoom.scale > baseOf(current()?.size || { width: 1, height: 1 }).scale * 1.05;
    element.replaceChildren(track);
    const fingers = followFingers(paper, {
        way, room, where, place, land, turn, enlarge, grow, roll, zoomed,
        zoom: () => zoom,
        size: () => current().size,
        base: () => baseOf(current().size),
        // hold
        // Keeps what moves by itself under the finger that catches it, and says where the sheets are.
        hold: () => {
            place(where());
            if (rolling) enlarge(rolling.at());
            return offset;
        },
        next: step => nextStop({ page: paper.page, part }, step, shape())
    });

    return {
        scroll: false, two, draw, turn, goTo,
        learned: (index, first) => {
            // A split page the reader came back to opens on its second half, also when it was only read now.
            if (first && index === paper.page && came < 0 && shape().split(paper.page)) part = 1;
            // A size that changes what stands beside what, or how large it is, has the pages laid out again.
            if ([...sheets.values()].some(sheet => sheet.pages.includes(index))) draw();
        },
        wake: () => {
            fingers.forget();
            sheets.forEach(sheet => sheet.hosts.forEach(host => { host.again(); host.refresh(); }));
            place(0);
            draw();
        },
        resize: () => { rest(); place(0); draw(); },
        step: turn,
        zoom: by => grow(zoomAt(zoom, clamp(by ? zoom.scale * by : baseOf(current().size).scale, 1, MOST_ZOOM), { x: 0, y: 0 })),
        stop: () => {
            running?.motion.cancel();
            clearTimeout(sharpening);
            fingers.stop();
            element.classList.remove('zoomed');
            sheets.forEach(sheet => sheet.hosts.forEach(host => host.clear()));
        }
    };
}
