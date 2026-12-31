// necto_app_reader.js
// Reads a book inside the app: a PDF, an EPUB, or a CBZ, with one set of controls on every device.

import { HttpError, askWord, bus, go, goBack, h, icon, iconButton, readJson, saveSettings, server, session, settings, sheet, shown, t, tell, toast } from './core.js?v={{VERSION}}';
import { blobOf, saved, sendMark, withMark } from './downloads.js?v={{VERSION}}';
import { blank, failed } from './items.js?v={{VERSION}}';
import { bookMark, bookPlace, chapterFor } from './leaves.js?v={{VERSION}}';
import { pagesView } from './pages.js?v={{VERSION}}';
import { paintSlider, swapIcon } from './player.js?v={{VERSION}}';
import { SIZES, sizeBeside, textView } from './text.js?v={{VERSION}}';

const SAVE_AFTER = 1500;
const STEPS = 1000;
const MOST_PLACES = 300;

// The page's own files that only a book needs, read the first time one is opened.
const LAZY = ['engine.js', 'pdf.js', 'pdfworker.js', 'pdfdata.zip'].map(name => new URL(name + '?v={{VERSION}}', document.baseURI).href);
const [ENGINE, PDF, PDF_WORKER, PDF_DATA] = LAZY;

let reading = null;
let over = null;

// keepReader
// Reads the files a book is opened with, so a downloaded one opens without the server.
export const keepReader = () => Promise.allSettled(LAZY.map(address => fetch(address)));

// readBookNow
// Opens a book in the reader, at the reader's place or at its start.
export function readBookNow(id, fromStart = false) {
    over = fromStart ? id : null;
    go('#/read/' + id);
}

// ---- What the reader chose

const CHOSEN = { paper: 'App', size: 100, font: 'Book', line: 'Book', margin: 'Medium', textLayout: 'Pages', layout: 'Auto', pair: 'Auto', fit: 'Whole', motion: 'Slide', colors: 'Original' };
const look = () => ({ ...CHOSEN, ...settings().reading });

// change
// Keeps what the reader chose for every book on this device, and shows it in the open one.
function change(next) {
    saveSettings({ reading: { ...look(), ...next } });
    reading?.dress();
}

// chips
// A choice as a line of buttons, so what it does shows behind the sheet while it stays open.
function chips(label, options, current, select) {
    const row = h('div', { className: 'chips' }, options.map(([value, name]) => h('button', {
        type: 'button', className: 'chip', 'aria-pressed': String(value === current), 'data-value': value,
        onclick: event => {
            [...row.children].forEach(chip => chip.setAttribute('aria-pressed', String(chip === event.currentTarget)));
            select(value);
        }
    }, name)));
    return h('section', { role: 'group', 'aria-label': label }, h('h3', {}, label), row);
}

// sizeRow
// The text size, with a button each way.
function sizeRow() {
    const number = h('b', { role: 'status' }, look().size + '%');
    const step = by => () => {
        change({ size: sizeBeside(look().size, by) });
        number.textContent = look().size + '%';
        [less.disabled, more.disabled] = [look().size <= SIZES[0], look().size >= SIZES.at(-1)];
    };
    const less = h('button', { type: 'button', className: 'chip', 'aria-label': t('SmallerText'), onclick: step(-1) }, h('span', { className: 'small' }, 'A'));
    const more = h('button', { type: 'button', className: 'chip', 'aria-label': t('LargerText'), onclick: step(1) }, h('span', { className: 'large' }, 'A'));
    [less.disabled, more.disabled] = [look().size <= SIZES[0], look().size >= SIZES.at(-1)];
    return h('section', { role: 'group', 'aria-label': t('TextSize') }, h('h3', {}, t('TextSize')), h('div', { className: 'chips sizes' }, less, number, more));
}

// openLook
// How books look on this device. An open book shows only what changes it.
export function openLook() {
    const now = look();
    const { book } = reading || {};
    const named = (...names) => names.map(name => [name, t(name)]);
    const pick = key => value => change({ [key]: value });
    const text = !book || book.kind === 'text';
    const pages = !book || book.kind === 'pages';
    sheet(t('ReadingOptions'), () => h('div', { className: 'looks' }, shown([
        text && sizeRow(),
        chips(t('Background'), [['App', t('AsInApp')], ...named('Light', 'Sepia', 'Dark', 'Black')], now.paper, pick('paper')),
        text && chips(t('Font'), [['Book', t('FromBook')], ...named('Serif', 'Sans')], now.font, pick('font')),
        text && chips(t('LineSpacing'), [['Book', t('FromBook')], ...named('Tight', 'Medium', 'Loose')], now.line, pick('line')),
        text && chips(t('Margins'), named('Narrow', 'Medium', 'Wide'), now.margin, pick('margin')),
        text && chips(book ? t('Layout') : t('TextLayout'), named('Pages', 'Scroll'), now.textLayout, pick('textLayout')),
        pages && chips(book ? t('Layout') : t('PageLayout'), named('Auto', 'Pages', 'Scroll'), now.layout, pick('layout')),
        pages && chips(t('PageFit'), [['Whole', t('WholePage')], ['Fill', t('FillScreen')]], now.fit, pick('fit')),
        pages && chips(t('PageTurn'), named('Slide', 'Flip'), now.motion, pick('motion')),
        pages && chips(t('TwoPages'), [['Auto', t('Auto')], ['Off', t('Off')]], now.pair, pick('pair')),
        pages && book?.format !== 'comic' && book?.format !== 'epub' && chips(t('PageColors'), named('Original', 'Dark'), now.colors, pick('colors')),
        book?.kind === 'pages' && chips(t('Direction'), [[false, t('LeftToRight')], [true, t('RightToLeft')]], reading.rightToLeft(), value => reading.turnAround(value))
    ])), true);
}

// ---- The place in a book

const placesKey = () => 'necto_apps_reading_' + session.userId;
export const clearReading = () => localStorage.removeItem(placesKey());

// keepPlace
// Keeps what only this device knows of a book: the exact line, and the way its pages turn. The oldest give way.
function keepPlace(id, place) {
    const all = { ...readJson(placesKey()) };
    const own = { ...all[id], ...place };
    delete all[id];
    localStorage.setItem(placesKey(), JSON.stringify(Object.fromEntries([...Object.entries(all), [id, own]].slice(-MOST_PLACES))));
}

// ---- The view

// findBook
// Reads a book's item and its file, from the device when it is downloaded.
async function findBook(id, engine) {
    const record = saved.get(id);
    const kept = record?.complete ? await blobOf(id) : null;
    const item = await server.item(id).catch(error => {
        if (kept && !(error instanceof HttpError)) return record.item;
        throw error;
    });
    return { item: withMark(item), source: kept ? engine.fromBlob(kept) : await engine.fromServer((start, end) => server.readFile(id, start, end)) };
}

// readerView
// The full screen view a book is read in.
//
// Inputs
// id [string]: The book.
//
// Output
// [HTMLElement]: The view. closeReader ends it.
export function readerView(id) {
    closeReader();
    const fromStart = over === id;
    over = null;
    const stage = h('div', { className: 'stage' }, h('div', { className: 'spinner', role: 'status', 'aria-label': t('Loading') }));
    const title = h('b', {});
    const list = iconButton('list', t('Contents'), openContents);
    const wide = iconButton('full', t('Fullscreen'), stretch);
    const tune = iconButton('text', t('ReadingOptions'), openLook);
    const slider = h('input', { type: 'range', min: 0, max: 0, step: 1, value: 0, 'aria-label': t('PlaceInBook'), oninput: peek, onchange: land });
    const place = h('span', { className: 'small', role: 'status' });
    const part = h('span', { className: 'quiet small part' });
    const trail = h('button', { type: 'button', className: 'chip trail', hidden: true, onclick: comeBack }, icon('replay'), h('span', {}));
    const under = h('footer', { className: 'under', hidden: true }, trail, slider, place);
    // On a wide screen an arrow on each side turns the page.
    const sides = ['left', 'right'].map(side => iconButton('right', '', () => view.turn((side === 'right') === rightToLeft() ? -1 : 1), 'side ' + side));
    const element = h('section', { className: 'reader', tabIndex: -1 }, stage, ...sides, h('header', { className: 'top' }, iconButton('left', t('Back'), goBack), h('div', { className: 'text' }, title, part), list, tune, wide), under);
    list.hidden = tune.hidden = true;
    // An iPhone has no full screen for a page, and an app on a home screen is always in it.
    wide.hidden = !document.fullscreenEnabled || matchMedia('(display-mode: standalone)').matches;

    let item = null;
    let book = null;
    let view = null;
    let entries = [];
    let now = null;
    let from = null;
    let saw = null;
    let went = false;
    let moved = false;
    let jumped = false;
    let landing = false;
    let closed = false;
    let timer = 0;
    let hiding = 0;
    let lock = null;
    let turned = null;

    const pages = () => book?.kind === 'pages';
    const rightToLeft = () => turned ?? !!book?.rightToLeft;
    const bars = on => element.classList.toggle('idle', !on);

    // ---- Where the reader is

    // nameOf
    // Writes a place in words.
    const nameOf = spot => (pages() ? t('PageOf', spot.page + 1, book.count) : Math.floor(spot.share * 100) + '%');

    function draw() {
        if (!now) return;
        slider.value = pages() ? now.page : Math.round(now.share * STEPS);
        paintSlider(slider);
        place.textContent = nameOf(now);
        part.textContent = pages() ? chapterFor(entries, now.page)?.name || '' : now.chapter;
        drawSides();
    }

    // drawSides
    // Names the arrows by where they lead, and hides the one that leads before the book.
    function drawSides() {
        sides.forEach((side, i) => {
            const on = (i === 1) !== rightToLeft();
            side.title = side.ariaLabel = t(on ? 'Next' : 'Previous');
            side.hidden = !now || (!on && (pages() ? now.page === 0 : now.share === 0));
        });
    }

    // follow
    // Notes where the reader is, and saves it once they rest.
    function follow(next) {
        now = next;
        draw();
        // Opening a book is not reading it, and neither is turning the phone.
        const before = saw;
        saw = pages() ? next.page : next.share;
        if (before === null || before === saw) return;
        went = moved = true;
        // A turned page takes the whole screen again.
        if (landing) landing = false;
        else bars(false);
        clearTimeout(timer);
        timer = setTimeout(save, SAVE_AFTER);
    }

    // save
    // Tells Jellyfin the place, in the way its other clients read it.
    function save(done = false) {
        clearTimeout(timer);
        if (!now || (!moved && !done)) return Promise.resolve();
        moved = false;
        const mark = bookMark(book, now, done, new Date().toISOString());
        keepPlace(id, { ticks: mark.PlaybackPositionTicks, spot: now.spot, page: done ? undefined : now.page });
        return sendMark(id, mark);
    }

    // jump
    // Goes somewhere else in the book, with a way back.
    function jump(target) {
        if (!view || !now) return;
        leaveTrail();
        jumped = landing = true;
        if (pages()) view.goTo(target.page);
        else view.goTo(target).catch(() => toast(t('LoadFailed')));
    }

    function leaveTrail() {
        if (!now) return;
        from = { ...now };
        trail.hidden = false;
        trail.lastChild.textContent = pages() ? t('BackToPage', now.page + 1) : t('BackToPlace');
        bars(true);
    }

    function comeBack() {
        const back = from;
        trail.hidden = true;
        from = null;
        jumped = false;
        landing = true;
        if (pages()) view.goTo(back.page);
        else view.goTo(back);
    }

    function peek() {
        paintSlider(slider);
        const spot = pages() ? { page: Number(slider.value) } : { share: slider.value / STEPS };
        place.textContent = nameOf(spot);
        if (pages()) part.textContent = chapterFor(entries, spot.page)?.name || '';
    }

    function land() {
        if (pages()) {
            if (Number(slider.value) !== now.page) jump({ page: Number(slider.value) });
        } else jump({ share: slider.value / STEPS });
    }

    // end
    // Finishes the book when the reader turns past its last page.
    async function end(step) {
        if (step < 0 || closed) return;
        const saving = save(true);
        toast(t('BookFinished', item.Name));
        now = null;
        goBack();
        await saving;
        tell('played');
    }

    function link(found) {
        if (found.page !== undefined) jump({ page: found.page });
        else if (/^(https?|mailto):/i.test(found.url)) window.open(found.url, '_blank', 'noopener,noreferrer');
    }

    function openContents() {
        const current = pages() ? chapterFor(entries, now.page) : entries.findLast(entry => entry.href === now.href);
        sheet(t('Contents'), close => h('ol', { className: 'choices contents' }, entries.map(entry => {
            const row = h('button', { type: 'button', disabled: pages() ? entry.page === null : !entry.href, 'aria-current': entry === current && 'true', onclick: () => { close(); jump(pages() ? { page: entry.page } : { href: entry.href }); } },
                h('span', {}, entry.name), pages() && entry.page !== null && h('span', { className: 'quiet small' }, String(entry.page + 1)));
            row.style.setProperty('--depth', Math.min(entry.depth, 4));
            return h('li', {}, row);
        })), true);
    }

    // ---- How it looks

    // letters
    // What a book of flowing text is dressed in, with the colors of the paper.
    function letters() {
        const { size, font, line, margin, textLayout } = look();
        const style = getComputedStyle(element);
        const color = style.getPropertyValue('--ink').trim();
        return { size, font, line, margin, scroll: textLayout === 'Scroll', color, link: style.getPropertyValue('--link').trim(), dark: style.colorScheme === 'dark' };
    }

    const layout = () => ({ layout: look().layout, pair: look().pair, fit: look().fit, motion: look().motion, rightToLeft: rightToLeft() });

    function dress() {
        const { paper, colors } = look();
        element.dataset.paper = paper;
        element.toggleAttribute('data-invert', book?.format === 'pdf' && colors === 'Dark');
        slider.dir = rightToLeft() ? 'rtl' : 'ltr';
        view?.set(pages() ? layout() : letters());
        drawSides();
    }

    // stretch
    // Fills the whole screen, or leaves it, where the browser can.
    function stretch() {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    }
    const stretched = () => swapIcon(wide, document.fullscreenElement ? 'small' : 'full', t(document.fullscreenElement ? 'ExitFullscreen' : 'Fullscreen'));

    // ---- Keys

    function press(event) {
        if (closed || !view || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]')) return;
        const { key, target } = event;
        // A focused button or slider answers these keys itself.
        if ((target.closest?.('button, a') && [' ', 'Enter'].includes(key)) || (target.closest?.('input') && /^(Arrow|Home|End|Page)/.test(key))) return;
        const way = rightToLeft() ? -1 : 1;
        const act = {
            ArrowRight: () => view.turn(way), ArrowLeft: () => view.turn(-way), ArrowDown: () => view.step(1), ArrowUp: () => view.step(-1),
            PageDown: () => view.step(1), PageUp: () => view.step(-1), ' ': () => view.step(event.shiftKey ? -1 : 1),
            Home: () => jump(pages() ? { page: 0 } : { share: 0 }), End: () => jump(pages() ? { page: book.count - 1 } : { share: 1 }),
            '+': () => grow(1), '=': () => grow(1), '-': () => grow(-1), 0: () => (pages() ? view.zoom(0) : change({ size: CHOSEN.size })), f: () => !wide.hidden && stretch(), Escape: goBack
        }[key];
        if (!act) return;
        event.preventDefault();
        act();
    }

    // grow
    // Enlarges the page, or the letters of flowing text.
    function grow(step) {
        if (pages()) view.zoom(step > 0 ? 1.4 : 1 / 1.4);
        else change({ size: sizeBeside(look().size, step) });
    }

    // ---- Opening

    // awake
    // Keeps the screen on. The lock is lost whenever the app is left, so it is taken again.
    const awake = async () => {
        if (closed || document.hidden || (lock && !lock.released)) return;
        lock = await navigator.wakeLock?.request('screen').catch(() => null);
        if (closed) lock?.release().catch(() => undefined);
    };

    let stuck = false;
    async function open() {
        stuck = false;
        try {
            const engine = await import(ENGINE);
            const { item: found, source } = await findBook(id, engine);
            if (closed) return;
            item = found;
            title.textContent = item.Name;
            const opened = await engine.openBook(source, {
                pdf: () => import(PDF), pdfWorker: PDF_WORKER, pdfData: async () => (await fetch(PDF_DATA)).blob(),
                unread: t('LoadFailed'),
                password: wrong => (closed ? null : askWord(t('BookPassword'), wrong))
            });
            if (closed) {
                opened.close();
                return;
            }
            book = opened;
            await show();
        } catch (error) {
            if (!closed && session) stage.replaceChildren(problem(error));
        }
    }

    // problem
    // Says why a book does not open.
    function problem(error) {
        const text = { format: 'BookFormat', damaged: 'BookDamaged', protected: 'BookProtected', password: 'BookPassword' }[error?.reason];
        if (!text) {
            stuck = true;
            return failed(error, again);
        }
        return blank('problem', t(text), '', error.reason === 'password' ? { label: t('Retry'), select: again } : { label: t('Back'), select: goBack });
    }

    function again() {
        stage.replaceChildren(h('div', { className: 'spinner' }));
        open();
    }

    // show
    // Draws the book at the reader's place.
    async function show() {
        const own = (readJson(placesKey()) || {})[id];
        turned = own?.rightToLeft ?? null;
        const at = fromStart ? { page: 0, share: 0 } : bookPlace(book, item.UserData, own);
        dress();
        slider.max = pages() ? Math.max(book.count - 1, 0) : STEPS;
        if (pages()) {
            view = pagesView(book, { ...layout(), page: at.page, onPlace: (page, last) => follow({ page, last }), onTap: toggle, onLink: link, onEnd: end });
            stage.replaceChildren(view.element);
        } else {
            view = await textView(book, {
                look: letters(), spot: at.spot, share: at.share, onPlace: spot => follow({ ...spot, last: spot.end }), onTap: toggle, onLink: url => link({ url }), onEnd: end, onKey: press,
                onJump: () => { jumped = landing = true; leaveTrail(); }, onPinch: grow
            });
            if (closed) return;
            stage.replaceChildren(view.element);
            await view.start();
        }
        if (closed) return;
        tune.hidden = under.hidden = false;
        entries = await book.contents().catch(() => []);
        list.hidden = !entries.length;
        draw();
        // The controls show long enough to be found the first time, and stay out of the way from then on.
        const known = settings().knowsReader;
        if (!known) saveSettings({ knowsReader: true });
        hiding = setTimeout(() => { if (!document.querySelector('dialog[open]') && !element.querySelector('.under :focus')) bars(false); }, known ? 0 : 3000);
    }
    function toggle(kind) {
        clearTimeout(hiding);
        bars(element.classList.contains('idle'));
        if (kind !== 'mouse') element.focus({ preventScroll: true });
    }

    element.addEventListener('focusin', event => event.target.closest('.top, .under') && bars(true));
    // wake
    // Picks up after the app was out of sight, where a phone ends what loads and empties what is drawn.
    function wake() {
        if (document.hidden) return;
        awake();
        if (stuck) again();
        else view?.wake?.();
    }
    document.addEventListener('keydown', press);
    document.addEventListener('visibilitychange', wake);
    addEventListener('online', wake);
    document.addEventListener('fullscreenchange', stretched);
    reading = {
        get book() { return book; }, dress, rightToLeft,
        turnAround: value => { turned = value; keepPlace(id, { rightToLeft: value }); dress(); },
        save: () => save(),
        close: async () => {
            // The last page was read when the reader came to it by turning.
            const read = now && went && now.last && !jumped;
            closed = true;
            clearTimeout(hiding);
            document.removeEventListener('keydown', press);
            document.removeEventListener('visibilitychange', wake);
            removeEventListener('online', wake);
            document.removeEventListener('fullscreenchange', stretched);
            if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
            lock?.release().catch(() => undefined);
            const saving = save(!!read);
            view?.close();
            book?.close();
            await saving;
            if (went) tell('played');
        }
    };
    dress();
    awake();
    open();
    return element;
}

// saveReading
// Saves the place at once, when the app is left.
export const saveReading = () => reading?.save();

// closeReader
// Ends the open book, and saves its place.
export function closeReader() {
    const own = reading;
    reading = null;
    own?.close();
}
bus.addEventListener('signedOut', () => {
    const own = reading;
    reading = null;
    // Without a sign-in there is nothing to save to.
    if (own) own.close().catch(() => undefined);
});
