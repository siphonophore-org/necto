// necto_app_services.js
// The blocks that show and run an app's calls. A call goes to the server by its id alone, which knows the service, the
// login, and what to send. These blocks read themselves again while they are on screen.

import { HttpError, PREVIEW, ask, bus, go, h, icon, iconButton, layout, menuSheet, progressBar, server, session, sheet, t, tell, toast } from './core.js?v={{VERSION}}';
import { drawChart } from './charts.js?v={{VERSION}}';
import { createForm } from './form.js?v={{VERSION}}';
import { blank, failed, setOffline } from './items.js?v={{VERSION}}';
import { safeLink } from './query.js?v={{VERSION}}';
import { fill, fillLine, holds, shareOf, text } from './template.js?v={{VERSION}}';

const PATIENCE = 40000;
const FRESH = 1000;
const STAYS = 6000;
// The most rows drawn at once. A search reaches the rest.
const MOST_ROWS = 100;
const BESIDE = 2;
// How long a search waits for the next letter, in milliseconds.
const TYPING = 400;

// ---- Calls

// runCall
// Runs a call.
//
// Inputs
// id [string]: The call.
// row [object]: The row whose button ran it, or nothing.
// values [object]: What was entered in its form, or nothing.
//
// Output
// [Promise<object>]: Ok, Error, and Items, Data, or Parts.
function runCall(id, row, values) {
    const data = { Row: row || null, Values: values || null };
    // The builder's app may not be saved yet, so the call goes with all of it.
    return PREVIEW ? server.own('Necto/Apps/Try', { method: 'POST', data: { App: layout.Whole, CallId: id, ...data }, timeout: PATIENCE })
        : server.own('app/' + location.pathname.split('/').at(-2) + '/call/' + id, { method: 'POST', data, timeout: PATIENCE });
}

const reading = new Map();

// readCall
// Runs a call that only reads. Blocks that ask for the same one together share its answer.
function readCall(id) {
    const known = reading.get(id);
    if (known && Date.now() - known.at < FRESH) return known.answer;
    const answer = runCall(id);
    reading.set(id, { at: Date.now(), answer });
    return answer;
}

// scopeOf
// What the texts of a tile are read from: the answer itself, or its rows and how many there are.
function scopeOf(answer) {
    if (answer.Items) return { items: answer.Items, count: answer.Items.length, first: answer.Items[0] };
    return answer.Data !== null && typeof answer.Data === 'object' ? answer.Data : { value: answer.Data };
}

// ---- Live blocks

// live
// A block that reads itself again while it is on screen, and rests while it is not.
//
// Inputs
// block [object]: The block, with Refresh in seconds.
// parts [Array<HTMLElement>]: What is in it.
// read [function]: Reads and draws it, and answers whether there is anything to show.
//
// Output
// [object]: The block's element, its refresh, its update, and its state.
export function live(block, parts, read) {
    const problem = h('div', { className: 'problem', hidden: true });
    const element = h('section', { className: 'block' }, parts, problem);
    const made = { element, refresh, update, state: 'waiting', error: null };
    let timer = 0;
    let busy = null;
    let resting = true;
    let wanted = false;
    let drawn = false;
    let old = false;
    function refresh() {
        old = false;
        if (busy) {
            // Something changed while it was read, so what comes back may already be old.
            wanted = true;
            return busy;
        }
        clearTimeout(timer);
        resting = false;
        busy = once().finally(() => {
            busy = null;
            if (wanted) {
                wanted = false;
                return refresh();
            }
            if (block.Refresh > 0) timer = setTimeout(() => (element.isConnected && !document.hidden && session ? refresh() : resting = true), block.Refresh * 1000);
            return undefined;
        });
        return busy;
    }
    async function once() {
        try {
            made.state = await read() ? 'shown' : 'empty';
            made.error = null;
            drawn = true;
            problem.hidden = true;
            element.classList.remove('stale');
            [...element.children].forEach(child => { if (child !== problem && !child.classList.contains('head')) child.hidden = false; });
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError) && !(error instanceof CallError)) setOffline(true);
            // What was read last stays, marked as old.
            element.classList.add('stale');
            if (drawn && !block.Finds) return;
            made.state = 'failed';
            made.error = error;
            [...element.children].forEach(child => { if (child !== problem && !child.matches('.head, .finder')) child.hidden = true; });
            problem.hidden = false;
            problem.replaceChildren(error instanceof CallError ? blank('problem', error.message, '', { label: t('Retry'), select: refresh }) : failed(error, refresh));
        }
        element.hidden = made.state === 'empty';
        element.dispatchEvent(new Event('blockchange', { bubbles: true }));
    }
    function update() {
        if (old || (resting && block.Refresh > 0)) refresh();
    }
    // A block on another screen waits until that opens.
    bus.addEventListener('called', () => { if (element.isConnected) refresh(); else old = true; });
    return made;
}

// CallError
// A call the service refused, with its own reason.
class CallError extends Error {}

async function rowsOf(id, values, row) {
    const answer = await (values || row ? runCall(id, row, values) : readCall(id));
    if (!answer.Ok) throw new CallError(answer.Error);
    return answer.Items || (Array.isArray(answer.Data) ? answer.Data : answer.Data === null ? [] : [answer.Data]);
}

// ---- Buttons

// runAction
// Does what a button says: opens its form, asks, runs its call, and says what came of it.
//
// Inputs
// action [object]: The button, as the app keeps it.
// row [object]: The row it is on, or nothing.
async function runAction(action, row) {
    const scope = row || {};
    if (action.Does === 'Screen') {
        if (action.ScreenId) go('#/screen/' + action.ScreenId);
        return;
    }
    if (action.Does === 'Link') {
        const link = safeLink(fill(action.Url, scope));
        if (link) window.open(link, '_blank', 'noopener,noreferrer');
        return;
    }
    if (action.Fields.length) {
        openForm(action, row);
        return;
    }
    if ((action.Ask || action.Style === 'Destructive') && !await ask(fill(action.Ask, scope) || t('AskFirst', action.Label), action.Ask ? '' : text(titleOf(row)), action.Label)) return;
    const answer = await send(action, row);
    toast(answer.Ok ? fill(action.Done, scope) || t('Done') : answer.Error);
}

const titleOf = row => row?.name ?? row?.title ?? row?.record?.label ?? '';

// send
// Runs a button's call, and has every live block read itself again.
async function send(action, row, values) {
    if (PREVIEW) return { Ok: false, Error: t('CallInPreview') };
    try {
        const answer = await runCall(action.CallId, row, values);
        reading.clear();
        tell('called');
        return answer;
    } catch (error) {
        return { Ok: false, Error: t(error instanceof HttpError ? 'SaveFailed' : 'NoServer') };
    }
}

// formOf
// A form with its button and what came of it.
//
// Inputs
// action [object]: The button whose form it is.
// row [object]: The row it belongs to, or nothing.
// done [function]: Runs once it worked. Without one the form is emptied and says so itself.
//
// Output
// [HTMLElement]: The form.
function formOf(action, row, done) {
    const fields = createForm(action.Fields, { ...row, user: { name: session?.name, id: session?.userId } }, call => rowsOf(call, null, row));
    const button = h('button', { type: 'submit', className: 'button ' + (action.Style === 'Destructive' ? 'destructive' : 'primary') }, action.Symbol && icon(action.Symbol), h('span', {}, action.Label || t('Send')));
    const told = h('div', { className: 'told', role: 'status' });
    let timer = 0;
    const say = answer => {
        const lines = answer.Parts?.length > 1 ? answer.Parts.map(part => [part.Ok, shortName(part.Name) + (part.Ok ? '' : ': ' + part.Error)]) : [[answer.Ok, answer.Ok ? fill(action.Done, row || {}) || t('Done') : answer.Error]];
        told.replaceChildren(...lines.map(([ok, words]) => h('p', { className: ok ? 'good' : 'bad' }, icon(ok ? 'done' : 'problem'), h('span', {}, words))));
        clearTimeout(timer);
        if (answer.Ok) timer = setTimeout(() => told.replaceChildren(), STAYS);
    };
    const form = h('form', {
        noValidate: true,
        onsubmit: async event => {
            event.preventDefault();
            const values = fields.values();
            if (!values || button.disabled) return;
            if (action.Ask && !await ask(fill(action.Ask, { ...row, ...values }), '', action.Label)) return;
            button.disabled = true;
            button.classList.add('busy');
            const answer = await send(action, row, values);
            button.disabled = false;
            button.classList.remove('busy');
            if (answer.Ok && done) {
                done();
                toast(fill(action.Done, { ...row, ...values }) || t('Done'));
                return;
            }
            say(answer);
            if (answer.Ok) fields.clear();
            else fields.drop((answer.Parts || []).filter(part => part.Ok).map(part => part.Name));
        }
    }, fields.element, h('div', { className: 'actions' }, button), told);
    return form;
}

// shortName
// A long entry, such as a link, by the name inside it.
const shortName = name => fill("{value|param:dn}", { value: name }) || (name.length > 60 ? name.slice(0, 57) + '…' : name);

function openForm(action, row) {
    sheet(action.Label, close => h('div', { className: 'sheet-form' }, titleOf(row) && h('p', { className: 'quiet' }, titleOf(row)), formOf(action, row, close)), true);
}

// actionButton
// One of a block's buttons.
function actionButton(action, row, small) {
    const run = async event => {
        const button = event.currentTarget;
        button.disabled = true;
        button.classList.add('busy');
        await runAction(action, row());
        button.disabled = false;
        button.classList.remove('busy');
    };
    if (small && action.Symbol) return iconButton(action.Symbol, action.Label, run);
    return h('button', { type: 'button', className: 'button ' + action.Style.toLowerCase(), onclick: run }, action.Symbol && icon(action.Symbol), h('span', {}, action.Label));
}

// drawActions
// A row of buttons.
export function drawActions(block, head) {
    return { element: h('section', { className: 'block' }, head, h('div', { className: 'actions start' }, block.Actions.map(action => actionButton(action, () => null)))), refresh: async () => undefined, state: block.Actions.length || PREVIEW ? 'shown' : 'empty' };
}

// drawFormBlock
// A form on a screen, which runs the block's button.
export function drawFormBlock(block, head) {
    const [action] = block.Actions;
    return { element: h('section', { className: 'block' }, head, block.Text && h('p', { className: 'quiet lead' }, block.Text), action && h('div', { className: 'panel-form' }, formOf(action, null))), refresh: async () => undefined, state: action || PREVIEW ? 'shown' : 'empty' };
}

// ---- Live lists

const goodOf = (from, scope) => (from.Bad && holds(from.Bad, scope) ? 'bad' : from.Good && holds(from.Good, scope) ? 'good' : '');

// sorted
// Puts rows in the order the block asks for. Rows that stand alike keep the order they came in.
export function sorted(rows, { Sort, Descending }) {
    if (!Sort) return rows;
    const by = new Map(rows.map(row => [row, fill(Sort, row)]));
    const compare = (a, b) => (a !== '' && b !== '' && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    return [...rows].sort((a, b) => compare(by.get(a), by.get(b)) * (Descending ? -1 : 1));
}

// keysOf
// Names each row, so a row keeps its place on the page when the list is read again. Rows that share an id, or have none, are told apart by their order.
export function keysOf(rows) {
    const met = new Map();
    return rows.map(row => {
        const id = text(row.record?.id ?? row.id ?? row.Id ?? row.hashString ?? row.key);
        met.set(id, (met.get(id) || 0) + 1);
        return met.get(id) + ' ' + id;
    });
}

// createRow
// Draws a row whose parts are only changed when what they say changes, so nothing is replaced under a finger.
function createRow(block, open) {
    const look = block.Row;
    let row = null;
    let buttons = '';
    const [title, line, note, badge, bar, tools] = [h('b'), h('span', { className: 'quiet small' }), h('span', { className: 'note quiet small' }), h('span', { className: 'badge' }), progressBar(0), h('div', { className: 'row-tools' })];
    const words = [h('div', { className: 'text' }, title, h('div', { className: 'beside' }, badge, line), bar), note];
    const inside = look.Symbol ? [h('span', { className: 'emblem' }, icon(look.Symbol)), ...words] : words;
    const more = look.Facts.length > 0;
    const element = h('div', { className: 'entry-row', role: 'listitem' }, more ? h('button', { type: 'button', className: 'open', onclick: () => open(row) }, inside) : h('div', { className: 'open' }, inside), tools);
    const write = (part, words) => {
        if (part.textContent !== words) part.textContent = words;
        part.hidden = !words;
    };
    return {
        element,
        update: next => {
            row = next;
            write(title, fillLine(look.Title, row) || text(titleOf(row)) || '–');
            write(line, fillLine(look.Line, row));
            write(note, fillLine(look.Note, row));
            write(badge, fill(look.Badge, row));
            badge.className = 'badge ' + goodOf(look, row);
            const share = shareOf(look.Share, look.Most, row);
            bar.hidden = share === null;
            bar.firstChild.style.width = (share || 0) * 100 + '%';
            const shown = block.Actions.filter(action => holds(action.When, row));
            const now = shown.map(action => action.Id).join();
            if (now === buttons) return;
            buttons = now;
            // More than two take one button that lists them.
            tools.replaceChildren(...shown.length > BESIDE || shown.some(action => !action.Symbol) && shown.length > 1
                ? [iconButton('more', t('More'), () => menuSheet(title.textContent, shown.map(action => ({ icon: action.Symbol || 'right', label: action.Label, select: () => runAction(action, row) }))))]
                : shown.map(action => actionButton(action, () => row, true)));
        }
    };
}

// openFacts
// More about a row, with its buttons.
function openFacts(block, row) {
    sheet(fill(block.Row.Title, row) || text(titleOf(row)), close => h('div', {},
        h('dl', { className: 'fact-list' }, block.Row.Facts.map(fact => [fact.Key, fill(fact.Value, row)]).filter(([, words]) => words).map(([name, words]) => h('div', {}, h('dt', { className: 'quiet small' }, name), h('dd', {}, words)))),
        h('div', { className: 'actions start' }, block.Actions.filter(action => holds(action.When, row)).map(action => h('button', { type: 'button', className: 'button ' + action.Style.toLowerCase(), onclick: () => { close(); runAction(action, row); } }, action.Symbol && icon(action.Symbol), h('span', {}, action.Label))))), true);
}

// drawTable
// Rows as a table, whose columns are the row's facts.
function drawTable(block, rows) {
    const { Row: look } = block;
    return h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('SortTitle')), look.Facts.map(fact => h('th', { scope: 'col' }, fact.Key)), look.Badge && h('th', { scope: 'col' }, t('State')), block.Actions.length > 0 && h('th', {}))),
        h('tbody', {}, rows.map(row => h('tr', {}, h('th', { scope: 'row' }, fill(look.Title, row), look.Line && h('span', { className: 'quiet small' }, fillLine(look.Line, row))), look.Facts.map(fact => h('td', {}, fill(fact.Value, row))),
            look.Badge && h('td', {}, fill(look.Badge, row) && h('span', { className: 'badge ' + goodOf(look, row) }, fill(look.Badge, row))),
            block.Actions.length > 0 && h('td', {}, h('div', { className: 'row-tools' }, block.Actions.filter(action => holds(action.When, row)).map(action => actionButton(action, () => row, true))))))));
}

// drawRows
// What a call answers with, row by row.
export function drawRows(block, head) {
    const host = h('div', { className: 'entries ' + block.View.toLowerCase(), role: block.View === 'Table' ? null : 'list' });
    const none = h('div', { className: 'nothing' });
    const known = new Map();
    let rows = [];
    let last = '';
    let typing = 0;
    const finds = block.Finds && !!block.CallId;
    const search = (block.Searchable || finds) && h('input', { className: 'field finder', type: 'search', placeholder: t('Search'), 'aria-label': t('Search'), autocomplete: 'off', oninput: () => {
        clearTimeout(typing);
        if (finds) typing = setTimeout(() => made.refresh(), TYPING);
        else draw();
    } });
    function draw() {
        const term = search ? search.value.trim().toLowerCase() : '';
        const found = term && !finds ? rows.filter(row => [block.Row.Title, block.Row.Line, block.Row.Badge].some(words => fill(words, row).toLowerCase().includes(term))) : rows;
        const shown = found.slice(0, MOST_ROWS);
        none.replaceChildren(...shown.length ? found.length > shown.length ? [h('p', { className: 'quiet small' }, t('RowsShown', shown.length, found.length))] : []
            : [h('p', { className: 'quiet' }, term ? t('NothingMatchesTerm', term) : block.Text || t(finds ? 'SearchHint' : 'NothingHere'))]);
        if (block.View === 'Table') {
            const now = JSON.stringify(shown);
            if (now !== last) host.replaceChildren(...shown.length ? [drawTable(block, shown)] : []);
            last = now;
            return;
        }
        const keys = keysOf(shown);
        const next = new Map(shown.map((row, i) => [keys[i], row]));
        for (const [key, entry] of known) {
            if (next.has(key)) continue;
            entry.element.remove();
            known.delete(key);
        }
        let before = null;
        for (const [key, row] of next) {
            let entry = known.get(key);
            if (!entry) known.set(key, entry = createRow(block, open => openFacts(block, open)));
            entry.update(row);
            const place = before ? before.nextSibling : host.firstChild;
            if (place !== entry.element) host.insertBefore(entry.element, place);
            before = entry.element;
        }
    }
    const made = live(block, [head, search, host, none], async () => {
        if (!block.CallId) {
            none.replaceChildren(h('p', { className: 'quiet' }, t('PickCall')));
            return PREVIEW;
        }
        const term = finds ? search.value.trim() : '';
        const read = finds && !term ? [] : await rowsOf(block.CallId, finds && { search: term });
        rows = sorted(read.filter(row => holds(block.Row.When, row)), block.Row);
        draw();
        // An empty list hides itself, unless the app says what to show in its place.
        return rows.length > 0 || finds || !!block.Text || PREVIEW;
    });
    return made;
}

// ---- Values, lights, and charts

// readTiles
// Reads what each tile stands on, and keeps the ones that answer when another does not.
const readTiles = tiles => Promise.all(tiles.map(async tile => {
    if (!tile.CallId) return { Ok: false, Error: t('PickCall') };
    try {
        return await readCall(tile.CallId);
    } catch (error) {
        if (!session || !(error instanceof HttpError)) throw error;
        return { Ok: false, Error: t('LoadFailed') };
    }
}));

// drawLights
// A light for each service. It is green while the service answers, unless the tile says what else must be so.
export function drawLights(block, head) {
    const lights = block.Tiles.map(tile => ({ tile, dot: h('i', { className: 'dot' }), words: h('span', { className: 'quiet small' }, '…') }));
    const host = h('div', { className: 'lights' }, lights.map(({ tile, dot, words }) => h('div', { className: 'light' }, tile.Symbol ? icon(tile.Symbol) : null, h('b', {}, tile.Label), words, dot)));
    return live(block, [head, host], async () => {
        (await readTiles(block.Tiles)).forEach((answer, i) => {
            const { tile, dot, words } = lights[i];
            const scope = answer.Ok ? scopeOf(answer) : {};
            const good = answer.Ok && !(tile.Bad && holds(tile.Bad, scope)) && (!tile.Good || holds(tile.Good, scope));
            dot.className = 'dot ' + (good ? 'good' : 'bad');
            words.textContent = answer.Ok ? fill(tile.Value, scope) || t(good ? 'Ready' : 'NotReady') : answer.Error || t('NotReady');
        });
        return block.Tiles.length > 0 || PREVIEW;
    });
}

// drawValues
// Single values, each on its own tile.
export function drawValues(block, head) {
    const tiles = block.Tiles.map(tile => ({ tile, value: h('span', {}, '–'), mark: h('span', { className: 'verdict', role: 'img', hidden: true }), bar: progressBar(0) }));
    const host = h('div', { className: 'figures' }, tiles.map(({ tile, value, mark, bar }) => h('div', { className: 'figure-tile' }, h('span', { className: 'quiet small' }, tile.Symbol && icon(tile.Symbol), tile.Label), h('b', { className: 'figure' }, value, mark), tile.Share && bar)));
    return live(block, [head, host], async () => {
        (await readTiles(block.Tiles)).forEach((answer, i) => {
            const { tile, value, mark, bar } = tiles[i];
            const scope = answer.Ok ? scopeOf(answer) : {};
            value.textContent = answer.Ok ? fill(tile.Value, scope) || '–' : '–';
            value.title = answer.Ok ? '' : answer.Error || '';
            // A color alone says nothing to someone who cannot tell it apart, so a symbol and its name come with it.
            const state = goodOf(tile, scope);
            mark.className = 'verdict ' + state;
            mark.hidden = !state;
            mark.replaceChildren(...state ? [icon(state === 'good' ? 'done' : 'problem')] : []);
            mark.title = state && t(state === 'good' ? 'Good' : 'Problem');
            mark.setAttribute('aria-label', mark.title);
            bar.firstChild.style.width = (shareOf(tile.Share, tile.Most, scope) || 0) * 100 + '%';
        });
        return block.Tiles.length > 0 || PREVIEW;
    });
}

// drawChartBlock
// A chart of the rows a call answers with: the title names each one, and the bar's text is its value.
export function drawChartBlock(block, head) {
    const host = h('div', { className: 'chart' });
    let last = '';
    return live(block, [head, host], async () => {
        if (!block.CallId) {
            host.replaceChildren(h('p', { className: 'quiet' }, t('PickCall')));
            return PREVIEW;
        }
        const { Row: look } = block;
        const rows = sorted((await rowsOf(block.CallId)).filter(row => holds(look.When, row)), look).slice(0, block.Limit);
        const points = rows.map(row => ({ label: fill(look.Title, row), value: Number(fill(look.Share, row) || NaN), note: fill(look.Note, row) }));
        const now = JSON.stringify(points);
        if (now !== last) host.replaceChildren(drawChart(block.Chart, points));
        last = now;
        return points.length > 0 || PREVIEW;
    });
}
