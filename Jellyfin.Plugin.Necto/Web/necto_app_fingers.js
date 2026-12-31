// necto_app_fingers.js
// Follows the fingers, the mouse, and the wheel on pages that turn, and says what each of them does.

import { DOUBLE, WHEEL_REST, between, clamp, keepIn, middle, speedOf, stretchOf, turnOf, wheelTurns, zoneOf, zoomAt } from './leaves.js?v={{VERSION}}';

export const MOST_ZOOM = 6;
const TAP_ZOOM = 2.5;
const SLOP = 8;
const TAP = 400;

// followFingers
// Moves the sheets with what touches them.
//
// Inputs
// paper [object]: The book's pages, as paperOf holds them.
// sheets [object]: What the sheets offer: where they are, how far they are enlarged, and what moves them.
//
// Output
// [object]: forget, for fingers that are gone, and stop.
export function followFingers(paper, sheets) {
    const { element } = paper;
    const { way, room, where, place, land, turn, enlarge, grow, roll, zoomed } = sheets;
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
        element.setPointerCapture(event.pointerId);
        fingers.set(event.pointerId, at(event));
        // A page on its way stays under the finger that catches it.
        const from = sheets.hold();
        if (fingers.size === 1) {
            start = { ...at(event), moved: false, zoom: sheets.zoom(), from };
            moves = [at(event)];
            return;
        }
        const [a, b] = [...fingers.values()];
        pinch = { apart: Math.max(between(a, b), 1), point: middle(a, b), zoom: sheets.zoom() };
        clearTimeout(waiting);
        place(0);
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
        if (!start.moved) {
            const [x, y] = [now.x - start.x, now.y - start.y];
            const far = Math.hypot(x, y);
            if (far < SLOP) return;
            // What told a drag from a tap is not part of the drag, so the page never jumps.
            Object.assign(start, { moved: true, x: start.x + x / far * SLOP, y: start.y + y / far * SLOP, sideways: Math.abs(x) > Math.abs(y) * 0.8 });
        }
        const [x, y] = [now.x - start.x, now.y - start.y];
        moves.push(now);
        if (moves.length > 8) moves.shift();
        // A page that is larger than the screen moves under the finger first.
        if (start.zoom.scale > 1.01) {
            const wanted = { ...start.zoom, x: start.zoom.x + x, y: start.zoom.y + y };
            enlarge(wanted);
            // Pulled past its edge, an enlarged page starts to turn.
            pull(wanted.x - sheets.zoom().x);
            return;
        }
        pull(start.sideways ? x : 0);
    }

    // pull
    // Moves the sheets with a finger, less so where there is no other page.
    function pull(distance) {
        start.pulled = distance;
        const to = start.from + distance;
        const next = to && sheets.next((to < 0 ? 1 : -1) * way());
        place(next === null ? stretchOf(to, element.clientWidth) : to);
    }

    function up(event) {
        if (!fingers.delete(event.pointerId)) return;
        if (pinch) {
            if (fingers.size >= 2) return;
            pinch = null;
            grow(sheets.zoom().scale < 1 ? { scale: 1, x: 0, y: 0 } : sheets.zoom());
            // The finger that stays goes on to move the page.
            const [left] = fingers.values();
            start = left ? { ...left, moved: true, zoom: sheets.zoom(), from: 0, sideways: true } : null;
            moves = left ? [left] : [];
            return;
        }
        if (!start) return;
        const own = start;
        start = null;
        if (event.type === 'pointercancel') {
            land(where());
            return;
        }
        if (!own.moved) {
            land(where());
            if (event.timeStamp - own.time < TAP) tap(at(event), event);
            return;
        }
        const speed = speedOf(moves, event.timeStamp);
        const pulled = own.pulled || 0;
        const enlarged = own.zoom.scale > 1.01;
        // A page that was caught counts from where it was going, so quick swipes each turn one.
        const step = turnOf(pulled, enlarged && Math.abs(pulled) < 40 ? 0 : speed.x, element.clientWidth, paper.chosen.rightToLeft);
        if (step && sheets.next(step)) turn(step, speed.x);
        else {
            land(where(), pulled ? speed.x : 0);
            if (step) paper.chosen.onEnd(step);
            else if (enlarged) roll(speed);
        }
    }

    function tap(point, event) {
        const box = element.getBoundingClientRect();
        const zone = zoomed() ? 0 : zoneOf(point.x - box.left, box.width, paper.chosen.rightToLeft, paper.chosen.taps);
        const double = tapped && point.time - tapped.time < DOUBLE && between(point, tapped) < 40;
        clearTimeout(waiting);
        if (zone) {
            if (!paper.follow(point.x, point.y)) turn(zone);
            return;
        }
        if (double) {
            tapped = null;
            grow(zoomed() ? sheets.base() : zoomAt(sheets.zoom(), sheets.zoom().scale * TAP_ZOOM, fromMiddle(point)));
            return;
        }
        tapped = point;
        // A second tap may still make it a double one.
        waiting = setTimeout(() => { if (!paper.closed && !paper.follow(point.x, point.y)) paper.chosen.onTap(event.pointerType); }, DOUBLE);
    }

    const turns = wheelTurns();
    let [wheeled, pans] = [-Infinity, false];
    function wheel(event) {
        event.preventDefault();
        const zoom = sheets.zoom();
        if (event.ctrlKey) {
            enlarge(zoomAt(zoom, clamp(zoom.scale * Math.exp(-event.deltaY / 100), 1, MOST_ZOOM), fromMiddle({ x: event.clientX, y: event.clientY })));
            return;
        }
        // A page that fills the screen moves to its end before the wheel turns it.
        const wanted = keepIn({ ...zoom, x: zoom.x - event.deltaX, y: zoom.y - event.deltaY }, sheets.size(), room());
        // One push does one thing: it moves the page, or it turns it.
        if (event.timeStamp - wheeled > WHEEL_REST) pans = zoomed() || Math.hypot(wanted.x - zoom.x, wanted.y - zoom.y) > 1;
        wheeled = event.timeStamp;
        if (pans) {
            enlarge({ ...zoom, x: zoom.x - event.deltaX, y: zoom.y - event.deltaY });
            return;
        }
        const step = turns(Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX * way() : event.deltaY, event.timeStamp);
        if (step) turn(step);
    }

    const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up };
    for (const [name, run] of Object.entries(listeners)) element.addEventListener(name, run);
    element.addEventListener('wheel', wheel, { passive: false });
    return {
        // forget
        // Lets go of fingers whose end the page never heard of.
        forget: () => {
            fingers.clear();
            start = pinch = null;
        },
        stop: () => {
            clearTimeout(waiting);
            for (const [name, run] of Object.entries(listeners)) element.removeEventListener(name, run);
            element.removeEventListener('wheel', wheel);
        }
    };
}
