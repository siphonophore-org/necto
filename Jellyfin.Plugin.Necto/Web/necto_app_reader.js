// necto_app_reader.js
// Reads a book inside the app: a PDF, an EPUB, or a comic, with one set of controls on every device.

import { askWord, bus, go, goBack, h, icon, iconButton, saveSettings, session, settings, sheet, t, tell, toast } from './core.js?v={{VERSION}}';
import { hidesPointer, keySheet, paintSlider, swapIcon } from './controls.js?v={{VERSION}}';
import { sendMark } from './downloads.js?v={{VERSION}}';
import { blank, failed } from './items.js?v={{VERSION}}';
import { bookMark, bookPlace, chapterFor, placeHere } from './leaves.js?v={{VERSION}}';
import { CHOSEN, change, look, lookSheet } from './looks.js?v={{VERSION}}';
import { pagesView } from './pages.js?v={{VERSION}}';
import { askPlace, findBook, keepPlace, nextBook, openEngine, openFile, ownPlace } from './shelf.js?v={{VERSION}}';
import { sizeBeside, textView } from './text.js?v={{VERSION}}';

const SAVE_AFTER = 1500;
const STEPS = 1000;
// How long a finger rests on the slider before the page under it shows, in milliseconds.
const PEEK = 60;

let reading = null;
let over = null;

// readBookNow
// Opens a book in the reader, at the reader's place or at its start.
export function readBookNow(id, fromStart = false) {
    over = fromStart ? id : null;
    go('#/read/' + id);
}

// contentsSheet
// Lists the chapters of a book.
//
// Inputs
// entries [Array<object>]: The chapters, each with name, depth, and page or href.
// current [object]: The one that is read.
// numbered [boolean]: Whether the book has pages of its own to number them by.
// select [function]: Takes the chapter that is picked.
function contentsSheet(entries, current, numbered, select) {
    sheet(t('Contents'), close => h('ol', { className: 'choices contents' }, entries.map(entry => {
        const row = h('button', { type: 'button', disabled: numbered ? entry.page === null : !entry.href, 'aria-current': entry === current && 'true', onclick: () => { close(); select(entry); } },
            h('span', {}, entry.name), numbered && entry.page !== null && h('span', { className: 'quiet small' }, String(entry.page + 1)));
        row.style.setProperty('--depth', Math.min(entry.depth, 4));
        return h('li', {}, row);
    })), true);
}

// offerNext
// Offers the next book of a series once one is finished, and answers whether the reader takes it.
const offerNext = (finished, next) => new Promise(resolve => {
    sheet(t('BookFinished', finished), close => h('div', { className: 'next-book' },
        h('p', { className: 'quiet' }, t('NextBook')), h('p', {}, h('b', {}, next.Name)),
        h('div', { className: 'actions' },
            h('button', { type: 'button', className: 'button accent', onclick: () => { resolve(true); close(); } }, t('Read')),
            h('button', { type: 'button', className: 'button', onclick: close }, t('Done'))))).addEventListener('close', () => resolve(false));
});

// keepAwake
// Keeps the screen on while a book is open. The lock is lost whenever the app is left, so it is taken again.
function keepAwake() {
    let lock = null;
    let ended = false;
    const release = () => lock?.release().catch(() => undefined);
    return {
        take: async () => {
            if (ended || document.hidden || (lock && !lock.released)) return;
            lock = await navigator.wakeLock?.request('screen').catch(() => null);
            if (ended) release();
        },
        end: () => {
            ended = true;
            release();
        }
    };
}

// openLook
// Opens the choices for the open book, or for every book from the settings.
export const openLook = () => lookSheet(reading);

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
    const glance = h('div', { className: 'glance', hidden: true });
    const under = h('footer', { className: 'under', hidden: true }, trail, glance, slider, place);
    // On a wide screen an arrow on each side turns the page.
    const sides = ['left', 'right'].map(side => iconButton('right', '', () => view.turn((side === 'right') === rightToLeft() ? -1 : 1), 'side ' + side));
    // A dark sheet over the page, for a room that is darker than the screen.
    const dim = h('div', { className: 'dim' });
    const element = h('section', { className: 'reader', tabIndex: -1 }, stage, dim, ...sides, h('header', { className: 'top' }, iconButton('left', t('Back'), goBack), h('div', { className: 'text' }, title, part), list, tune, wide), under);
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
    let turned = null;
    let peeking = 0;

    const awake = keepAwake();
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
        keepPlace(id, { ticks: mark.PlaybackPositionTicks, spot: now.spot, page: done ? undefined : now.page, when: mark.LastPlayedDate, played: done });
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
        if (!pages()) return;
        part.textContent = chapterFor(entries, spot.page)?.name || '';
        // The page under the finger shows small over the slider, once the finger slows down.
        glance.hidden = false;
        clearTimeout(peeking);
        peeking = setTimeout(() => view?.preview(spot.page, glance), PEEK);
    }

    function endPeek() {
        clearTimeout(peeking);
        view?.endPreview?.();
        glance.hidden = true;
        glance.replaceChildren();
    }

    function land() {
        endPeek();
        if (pages()) {
            if (Number(slider.value) !== now.page) jump({ page: Number(slider.value) });
        } else jump({ share: slider.value / STEPS });
    }

    // end
    // Finishes the book when the reader turns past its last page, and offers the one after it.
    async function end(step) {
        if (step < 0 || closed || !now) return;
        const saving = save(true);
        const { Name } = item;
        now = null;
        const next = await nextBook(item).catch(() => null);
        await saving;
        tell('played');
        if (closed) return;
        if (!next) {
            toast(t('BookFinished', Name));
            goBack();
            return;
        }
        const chosen = await offerNext(Name, next);
        if (closed) return;
        if (chosen) location.replace('#/read/' + next.Id);
        else goBack();
    }

    function link(found) {
        if (found.page !== undefined) jump({ page: found.page });
        else if (/^(https?|mailto):/i.test(found.url)) window.open(found.url, '_blank', 'noopener,noreferrer');
    }

    function openContents() {
        const current = pages() ? chapterFor(entries, now.page) : entries.findLast(entry => entry.href === now.href);
        contentsSheet(entries, current, pages(), entry => jump(pages() ? { page: entry.page } : { href: entry.href }));
    }

    // ---- How it looks

    // letters
    // What a book of flowing text is dressed in, with the colors of the paper.
    function letters() {
        const { size, font, line, margin, textLayout } = look();
        const style = getComputedStyle(element);
        const color = style.getPropertyValue('--ink').trim();
        return { size, font, line, margin, scroll: textLayout === 'Scroll', motion: look().motion, taps: look().taps, color, link: style.getPropertyValue('--link').trim(), dark: style.colorScheme === 'dark' };
    }

    function layout() {
        const { layout: way, pair, fit, motion, taps, wide: spreads, borders, gap } = look();
        const comic = book?.format === 'comic';
        return { layout: way, pair, fit, motion, taps, split: spreads === 'Split' && book?.format !== 'epub', trim: comic && borders === 'Cut', tight: comic && gap === 'Off', rightToLeft: rightToLeft() };
    }

    function dress() {
        const { paper, colors, light } = look();
        element.dataset.paper = paper;
        element.dataset.tint = pages() ? colors : '';
        dim.style.opacity = 1 - light / 100;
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
            '+': () => grow(1), '=': () => grow(1), '-': () => grow(-1), 0: () => (pages() ? view.zoom(0) : change({ size: CHOSEN.size })), Enter: () => toggle('key'), c: () => !list.hidden && openContents(), o: openLook,
            f: () => !wide.hidden && stretch(), '?': openKeys, Escape: goBack
        }[key];
        if (!act) return;
        event.preventDefault();
        act();
    }

    // openKeys
    // What the keys do while a book is open.
    function openKeys() {
        keySheet([
            [t('Next') + ' / ' + t('Previous'), '←', '→', 'Space'], [t('PlaceInBook'), 'Home', 'End'], [t(pages() ? 'PageFit' : 'TextSize'), '+', '−', '0'],
            [t('ShowControls'), 'Enter'], ...(list.hidden ? [] : [[t('Contents'), 'C']]), [t('ReadingOptions'), 'O'], ...(wide.hidden ? [] : [[t('Fullscreen'), 'F']]), [t('Close'), 'Esc']
        ]);
    }

    // grow
    // Enlarges the page, or the letters of flowing text.
    function grow(step) {
        if (pages()) view.zoom(step > 0 ? 1.4 : 1 / 1.4);
        else change({ size: sizeBeside(look().size, step) });
    }

    // ---- Opening

    // waitFor
    // Shows how much of the book is on the device while it is downloaded.
    function waitFor(percent) {
        const text = t('Downloading', percent);
        const shown = stage.querySelector('.fetching b');
        if (shown) shown.textContent = text;
        else stage.replaceChildren(h('div', { className: 'fetching', role: 'status' }, h('div', { className: 'spinner' }), h('b', {}, text)));
    }

    let latest = false;
    let stuck = false;
    async function open() {
        stuck = false;
        try {
            const engine = await openEngine();
            const { item: found, source, asked } = await findBook(id, engine, percent => { if (!closed && !book) waitFor(percent); });
            if (closed) return;
            item = found;
            latest = asked;
            title.textContent = item.Name;
            const opened = await openFile(engine, source, {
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
        const own = ownPlace(id);
        turned = own?.rightToLeft ?? null;
        const at = fromStart ? { page: 0, share: 0 } : bookPlace(book, latest ? item.UserData : placeHere(item.UserData, own), own);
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
        awake.take();
        if (stuck) again();
        else {
            view?.wake?.();
            catchUp();
        }
    }

    // catchUp
    // Goes to where the book was read to on another device while this app was out of sight, with a way back.
    async function catchUp() {
        if (!view || !now || moved || !item) return;
        const { item: there, asked } = await askPlace(id, true).catch(() => ({}));
        const own = ownPlace(id);
        const data = there?.UserData;
        if (!asked || closed || moved || !now || data.Played || !data.PlaybackPositionTicks || data.PlaybackPositionTicks === own?.ticks) return;
        if (!(Date.parse(data.LastPlayedDate) > Date.parse(own?.when || item.UserData?.LastPlayedDate || 0))) return;
        item = there;
        keepPlace(id, { ticks: data.PlaybackPositionTicks, when: data.LastPlayedDate, spot: undefined, page: undefined, played: false });
        jump(bookPlace(book, data, null));
        toast(t('PlaceFromElsewhere'));
    }
    document.addEventListener('keydown', press);
    document.addEventListener('visibilitychange', wake);
    addEventListener('online', wake);
    document.addEventListener('fullscreenchange', stretched);
    reading = {
        get book() { return book; }, dress, rightToLeft, openKeys,
        turnAround: value => { turned = value; keepPlace(id, { rightToLeft: value }); dress(); },
        save: () => save(),
        close: async () => {
            // The last page was read when the reader came to it by turning.
            const read = now && went && now.last && !jumped;
            closed = true;
            clearTimeout(hiding);
            endPeek();
            document.removeEventListener('keydown', press);
            document.removeEventListener('visibilitychange', wake);
            removeEventListener('online', wake);
            document.removeEventListener('fullscreenchange', stretched);
            if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
            awake.end();
            const saving = save(!!read);
            view?.close();
            book?.close();
            await saving;
            if (went) tell('played');
        }
    };
    hidesPointer(element, element);
    dress();
    awake.take();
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
bus.addEventListener('looks', () => reading?.dress());
bus.addEventListener('signedOut', () => {
    const own = reading;
    reading = null;
    // Without a sign-in there is nothing to save to.
    if (own) own.close().catch(() => undefined);
});
