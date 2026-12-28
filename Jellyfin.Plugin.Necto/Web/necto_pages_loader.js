// necto_pages_loader.js
// The script of a custom page's loading screen. It asks for the page with this server's sign-ins in turn and writes it
// into the document, or shows Stolon's sign in, not authorized, not found, or error screen in the web client's look.

import { startWebClientShell, stopWebClientShell, createSignIn, createUnauthorized, createErrorScreen, createNotFound, showScreen, WEB_SPINNER } from './configurationpage?name=necto_shared.js';

// normalizeId
// Gives a server id without dashes, in lower case.
//
// Inputs
// id [string]: The id.
//
// Output
// [string]: The id to compare.
function normalizeId(id) {
    return String(id || '').replace(/-/g, '').toLowerCase();
}

// originOf
// Gives the origin of an address, or empty when it does not parse.
//
// Inputs
// address [string]: The address.
//
// Output
// [string]: The origin in lower case, or empty.
function originOf(address) {
    try { return new URL(String(address)).origin.toLowerCase(); } catch (e) { return ''; }
}

// tokensFor
// Lists this server's saved tokens, matched by its id or by an address on this exact origin, so another server's
// token is never sent here.
//
// Inputs
// servers [object[]]: The web client's saved servers.
// serverId [string]: This server's id, or empty when it is not known.
// origin [string]: The page's origin.
//
// Output
// [string[]]: The tokens, each once, in the order the web client keeps them.
export function tokensFor(servers, serverId, origin) {
    var here = String(origin || '').toLowerCase();
    var wanted = normalizeId(serverId);
    var found = [];
    (Array.isArray(servers) ? servers : []).forEach(function (server) {
        if (!server || !server.AccessToken) return;
        var matches = !!wanted && normalizeId(server.Id) === wanted;
        if (!matches) {
            matches = [server.ManualAddress, server.LocalAddress, server.RemoteAddress].some(function (a) { return a && originOf(a) === here; });
        }

        if (matches && found.indexOf(server.AccessToken) < 0) found.push(server.AccessToken);
    });
    return found;
}

// readServers
// Reads the web client's saved servers. A change to their shape leaves none, so the page asks to sign in.
//
// Output
// [object[]]: The servers.
function readServers() {
    try {
        var raw = localStorage.getItem('jellyfin_credentials');
        return raw ? (JSON.parse(raw) || {}).Servers || [] : [];
    } catch (e) {
        return [];
    }
}

// screenFor
// Says what an answer for the page's content means.
//
// Inputs
// status [number]: The answer's status code.
//
// Output
// [string]: page for a success, next to try the next sign-in, denied, missing, or error for any other answer.
export function screenFor(status) {
    if (status >= 200 && status < 300) return 'page';
    if (status === 401) return 'next';
    if (status === 403) return 'denied';
    if (status === 404) return 'missing';
    return 'error';
}

// spinnerScreen
// Builds the web client's loading spinner as a screen, shown while a sign-in from the page is tried.
//
// Inputs
// doc [Document]: The page.
// label [string]: The spinner's accessible name.
//
// Output
// [object]: The screen, { element, destroy }.
function spinnerScreen(doc, label) {
    var element = doc.createElement('div');
    element.className = 'docspinner mdl-spinner mdlSpinnerActive';
    element.setAttribute('role', 'status');
    element.setAttribute('aria-label', label);
    element.innerHTML = WEB_SPINNER;
    return { element: element, destroy: function () { element.remove(); } };
}

// SIGNED_OUT_FRAME
// The classes of the shell's signed out frame, as Stolon writes them on the page.
var SIGNED_OUT_FRAME = { 'body': ['stolon-shell-signed-out'], '.stolon-shell-column': ['standalonePage', 'padded-left', 'padded-right', 'padded-bottom-page'], '.stolon-shell-form': ['readOnlyContent', 'margin-auto-x'] };

// frameScreen
// Puts the page in the signed out frame, or takes it out for the sign in screen, which Stolon centers with its logo only
// outside that frame.
//
// Inputs
// doc [Document]: The page.
// on [boolean]: Whether the page takes the frame.
function frameScreen(doc, on) {
    Object.keys(SIGNED_OUT_FRAME).forEach(function (selector) {
        var element = doc.querySelector(selector);
        if (element) SIGNED_OUT_FRAME[selector].forEach(function (c) { element.classList.toggle(c, on); });
    });
}

// start
// Runs the loading screen. The shell stays signed out, since the page it fetches is written over it.
//
// Inputs
// doc [Document]: The page.
// loc [Location]: The page's address.
//
// Output
// [Promise]: Resolves once the page or a screen shows.
export async function start(doc, loc) {
    var data = doc.getElementById('pageLoading');
    var slug = data.getAttribute('data-slug');
    var tier = data.getAttribute('data-tier');
    var denied = data.getAttribute('data-denied');
    var signInMessage = data.getAttribute('data-sign-in');
    var expiredMessage = data.getAttribute('data-expired');
    var errorTitle = data.getAttribute('data-error-title');
    var errorMessage = data.getAttribute('data-error');
    var label = (doc.querySelector('[role="status"]') || data).getAttribute('aria-label') || '';
    await startWebClientShell({ translations: 'Necto/Translations', follow: false });
    var prefix = loc.pathname.split('/pages/')[0];
    var contentUrl = prefix + '/pages/' + encodeURIComponent(slug) + '/' + tier;
    var info = await fetch(prefix + '/System/Info/Public', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; });
    // The tokens stay inside this function, so the page written into this document cannot read them off the window.
    var tokens = tokensFor(readServers(), info && info.Id, loc.origin);
    var hadSignIn = tokens.length > 0;

    var signIn = function () {
        var screen = createSignIn({
            serverId: info && info.Id ? String(info.Id) : '',
            serverName: info && info.ServerName ? String(info.ServerName) : null,
            message: hadSignIn ? expiredMessage : signInMessage,
            onSignedIn: function (result) {
                screen.destroy();
                frameScreen(doc, true);
                showScreen(spinnerScreen(doc, label));
                tokens.push(result.AccessToken);
                attempt(tokens.length - 1);
            }
        });
        frameScreen(doc, false);
        showScreen(screen);
    };

    var attempt = function (index) {
        if (index >= tokens.length) return signIn();
        return fetch(contentUrl, { headers: { Authorization: 'MediaBrowser Token="' + tokens[index] + '"', Accept: 'text/html' } }).then(function (r) {
            var next = screenFor(r.status);
            // A token no longer valid here, such as one from an earlier sign in, gives way to the next.
            if (next === 'next') return attempt(index + 1);
            if (next === 'denied') return showScreen(createUnauthorized({ message: denied }));
            if (next === 'missing') return showScreen(createNotFound());
            // A server error is never written in as the page, since it is not the author's content.
            if (next === 'error') return showScreen(createErrorScreen({ title: errorTitle, message: errorMessage }));
            return r.text().then(function (html) {
                stopWebClientShell();
                doc.open();
                doc.write(html);
                doc.close();
            });
        }).catch(signIn);
    };

    return attempt(0);
}

if (typeof document !== 'undefined' && document.getElementById('pageLoading')) {
    start(document, location);
}
