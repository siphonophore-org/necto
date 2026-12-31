// necto_app_core.js
// What every part of an app's page shares: its strings, its elements, the sign-in, and the calls to the server.

import { symbolPath } from './icons.js?v={{VERSION}}';
import { HttpError, connect } from './server.js?v={{VERSION}}';

export { HttpError, connect };

export const ROOT = new URL('../../', location.href.split(/[?#]/)[0]).href;
export const APP = document.body.dataset;
export const PREVIEW = /\/app\/preview\/$/.test(location.pathname) && window.parent !== window;
export const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const strings = JSON.parse(document.getElementById('strings').textContent);

export let session = null;
// server
// The calls to the server as the viewer, which change with the sign-in.
export let server = null;

// layout
// The app's screens, buttons, components, and style, or null until they are read.
export let layout = null;
export function setLayout(next) {
    layout = next;
}

// bus
// Tells the open view what changed: playing, downloads, looks when the reader picked how books look, played when a mark on the server moved, and signedOut when the server ended the sign-in.
export const bus = new EventTarget();
export const tell = name => bus.dispatchEvent(new Event(name));

// ---- Small helpers

// t
// Reads a string in the reader's language and fills in its values.
export function t(key, ...values) {
    return (strings[key] || key).replace(/\{(\d)\}/g, (_, i) => values[i] ?? '');
}

// h
// Builds an element. Text is always set as text, so a title can never carry markup.
export function h(tag, props, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
        if (value == null || value === false) continue;
        if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
        else if (key in element) element[key] = value;
        else element.setAttribute(key, value === true ? '' : value);
    }
    element.append(...shown(children));
    return element;
}

// shown
// Drops the children a condition left out.
export function shown(children) {
    return children.flat().filter(c => c != null && c !== false);
}

// icon
// Draws a symbol.
export function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', symbolPath(name));
    svg.append(path);
    return svg;
}

// iconButton
// A button that shows only a symbol, with its name for a screen reader.
export function iconButton(name, label, onclick, className = '') {
    return h('button', { type: 'button', className: 'icon ' + className, title: label, 'aria-label': label, onclick }, icon(name));
}

// isStill
// Tells whether the viewer asked their device for less motion.
export const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// pop
// Has a symbol spring into place after it changed.
export function pop(symbol) {
    if (symbol && !isStill()) symbol.animate([{ scale: 0.6 }, { scale: 1.25, offset: 0.55 }, { scale: 1 }], { duration: 300, easing: 'ease-out' });
}

// An iPhone only shows a press on a page that listens for touches.
document.addEventListener('touchstart', () => undefined, { passive: true });

// appear
// Fades in what was just read, so it never snaps into place.
export function appear(element) {
    if (!isStill()) element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}

let toastTimer = 0;
// toast
// Shows a line at the bottom of the screen for a few seconds.
export function toast(text) {
    const element = document.getElementById('toast');
    element.textContent = text;
    element.classList.add('shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('shown'), 4000);
}

// readJson
// Reads what this browser keeps under a key, or null when it is missing or broken.
export function readJson(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}

// clock
// Writes seconds as a clock, such as 1:02:03.
export function clock(seconds) {
    const s = Math.max(0, Math.floor(seconds));
    const pad = n => String(n).padStart(2, '0');
    return s >= 3600 ? Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60) : Math.floor(s / 60) + ':' + pad(s % 60);
}

// length
// Writes seconds as hours and minutes, such as 9 hr 12 min.
export function length(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return minutes >= 60 ? t('HoursMinutes', Math.floor(minutes / 60), minutes % 60) : t('Minutes', minutes);
}

// size
// Writes bytes as a size, such as 1.4 GB.
export function size(bytes) {
    const large = bytes >= 1e9;
    return t(large ? 'Gigabytes' : 'Megabytes', large ? (bytes / 1e9).toFixed(1) : Math.max(1, Math.round(bytes / 1e6)));
}

// progressBar
// A bar filled to a share from 0 to 1.
export function progressBar(share) {
    const fill = h('i');
    fill.style.width = Math.min(Math.max(share, 0), 1) * 100 + '%';
    const bar = h('div', { className: 'bar' }, fill);
    // The ring and the percentage of a style read the share from the stylesheet.
    bar.style.setProperty('--share', Math.round(Math.min(Math.max(share, 0), 1) * 100));
    return bar;
}

// openDialog
// Opens a dialog that closes on a tap outside it, and leaves the page once it has moved away.
function openDialog(title, props, build) {
    const { onclose, ...rest } = props;
    const dialog = h('dialog', {
        autofocus: true, 'aria-label': title, ...rest,
        onclose: () => { onclose?.(); Promise.allSettled(dialog.getAnimations().map(slide => slide.finished)).then(() => dialog.remove()); },
        onclick: event => event.target === dialog && dialog.close()
    });
    dialog.append(h('div', {}, build(() => dialog.close())));
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
}

// ask
// Asks before something that cannot be taken back, or that the app's builder marked as destructive.
//
// Inputs
// title [string]: The question.
// text [string]: What happens, or nothing.
// label [string]: The button that goes ahead.
//
// Output
// [Promise<boolean>]: Whether the viewer agreed. Leaving the dialog any other way is a no.
export function ask(title, text, label) {
    return new Promise(resolve => {
        let agreed = false;
        const answer = (close, yes) => () => { agreed = yes; close(); };
        openDialog(title, { className: 'ask', role: 'alertdialog', onclose: () => resolve(agreed) }, close => [
            h('h2', {}, title), text && h('p', { className: 'quiet' }, text),
            h('div', { className: 'answers' },
                h('button', { type: 'button', className: 'button', onclick: answer(close, false) }, t('Cancel')),
                h('button', { type: 'button', className: 'button destructive', onclick: answer(close, true) }, label))]);
    });
}

// askWord
// Asks for a password.
//
// Inputs
// title [string]: What it opens.
// wrong [boolean]: Whether the last one was refused.
//
// Output
// [Promise<string>]: What was typed, or null when the viewer left.
export function askWord(title, wrong) {
    return new Promise(resolve => {
        let word = null;
        const input = h('input', { className: 'field', type: 'password', autocomplete: 'off', 'aria-label': t('Password'), placeholder: t('Password'), autofocus: true });
        openDialog(title, { className: 'ask', autofocus: false, onclose: () => resolve(word) }, close => h('form', { onsubmit: event => { event.preventDefault(); word = input.value; close(); } },
            h('h2', {}, title), wrong && h('p', { className: 'quiet', role: 'alert' }, t('WrongPassword')), input,
            h('div', { className: 'answers' },
                h('button', { type: 'button', className: 'button', onclick: close }, t('Cancel')),
                h('button', { type: 'submit', className: 'button primary' }, t('Open')))));
    });
}

// sheet
// Opens a list from the bottom of the screen that closes on a choice or a tap outside it.
//
// Inputs
// title [string]: The list's heading.
// build [function]: Takes a function that closes the sheet, and returns what is in it.
// stays [boolean]: Whether a choice leaves it open, so it has a button of its own to close it.
export function sheet(title, build, stays = false) {
    const dialog = openDialog(title, {}, close => [h('div', { className: 'pinned' }, h('h2', {}, title), stays && iconButton('close', t('Close'), close)), build(close)]);
    dialog.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
    return dialog;
}

// menuSheet
// Opens a short menu whose rows say what is in use. A row with options opens them in its place, with a way back.
//
// Inputs
// title [string]: The menu's heading.
// rows [Array<object>]: icon, label, and value, with the options choices takes, or select for a row that acts at once.
export function menuSheet(title, rows) {
    sheet(title, close => {
        const body = h('div', { className: 'options' });
        const heading = () => body.closest('dialog')?.querySelector('h2');
        const drawMenu = from => {
            heading()?.replaceChildren(title);
            body.replaceChildren(...rows.map(({ icon: symbol, label, value, options, select }) => {
                const row = h('button', { type: 'button', onclick: () => (options ? open(row, label, options) : (close(), select())) },
                    icon(symbol), h('span', {}, label), value && h('span', { className: 'quiet' }, value), options && icon('right'));
                return row;
            }));
            if (from !== undefined) body.children[from].focus({ focusVisible: false });
        };
        const open = (row, label, options) => {
            const from = [...body.children].indexOf(row);
            const back = iconButton('left', t('Back'), () => drawMenu(from));
            heading().replaceChildren(back, label);
            body.replaceChildren(choices(options, close));
            back.focus({ focusVisible: false });
            body.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
        };
        drawMenu();
        return body;
    });
}

// choices
// The rows of a sheet, each a label, whether it is the one in use, and what it does.
export function choices(options, close) {
    return h('ol', { className: 'choices' }, options.map(([label, current, select]) => h('li', {},
        h('button', { type: 'button', 'aria-current': current && 'true', onclick: () => { close(); select(); } }, h('span', {}, label), current && icon('done')))));
}

// ---- Server

// useSession
// Makes a sign-in the one every call uses. A refusal of an older one changes nothing.
function useSession(next) {
    session = next;
    const client = next && !next.borrowed && { name: APP.name, version: APP.version, device: deviceName(), deviceId: deviceId() };
    server = next && connect({ root: ROOT, token: next.token, userId: next.userId, client: client || undefined, refused: () => session === next && lostSession() });
}

// lostSession
// Drops the sign-in the server refused, so the app asks for a new one.
function lostSession() {
    if (!PREVIEW) localStorage.removeItem('necto_apps_session');
    useSession(null);
    tell('signedOut');
}

// findSession
// Finds the sign-in the apps share, or the one the web client keeps in this browser. The preview always uses the web client's, which is the administrator's.
function findSession() {
    const own = PREVIEW ? null : readJson('necto_apps_session');
    if (own?.token && own.userId) return own;
    if (localStorage.getItem('necto_apps_signed_out') && !PREVIEW) return null;
    const server = readJson('jellyfin_credentials')?.Servers?.find(s => s.AccessToken && s.UserId);
    return server ? { token: server.AccessToken, userId: server.UserId, borrowed: true } : null;
}

// newId
// Makes an id. The browser's own way is missing on a page served without https.
export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

// deviceId
// The device id of the apps' own sign-in, so it stands apart from the web client's in this browser.
export function deviceId() {
    let device = localStorage.getItem('necto_apps_device');
    if (!device) {
        device = newId();
        localStorage.setItem('necto_apps_device', device);
    }
    return device;
}

// deviceName
// Names this device for Jellyfin's device list, in the words Stolon's sign-in uses.
function deviceName() {
    const known = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['CrOS', 'ChromeOS'], ['Macintosh', 'Mac'], ['Windows', 'Windows'], ['Linux', 'Linux']];
    const found = known.find(([mark]) => navigator.userAgent.includes(mark));
    return found ? APP.name + ' on ' + found[1] : APP.name;
}

// keepSession
// Keeps a new sign-in for every app in this browser.
export function keepSession(token, userId) {
    useSession({ token, userId });
    localStorage.removeItem('necto_apps_signed_out');
    localStorage.setItem('necto_apps_session', JSON.stringify(session));
}

// openSession
// Signs in with what this browser already keeps.
//
// Output
// [boolean]: false when the viewer has to sign in.
export function openSession() {
    useSession(findSession());
    return !!session;
}

// readRights
// Learns the viewer's name, picture, and what they may download, and keeps it for when the server is out of reach.
export async function readRights() {
    const { Name, PrimaryImageTag, Policy } = await server.me();
    session.name = Name;
    session.image = PrimaryImageTag;
    session.canDownload = Policy.EnableContentDownloading;
    session.isAdministrator = Policy.IsAdministrator;
    if (!session.borrowed) localStorage.setItem('necto_apps_session', JSON.stringify(session));
}

// settings
// What the viewer chose for every app in this browser.
export const settings = () => readJson('necto_apps_settings') || {};
export const saveSettings = changed => localStorage.setItem('necto_apps_settings', JSON.stringify({ ...settings(), ...changed }));

// go
// Opens a view so that Back returns to the one before it.
export function go(hash) {
    sessionStorage.setItem('necto_apps_inside', '1');
    location.hash = hash;
}

// goBack
// Returns to the view before this one, or to the first screen when the app opened here.
export function goBack() {
    if (history.state?.inside) history.back();
    else location.replace('#/');
}
