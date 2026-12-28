// necto_app_charts.js
// The charts of a Chart block: bars, a ring, and a line, each with its values in writing.

import { h, t } from './core.js?v={{VERSION}}';
import { text } from './template.js?v={{VERSION}}';

const SVG = 'http://www.w3.org/2000/svg';
// A ring tells five colors apart. What is left goes together.
const MOST_PARTS = 5;
const [WIDTH, HEIGHT, PAD] = [600, 180, 8];

function svg(tag, props, ...children) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(props)) element.setAttribute(key, value);
    element.append(...children);
    return element;
}

const written = point => point.note || point.value.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 2 });

// drawBars
// One bar for each point, with its name before it and its value after it.
function drawBars(points) {
    const most = Math.max(...points.map(point => point.value), 0);
    return h('div', { className: 'bars', role: 'list' }, points.map(point => {
        const fill = h('i');
        fill.style.width = (most ? Math.max(point.value / most, 0) * 100 : 0) + '%';
        return h('div', { role: 'listitem' }, h('span', { className: 'name' }, point.label), h('span', { className: 'track' }, fill), h('span', { className: 'quiet' }, written(point)));
    }));
}

// partsOf
// The parts of a ring, the largest first, with every small one put together as Other.
export function partsOf(points, other) {
    const all = points.filter(point => point.value > 0).sort((a, b) => b.value - a.value);
    if (all.length <= MOST_PARTS + 1) return all.map((point, i) => ({ ...point, slot: i < MOST_PARTS ? i + 1 : 0 }));
    return [...all.slice(0, MOST_PARTS).map((point, i) => ({ ...point, slot: i + 1 })), { label: other, value: all.slice(MOST_PARTS).reduce((sum, point) => sum + point.value, 0), slot: 0 }];
}

// drawDonut
// A ring with a part for each point, and a list that names them.
function drawDonut(points) {
    const parts = partsOf(points, t('Other'));
    const sum = parts.reduce((total, part) => total + part.value, 0);
    const [radius, round] = [40, 2 * Math.PI * 40];
    let from = 0;
    const share = part => (part.value / sum).toLocaleString(document.documentElement.lang || undefined, { style: 'percent' });
    const ring = svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' }, ...parts.map(part => {
        const long = part.value / sum * round;
        const arc = svg('circle', { cx: 50, cy: 50, r: radius, fill: 'none', 'stroke-width': 14, class: 'slot-' + part.slot, 'stroke-dasharray': Math.max(long - (parts.length > 1 ? 1.5 : 0), 0.5) + ' ' + round, 'stroke-dashoffset': -from });
        from += long;
        arc.append(svg('title', {}, part.label + ' ' + share(part)));
        return arc;
    }));
    return h('div', { className: 'donut' }, ring, h('div', { className: 'legend', role: 'list' }, parts.map(part => h('div', { role: 'listitem' },
        h('i', { className: 'slot-' + part.slot, 'aria-hidden': 'true' }), h('span', { className: 'name' }, part.label), h('span', { className: 'quiet' }, written(part) + ' · ' + share(part))))));
}

// drawLine
// A line through the points, which names the one under the pointer.
function drawLine(points) {
    const values = points.map(point => point.value);
    const [least, most] = [Math.min(...values, 0), Math.max(...values, 0)];
    const x = i => (points.length > 1 ? PAD + i / (points.length - 1) * (WIDTH - 2 * PAD) : WIDTH / 2);
    const y = value => HEIGHT - PAD - (value - least) / (most - least || 1) * (HEIGHT - 2 * PAD);
    const way = points.map((point, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(point.value).toFixed(1)).join('');
    const cross = svg('line', { y1: PAD, y2: HEIGHT - PAD, class: 'cross', visibility: 'hidden' });
    const mark = h('i', { className: 'point', hidden: true });
    const said = h('div', { className: 'said small' });
    const plot = svg('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
        svg('line', { x1: PAD, x2: WIDTH - PAD, y1: y(0), y2: y(0), class: 'axis' }), svg('path', { d: way + `L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`, class: 'area' }), svg('path', { d: way, class: 'way' }), cross);
    const show = i => {
        const point = points[i];
        said.replaceChildren(h('b', {}, written(point)), ' ', h('span', { className: 'quiet' }, point.label));
        for (const end of ['x1', 'x2']) cross.setAttribute(end, x(i));
        mark.style.left = x(i) / WIDTH * 100 + '%';
        mark.style.top = y(point.value) / HEIGHT * 100 + '%';
    };
    const held = on => { mark.hidden = !on; cross.setAttribute('visibility', on ? 'visible' : 'hidden'); if (!on) show(points.length - 1); };
    const area = h('div', {
        className: 'plot',
        onpointermove: event => { const box = area.getBoundingClientRect(); held(true); show(Math.min(Math.max(Math.round((event.clientX - box.left) / box.width * (points.length - 1)), 0), points.length - 1)); },
        onpointerleave: () => held(false)
    }, plot, mark);
    show(points.length - 1);
    return h('div', { className: 'lined' }, said, area, h('div', { className: 'ends quiet small' }, h('span', {}, points[0].label), points.length > 1 && h('span', {}, points.at(-1).label)),
        // A table is as wide as its longest name whatever it is told, so what holds it is hidden.
        h('div', { className: 'unseen' }, h('table', {}, points.map(point => h('tr', {}, h('th', { scope: 'row' }, point.label), h('td', {}, written(point)))))));
}

// drawChart
// Draws a chart.
//
// Inputs
// kind [string]: Bars, Donut, or Line.
// points [Array<object>]: Each point's label, its value, and a note to show in place of the value.
//
// Output
// [HTMLElement]: The chart.
export function drawChart(kind, points) {
    const known = points.map(point => ({ ...point, label: text(point.label) })).filter(point => Number.isFinite(point.value));
    if (!known.length || (kind === 'Donut' && !known.some(point => point.value > 0))) return h('p', { className: 'quiet' }, t('NothingHere'));
    return { Donut: drawDonut, Line: drawLine }[kind]?.(known) || drawBars(known);
}
