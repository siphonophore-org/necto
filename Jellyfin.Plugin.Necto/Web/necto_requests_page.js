// necto_requests_page.js
// The request and issue page's script, in Stolon's web client shell.
// Stolon's module, at the same address the shell loads it from, so the page and the shell share one copy.
import * as S from '../web/configurationpage?name=necto_stolon.js';

(function () {
    // Derive the Jellyfin base path by stripping this page's own "/requests/" suffix (served at any case). The same
    // page served at "/issues/" is the issue page.
    var ISSUES = /\/issues\/?$/i.test(location.pathname);
    var prefix = location.pathname.replace(/\/(?:requests|issues)\/?$/i, '');
    if (prefix === location.pathname) { prefix = ''; }
    var api = prefix + '/Requests/';
    var WC = window.WebClient, esc = S.escapeHtml, str = WC.str;
    // A poster's url(), from the server's own copy of a TMDb image.
    function cssUrl(u) { return S.webCssUrl(WC.artwork(u)); }
    // The page's own folder, where its worker and artwork are served. The shell's base is the server root.
    var pageRoot = prefix + (ISSUES ? '/issues/' : '/requests/');

    // Stolon's web client shell draws the bar, the drawer and the user menu, and signs the viewer in. It starts here,
    // before the shell's own start in the template, so it takes this page's options. Its text is read once the plugin's
    // strings are in, which the shell waits for before it draws anything.
    var shellText = null;
    S.loadTranslations('Necto/Translations').then(function (t) {
        shellText = t;
        // The page's own entry among the libraries, in the viewer's language.
        document.body.setAttribute('data-stolon-mark', t.tr(ISSUES ? 'TabIssues' : 'TabRequests'));
    }, function () { /* Stolon's own words */ });
    var shell = S.startWebClientShell({
        translations: 'Necto/Translations',
        get signInTitle() { return shellText ? shellText.tr(ISSUES ? 'TabIssues' : 'TabRequests') : undefined; },
        signInIcon: ISSUES ? 'issues/icons/issues-180.png' : 'requests/icons/requests-180.png',
        // The bar's search goes back down the pages to the page's own search, as Back would, with its field ready to type in.
        search: { select: backToSearch },
        // Browser notifications sit with the viewer's own settings. A browser offers them only over HTTPS.
        menuItems: window.isSecureContext === false ? [] : [{
            get text() { return shellText ? shellText.tr('TabNotifications') : 'Notifications'; },
            icon: 'notifications',
            select: function () { openBrowserNotifications(); }
        }]
    });

    // The details page is the web client's own when the shell found its template (inlined as #stolon-shell-details).
    // Otherwise, or when it lacks a part the page fills in, the page's own copy below stays.
    (function () {
        var template = document.getElementById('stolon-shell-details'), missing = [];
        if (template && !S.adoptDetailsTemplate(document.getElementById('view-details'), template, missing)) {
            console.info('Requests: the web client\u2019s details page template lacks ' + missing.join(', ') + '; using the page\u2019s own copy.');
        }
    })();
    Array.prototype.forEach.call(document.querySelectorAll('[data-spinner]'), function (n) { n.innerHTML = S.WEB_SPINNER; });
    document.getElementById('loading').innerHTML = homeSkeleton();
    // The API gives requests as Jellyfin items, each with its request under Request: these read the requests back out,
    // a page's as { Items, TotalCount } and one on its own.
    function requestsOf(page) { return { Items: ((page && page.Items) || []).map(requestOf), TotalCount: (page && page.TotalRecordCount) || 0 }; }
    function requestOf(item) { return item ? item.Request : null; }
    var token = null, me = null, typeFilter = '', lastResults = [], lastPeople = [];
    // The types a title can be, the access flag that says each may be requested (its permission and a server set
    // up for it), each type's name in a list, and the ids a title's address carries, by their parameter.
    // Artists and albums are both music, which one permission and a Lidarr allow.
    var TYPES = ['Movie', 'Series', 'Music', 'Album'];
    var TYPE_ACCESS = { Movie: 'Movies', Series: 'Series', Music: 'Music', Album: 'Music' };
    var TYPE_NAMES = {
        Movie: function () { return WC.tr('Movies', 'Movies'); }, Series: function () { return WC.tr('Shows', 'Shows'); },
        Music: function () { return WC.tr('Artists', 'Artists'); }, Album: function () { return WC.tr('Albums', 'Albums'); }
    };
    var ID_PARAMS = [['Tmdb', 'tmdb'], ['Tvdb', 'tvdb'], ['Imdb', 'imdb'], ['MusicBrainzArtist', 'mbid'], ['MusicBrainzReleaseGroup', 'rgid']];
    // Whether a type is music: an artist or an album.
    function isMusic(type) { return type === 'Music' || type === 'Album'; }
    // Set once the viewer is known (start), cleared when a gate shows: until then nothing may navigate, since
    // every page needs the viewer's access.
    var ready = false;
    // The page restores scroll positions itself, as pages are redrawn rather than reloaded.
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    var current = null, pageStack = [], depth = 0, rootScrollY = 0, cards = {};

    var el = function (id) { return document.getElementById(id); };
    function show(node) { (typeof node === 'string' ? el(node) : node).classList.remove('hide'); }
    function hide(node) { (typeof node === 'string' ? el(node) : node).classList.add('hide'); }

    // Makes everything on the page but the elements keepIds names (and toasts) inert, or live again, so focus
    // and clicks stay inside the filter popover while it is open.
    function setInert(on, keepIds) {
        Array.prototype.forEach.call(document.body.children, function (n) {
            if (keepIds.indexOf(n.id) >= 0 || n.tagName === 'SCRIPT' || n.classList.contains('toastContainer')) return;
            if (on) n.setAttribute('inert', ''); else n.removeAttribute('inert');
        });
    }

    // closePage
    // Shows a screen in the shell's gate in place of the page, as the shell shows its own: the viewer may not use the
    // page, or the server did not answer.
    function closePage(title, message, linkText, href) {
        ready = false;
        hide('loading');
        ['view-search', 'view-details', 'view-list', 'tmdbFooter'].forEach(hide);
        var gate = document.querySelector('.stolon-shell-gate'), content = document.querySelector('.stolon-shell-content');
        gate.textContent = '';
        gate.appendChild(S.createUnauthorized({ title: title, message: message, linkText: linkText, href: href }).element);
        gate.hidden = false;
        if (content) content.hidden = true;
    }
    function denied() {
        closePage(str(ISSUES ? 'RequestsHeaderIssuesClosed' : 'RequestsHeaderRequestsClosed'), str('RequestsMessageAskForAccess'), str('ButtonBackToJellyfin'), prefix + '/web/');
    }
    function unreachable() {
        closePage(str('RequestsHeaderSomethingWentWrong'), str('RequestsMessageServerUnreachable'), str('RequestsButtonTryAgainRequests'), location.href);
    }

    // A toast, optionally with one action such as Undo, in the web client's toast container.
    var toast = S.createWebToaster(document.body).show;

    // The issue page shows nothing from TMDb.
    if (ISSUES) hide('tmdbFooter');

    // The filter popover is the page's own layer beside the shell, so making the rest inert leaves it live.
    document.body.appendChild(el('filterBackdrop'));
    document.body.appendChild(el('filter-popover'));

    // The viewer's Display settings for details pages: the banner (on unless turned off) shows the backdrop above the
    // details, and backdrops (off unless turned on) let it show through behind them too. The shell applies their theme.
    function readDetailsSettings(userId) {
        try {
            detailsBanner = localStorage.getItem(userId + '-detailsBanner') !== 'false';
            enableBackdrops = localStorage.getItem(userId + '-enableBackdrops') === 'true';
        } catch (e) { /* the web client's defaults */ }
    }

    function authHeader(t) { return 'MediaBrowser Token="' + t + '"'; }

    // Calls the request API, or Jellyfin's own API for a path starting with / (from the server's root). signal, given,
    // is an AbortController's, for a call a newer one makes pointless (a search overtaken by the next). Aborted, it
    // fails with the browser's AbortError, which its caller ignores.
    function call(path, method, body, signal) {
        var opts = { method: method || 'GET', headers: { 'Authorization': authHeader(token), 'Accept': 'application/json' } };
        if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
        if (signal) opts.signal = signal;
        // The plugin's messages come back in the page's language.
        if (pageLanguage && (path.charAt(0) !== '/' || path.indexOf('/Issues') === 0)) opts.headers['X-Jellyfin-Plugin-Language'] = pageLanguage;
        // A request that never reached the server (offline, or the server down) fails with the browser's own
        // TypeError, whose words vary by browser. It is said plainly instead.
        return fetch((path.charAt(0) === '/' ? prefix : api) + path, opts).catch(function (err) {
            if (aborted(err)) throw err;
            throw new Error(str('RequestsErrorServerUnreachable'));
        }).then(function (r) {
            if (r.status === 401) { signedOut(); throw new Error(str('RequestsErrorSignedOut')); }
            if (r.status === 204) return null;
            return r.json().catch(function () { return null; }).then(function (data) {
                if (!r.ok) {
                    var err = new Error((data && data.Error)
                        || (r.status === 404 ? str('RequestsErrorRequestChanged')
                            : r.status === 403 ? str('RequestsErrorNotAllowed') : str('RequestsErrorWithCode', r.status)));
                    // Kept so a caller can tell a request that's gone (404) from other failures.
                    err.status = r.status;
                    throw err;
                }
                return data;
            });
        });
    }

    function aborted(err) { return !!err && err.name === 'AbortError'; }

    // A title's details, seasons and similar titles, kept for a few minutes: Back and Forward to a title, and its
    // request form after its details page, then draw from what was just read rather than asking again. Each is
    // kept by what it's for and the title's TMDb id (titles without one are always asked), and a title's are
    // dropped once a request for it is made, changed or cancelled (refreshTitle), so what they say stays true.
    var titleCache = {}, TITLE_CACHE_MS = 3 * 60 * 1000, TITLE_CACHE_MAX = 60;
    // Without a body it's a GET (Jellyfin's own similar items for a library title), a POST with one.
    function cachedTitleCall(path, type, r, body) {
        var tmdb = r && r.ProviderIds && r.ProviderIds.Tmdb, method = body === undefined ? 'GET' : 'POST';
        if (!tmdb) return call(path, method, body);
        var key = path + '|' + type + '|' + tmdb + '|' + ((body && body.LibraryItemId) || ''), now = Date.now(), held = titleCache[key];
        if (held && now - held.at < TITLE_CACHE_MS) return held.done;
        var keys = Object.keys(titleCache);
        // The oldest go first once there are too many, so a long visit doesn't hold every title it passed.
        if (keys.length >= TITLE_CACHE_MAX) keys.sort(function (a, b) { return titleCache[a].at - titleCache[b].at; }).slice(0, keys.length - TITLE_CACHE_MAX + 1).forEach(function (k) { delete titleCache[k]; });
        var done = call(path, method, body);
        titleCache[key] = { at: now, done: done, title: type + '|' + tmdb };
        // A failure isn't kept: the next visit asks again.
        done.catch(function () { if (titleCache[key] && titleCache[key].done === done) delete titleCache[key]; });
        return done;
    }
    function forgetTitle(r) {
        var tmdb = r && r.ProviderIds && r.ProviderIds.Tmdb;
        if (!tmdb) return;
        Object.keys(titleCache).forEach(function (k) { if (titleCache[k].title === r.Type + '|' + tmdb) delete titleCache[k]; });
    }

    // begin
    // Once the shell has signed the viewer in, asks what they may do here. A viewer the server turns away sees why, and a
    // server that does not answer says so.
    function begin() {
        shell.then(function (session) {
            // Nobody signed in: what the last viewer saw isn't kept for the next.
            if (!session) { forgetHome(); return; }
            token = session.token;
            if (session.user) loadStrings(session.user.Id);
            return call('Me').then(start, function (err) {
                if (err.status === 403) denied();
                else if (token) unreachable();
            });
        });
    }

    // signedOut
    // The sign-in ended on the server: the page starts again, where the shell asks the viewer to sign in.
    function signedOut() { token = null; forgetHome(); location.reload(); }

    // The web client's settings this page follows, as the web client keeps them per user in this browser.
    function userSetting(userId, name) { if (!userId) return ''; try { return localStorage.getItem(userId + '-' + name) || ''; } catch (e) { return ''; } }

    // The viewer's language and date format, as their web client display settings have them (the browser's when
    // unset), and the web client's own strings in that language. English where it has none.
    var LOCALE;
    function validLocale(code) { try { return code && new Intl.DateTimeFormat(code) ? code : undefined; } catch (e) { return undefined; } }
    var stringsAsked = null, pageLanguage = null;
    function loadStrings(userId) {
        var language = userSetting(userId, 'language') || navigator.language || 'en-us';
        pageLanguage = language;
        LOCALE = validLocale(userSetting(userId, 'datetimelocale')) || validLocale(language);
        if (validLocale(language)) document.documentElement.lang = language;
        // Asked for once a language: started alongside Me once the shell knows the viewer (begin), it's the
        // same answer start then waits on.
        if (stringsAsked && stringsAsked.language === language) return stringsAsked.done;
        var done = S.loadTranslations(prefix + '/Necto/Translations?v=ASSET_VERSION', { language: language })
            .then(function (t) { WC.setStrings({ strings: t.strings, casing: t.casing, language: t.language }); translatePage(); });
        stringsAsked = { language: language, done: done };
        return done;
    }
    // The page's own markup that says what the web client says.
    function translatePage() {
        var tr = WC.tr, each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };
        // Markup marked with its key: data-tr for the web client's, data-str for the plugin's own. Text a language
        // has no string for keeps the markup's English.
        each('[data-tr]', function (n) { n.textContent = tr(n.getAttribute('data-tr'), n.textContent); });
        each('[data-tr-label]', function (n) { n.setAttribute('aria-label', tr(n.getAttribute('data-tr-label'), n.getAttribute('aria-label'))); });
        each('[data-tr-title]', function (n) { n.title = tr(n.getAttribute('data-tr-title'), n.title); });
        each('[data-str]', function (n) { var k = n.getAttribute('data-str'), t = WC.str(k); if (t !== k) n.textContent = t; });
        el('query').placeholder = tr('Search', 'Search');
        el('query').setAttribute('aria-label', tr('Search', 'Search'));
    }

    // Once the viewer is known: their language first, so the page is drawn in it.
    // The home rows are asked for at once too, as they take longest. They're drawn once the strings are in.
    function start(access) {
        me = access;
        // Only when the page opens on the search's own rows, not on a search, a list or a title.
        if (!ISSUES && access.CanRequest && !parseHash(location.hash).route) { loadDiscover(); earlyRequestRow = requestRow(); }
        loadStrings(access.UserId).then(function () { show_(access); });
    }
    var earlyRequestRow = null;
    function show_(access) {
        me = access;
        readDetailsSettings(access.UserId);
        hide('loading');
        // Administrators always have CanRequest from the server, and ReportIssues while issues are on.
        if (ISSUES ? !access.ReportIssues : !access.CanRequest) { denied(); return; }

        // Results come grouped into Movies, Shows, Artists and People, as in the web client's search. A type shows
        // only while a server is set up for it, so one alone is searched alone.
        var mayTypes = TYPES.filter(function (k) { return !!access[TYPE_ACCESS[k]]; });
        typeFilter = mayTypes.length === 1 ? mayTypes[0] : '';
        // Filters, in list pages' title bars.
        syncFilterButtons();
        el('listFilterButton').addEventListener('click', function () {
            var page = topPage();
            if (page && page.filterKind) openFilterPopover(page.filterKind, { types: page.filterKind === 'requests' && !typeFilter, genreType: page.filterType || typeFilter || null }, this);
        });
        el('listPrev').addEventListener('click', function () { turnPage(false); });
        el('listNext').addEventListener('click', function () { turnPage(true); });
        el('listActionButton').addEventListener('click', function () {
            var page = topPage();
            if (page && page.action) page.action.run(this);
        });
        el('listResetButton').addEventListener('click', function () {
            var page = topPage();
            if (page && page.filterKind) { resetFilters(page.filterKind); el('listFilterButton').focus(); }
        });
        ready = true;
        if (!openFromAddress()) el('query').focus();
        // The empty search's rows only when it shows: a page opened from the address draws them on the way back.
        if (!searchedQuery && !depth) showHome();
    }

    // ---------- addresses ----------
    // Every page has an address of its own, in the web client's form: #/search?query=…, #/requests for the
    // Requests page, and #/details?type=Movie&name=Inception&tmdb=27205 for a title or
    // #/details?type=Person&name=…&tmdb=… for a person. So Back from the web client, a reload or a copied link
    // comes back to the same place. A page known only by its address is looked up again.

    function parseHash(hash) {
        var m = /^#\/?([a-z]+)(?:\?(.*))?$/.exec(hash || ''), params = {};
        if (!m) return { route: '', params: params };
        try {
            (m[2] || '').split('&').forEach(function (pair) {
                var kv = pair.split('=');
                if (kv[0]) params[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || '').replace(/\+/g, ' ')).slice(0, 200);
            });
        } catch (e) { params = {}; }
        return { route: m[1], params: params };
    }
    function toQuery(params) {
        return Object.keys(params).filter(function (k) { return params[k]; })
            .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]).replace(/%20/g, '+'); }).join('&');
    }
    function addressOf(hash) { return location.pathname + location.search + (hash || ''); }
    // linkTo
    // A page's address as a link's href. The shell's base is the server root, so a bare #/… would leave the page.
    function linkTo(hash) { return hash ? addressOf(hash) : hash; }

    // The page under the stack: the search as last run.
    var searchedQuery = '', focusSearch = false;
    function rootHash() {
        return searchedQuery ? '#/search?' + toQuery({ query: searchedQuery }) : '';
    }
    // While a dialog is open its own history entry is the current one, which this must not take over.
    function syncRootAddress() {
        if (dialogOpen) return;
        if (!depth && location.hash !== rootHash()) history.replaceState({ depth: 0 }, '', addressOf(rootHash()));
    }

    // A page's address, worked out once as it opens: the Requests page and the discover and browse lists have their own, any other list keeps
    // the address of the page it was opened from.
    function pageHash(page, below) {
        if (page.type === 'title') return titleHash(page.item);
        if (page.type === 'person') return personHash(page.person);
        if (page.listHash) return page.listHash;
        return below ? below.hash : rootHash();
    }

    // A person always opens here, with what they're in that the library has and the rest of what they're in.
    function personHash(p) { return '#/details?' + toQuery({ type: 'Person', name: p.Name, tmdb: p.TmdbId }); }

    // The page an address stands for, or null for the search.
    function pageFromHash(hash) {
        // The issue page has no pages: an item's issue opens in a dialog over the search.
        if (ISSUES) return null;
        var target = parseHash(hash), p = target.params;
        if (target.route === 'details' && p.name && TYPES.indexOf(p.type) >= 0) return { type: 'title', link: p, hash: hash };
        if (target.route === 'details' && p.name && p.type === 'Person') return { type: 'person', person: { Name: p.name, TmdbId: p.tmdb || null }, hash: hash };
        var list = target.route === 'requests' ? requestsList(p.view === 'all' && me && me.IsAdministrator ? 'others' : 'mine')
            : target.route === 'search' && p.list ? (p.query ? searchList(p.list, p.query) : discoverList(p.list, p.name, p.type))
            : target.route === 'search' && p.browse ? browseList(p)
            : target.route === 'search' && p.collection ? collectionList(p)
            : target.route === 'search' && p.season ? seasonList({ Title: p.name || '', Year: p.year ? Number(p.year) : null, ProviderIds: idsOf(p) }, { Number: Number(p.season), Name: p.seasonName || '' }) : null;
        return list ? Object.assign({ type: 'list', hash: hash }, list) : null;
    }

    // The search an address names, run again when it differs from the one showing.
    function showRootFromHash(hash) {
        var target = parseHash(hash), p = target.params;
        // A title's search is for its name, so Back from it shows the title among the results.
        var q = target.route === 'search' ? (p.query || '') : target.route === 'details' && p.type !== 'Person' ? (p.name || '') : searchedQuery;
        if (q !== searchedQuery) {
            el('query').value = q;
            if (q) runSearch(); else clearSearch();
        }
        showView('search');
    }

    // On arrival. A link from the web client's search (no history state yet) gets the search under it, so Back
    // goes to the results. A reload keeps its place in the history, and the pages under it are looked up as
    // Back reaches them.
    function openFromAddress() {
        var hash = location.hash, page = pageFromHash(hash), state = history.state || {};
        // A reload on a dialog's entry is on the page under the dialog, at the same depth. The entry is taken
        // over for the page (without the dialog's mark) rather than another pushed after it.
        var known = typeof state.depth === 'number' && state.depth > 0;
        showRootFromHash(page && page.type === 'person' ? '' : hash);
        if (!page) {
            history.replaceState({ depth: 0 }, '', addressOf(rootHash()));
            // An item's address on the issue page (#/item?id=…), as a browser notification opens it.
            var target = parseHash(hash);
            if (ISSUES && target.route === 'item' && target.params.id) openIssue(target.params.id);
            return !!hash;
        }
        if (known) {
            depth = state.depth;
            pageStack[depth - 1] = page;
            history.replaceState({ depth: depth }, '', addressOf(page.hash));
        } else {
            history.replaceState({ depth: 0 }, '', addressOf(rootHash()));
            pageStack = [page];
            depth = 1;
            history.pushState({ depth: 1 }, '', addressOf(page.hash));
        }
        renderPage(page);
        return true;
    }

    // A title known only by its address. One carrying a TMDb id is looked up by it, which finds it however common
    // or long its name and whatever the search would rank first. Without one, or when TMDb has nothing by that id,
    // it's opened when a search result carries the same ids: arriving on its address runs the search for its name
    // under it (showRootFromHash), so it is picked out of those results. Only one reached otherwise, such as by
    // Forward after a reload, searches for itself. Not found, it says so and steps back.
    function resolveTitle(page) {
        var seq = ++renderSeq, p = page.link;
        current = null;
        clearDetails(p.name, null, p.type);
        var byId = /^\d+$/.test(p.tmdb || '')
            ? call('Titles/' + p.type + '/' + p.tmdb).then(function (item) { return (item && item.Result) || null; }, function (err) {
                if (err.status === 404) return null;
                throw err;
            })
            : Promise.resolve(null);
        byId.then(function (found) {
            if (found || seq !== renderSeq || topPage() !== page) return found;
            var searched = searching && searchedQuery === p.name.trim() ? searching : searchTitles(p.name, p.type);
            return searched.then(function (results) {
                if (!results) throw new Error(str('RequestsErrorSearchTryAgain'));
                return results.filter(function (r) {
                    var ids = r.ProviderIds || {};
                    return r.Type === p.type && ID_PARAMS.some(function (k) { return p[k[1]] && ids[k[0]] === p[k[1]]; });
                })[0] || null;
            });
        }).then(function (match) {
            if (seq !== renderSeq || topPage() !== page) return;
            if (!match) { toast(str('RequestsToastTitleNotFound')); history.back(); return; }
            // One the library has in full is Jellyfin's own page, in place of this one.
            if (match.LibraryItemId && !match.Partial) { location.replace(libraryHref(match.LibraryItemId)); return; }
            page.item = match;
            renderTitle(match);
        }).catch(function (err) { if (seq === renderSeq) { setOverview(''); setChildren(emptyState(str('RequestsErrorLoadTitle'), err.message)); } });
    }

    // An empty details page with just a name and poster, and a spinner where the rest will go, while it loads.
    function clearDetails(name, image, type) {
        setBackdrop(null);
        setLogo(null);
        setPoster(image, name, type);
        setName(name, null);
        ['detailMisc', 'detailButtons', 'detailRows', 'detailGroup'].forEach(function (id) { setHtml(el(id), ''); });
        hide('detailRows');
        setDetailRow('castCollapsible', '', '');
        setDetailRow('similarCollapsible', '', '');
        hide('detailMisc');
        hide('detailTagline');
        setOverview('');
        hide('detailLinks');
        setLifeDates(null);
        el('detailOverview').innerHTML = S.webPlaceholderLines(3);
        show('detailOverview');
        hide('overviewControls');
        setChildren('');
    }

    function refreshMe() {
        return call('Me').then(function (access) { me = access; }).catch(function () { /* keep what was known */ });
    }

    // MARK: homeSkeleton
    function homeSkeleton() { return S.webPlaceholderRow(8) + S.webPlaceholderRow(8) + S.webPlaceholderRow(8); }

    // MARK: gridSkeleton
    function gridSkeleton(count) { return S.webPlaceholderCards(count, GRID); }

    // ---------- navigation ----------
    // The search is the root. Every other page stacks on top of it, and the back arrow and the
    // browser's back and forward buttons walk the stack. Each history entry carries its depth in the stack,
    // so popstate can tell back from forward. Pages above the current depth are kept for forward.

    // The shell's search button, which goes back to the page's own search.
    var shellSearch = document.querySelector('.stolon-shell-search');
    // backToSearch
    // Back down the pages to the search, as Back would, with its field ready to type in.
    function backToSearch() {
        if (!depth) return;
        focusSearch = true;
        history.go(-depth);
    }

    // Details pages run under a see-through header, over their backdrop, and carry no title of their own.
    function showView(name) {
        ['search', 'details', 'list'].forEach(function (v) { if (v === name) show('view-' + v); else hide('view-' + v); });
        // Search goes back to the request page's own search, so it's off while that's showing.
        if (name === 'search') {
            if (shellSearch) { shellSearch.setAttribute('aria-disabled', 'true'); shellSearch.tabIndex = -1; }
            if (focusSearch) { focusSearch = false; el('query').focus({ preventScroll: true }); }
        }
        else if (shellSearch) { shellSearch.removeAttribute('aria-disabled'); shellSearch.removeAttribute('tabindex'); }
        el('pageTitleBar').classList.toggle('hide', name !== 'list');
        if (name !== 'details') { setBackdrop(null); current = null; renderSeq++; }
        // A list page left behind stops loading: hidden, its end always looks in view.
        if (name !== 'list') { listSeq++; if (listObserver) listObserver.disconnect(); listObserver = null; hide('listMore'); }
    }

    // As the web client's details page does with the viewer's settings (itemDetails: renderBackdrop and the banner):
    //  - 1000px wide and up, not on a phone: the page's fixed backdrop, faded in afresh for each title, when the
    //    details banner or backdrops are on. With backdrops off the theme puts the details on its own background
    //    (noBackdropTransparency), so the picture shows only in the banner space above them.
    //  - On a phone: the banner itself carries the picture, when the details banner is on.
    var detailsBanner = true, enableBackdrops = false;
    function setBackdrop(url) {
        var mobile = document.documentElement.classList.contains('layout-mobile');
        var page = url && !mobile && window.innerWidth >= 1000 && (detailsBanner || enableBackdrops) ? url : null;
        // The shell's page backdrop, faded in as the web client's.
        var old = document.querySelector('.backdropContainer > .backdropImage'), image = old.cloneNode(false);
        image.classList.add('backdropImageFadeIn');
        image.style.backgroundImage = page ? cssUrl(page) : '';
        old.parentNode.replaceChild(image, old);
        document.querySelector('body > .backgroundContainer').classList.toggle('withBackdrop', !!page);
        el('view-details').classList.toggle('noBackdropTransparency', !!page && !enableBackdrops);
        // The TMDb notice sits under the details, outside them: on the background the theme gives them, so the
        // page's backdrop ends at the banner and does not show again behind the notice.
        var details = document.querySelector('#view-details .detailPageWrapperContainer');
        el('tmdbFooter').style.background = page && !enableBackdrops && details ? getComputedStyle(details).background : '';
        // A fresh banner each time, so it fades in for each title as the web client's new page does.
        var banner = el('itemBackdrop'), fresh = banner.cloneNode(false);
        fresh.style.backgroundImage = url && mobile && detailsBanner ? cssUrl(url) : '';
        banner.parentNode.replaceChild(fresh, banner);
    }

    function topPage() { return depth ? pageStack[depth - 1] : null; }

    // Remembers where the page being left was scrolled to, for coming back to it.
    function leavePage() {
        var page = topPage();
        if (page) page.scrollY = window.scrollY; else rootScrollY = window.scrollY;
    }

    function pushPage(page) {
        if (!ready) return;
        clearTimeout(typingTimer);
        // What opened the page gets the focus back when Back returns from it.
        page.opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
        leavePage();
        pageStack.length = depth;
        page.hash = pageHash(page, topPage());
        pageStack.push(page);
        depth = pageStack.length;
        history.pushState({ depth: depth }, '', addressOf(page.hash));
        renderPage(page);
    }

    // Shows a page, with the focus on its heading so a screen reader starts there.
    function renderPage(page) {
        if (page.type === 'list') { showView('list'); renderList(page); el('pageTitle').focus({ preventScroll: true }); return; }
        showView('details');
        window.scrollTo(0, 0);
        if (page.type === 'title') { if (page.item) renderTitle(page.item); else resolveTitle(page); } else renderPerson(page.person);
        el('detailName').focus({ preventScroll: true });
    }

    // Back on a page: the focus returns to whatever opened the page just left. A page that has been redrawn since
    // has a new card or row heading in its place, found by what it opens. The search's rows and the Requests page,
    // redrawn once their requests are in, are tried again then (focusOnLoad).
    var focusOnLoad = null;
    function restoreFocus(left) {
        focusOnLoad = null;
        if (!left) return;
        var opener = left.opener;
        if (!(opener && opener.isConnected && opener.offsetParent)) opener = findOpener(left);
        if (opener) opener.focus({ preventScroll: true });
        else if (!depth) focusOnLoad = left;
    }
    function findOpener(left) {
        var want = left.item, match = null;
        if (left.type === 'list') {
            Array.prototype.some.call(document.querySelectorAll('[data-stolon-list]'), function (a) {
                var l = lists[a.getAttribute('data-stolon-list')];
                if (l && left.listHash && l.listHash === left.listHash && a.offsetParent) { match = a; return true; }
                return false;
            });
            return match;
        }
        Array.prototype.some.call(document.querySelectorAll('.cardImageContainer[data-stolon-card]'), function (node) {
            var entry = cards[node.getAttribute('data-stolon-card')], item = entry && entry.item;
            var same = item && want && (item === want || (item.Request && want.Request && item.Request.Id === want.Request.Id));
            if (same && node.offsetParent) { match = node; return true; }
            return false;
        });
        return match;
    }

    // The search under the stack, as it was left, its Requests row brought up to date.
    function renderRoot() {
        showView('search');
        if (!searchedQuery) showHome(true);
        window.scrollTo(0, rootScrollY);
    }

    // This page's own link, from the bar or the drawer, goes back to the search rather than loading the page again.
    document.addEventListener('click', function (e) {
        var own = e.target.closest('.stolon-shell-nav [aria-current], .stolon-shell-drawer-nav [aria-current], .stolon-shell-nav-menu [aria-current]');
        if (!own || !plainClick(e)) return;
        e.preventDefault();
        if (depth) history.go(-depth); else { window.scrollTo(0, 0); el('query').focus(); }
    });

    // ---------- browser notifications ----------
    // A form dialog with one checkbox and its description, as the web client's own settings pages have them
    // (checkboxContainer-withDescription): on or off in this browser, or why it can't be turned on. Stolon's page
    // script (StolonPage) asks the browser and signs it up, and every sentence is the plugin's own.
    var PUSH_TEXT = { on: 'RequestsPushOn', off: 'RequestsPushOff', denied: 'RequestsPushBlocked', insecure: 'RequestsPushNeedsHttps', install: 'RequestsPushInstall', unsupported: 'RequestsPushUnsupported' };
    // The page's own worker keeps its copy for the installed app. In a browser, notifications go through the worker
    // every user page shares at the server's root, so one subscription serves them all. The installed app keeps its
    // own, since a phone ties notifications to the app's own worker.
    var workerRegistration = null, appRegistration = null;
    function installed() {
        return navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    }
    function appWorker() {
        if (!appRegistration) appRegistration = navigator.serviceWorker.register(pageRoot + 'sw.js');
        return appRegistration;
    }
    function pushWorker() {
        if (!workerRegistration) {
            workerRegistration = installed() ? appWorker() : navigator.serviceWorker.register(prefix + '/Notifications/Push/Worker.js', { scope: prefix + '/' });
        }
        return workerRegistration;
    }
    // A browser that turned notifications on through the page's own worker moves to the shared one, so it never gets two.
    function dropAppSubscription() {
        if (installed() || !window.StolonPage) return Promise.resolve();
        return appWorker().then(function (own) {
            return own.pushManager.getSubscription().then(function (old) {
                if (!old) return null;
                return window.StolonPage.unsubscribeWebPush({ registration: own, remove: function (sub) { return call('/Notifications/Push/Unsubscribe', 'POST', sub).catch(function () { /* already forgotten */ }); } });
            });
        });
    }
    function openBrowserNotifications() {
        var push = window.StolonPage;
        openDialog(str('LabelBrowserNotifications'), '<div class="pushSettings">' + S.webSettingsCheckbox('chkBrowserNotifications', str('RequestsLabelNotifyInThisBrowser'), 'browserNotificationsState') + '</div>', null);
        var box = el('chkBrowserNotifications');
        function show(state) {
            box.checked = state === 'on';
            box.disabled = !(state === 'on' || state === 'off');
            el('browserNotificationsState').textContent = str(PUSH_TEXT[state] || 'RequestsPushUnsupported');
        }
        if (!push) { show('unsupported'); return; }
        // Only a page the browser counts as secure has a service worker to ask.
        var secure = window.isSecureContext && 'serviceWorker' in navigator;
        push.webPushState(secure ? pushWorker() : null).then(show, function () { show('unsupported'); });
        box.addEventListener('change', function () {
            var on = box.checked;
            box.disabled = true;
            var save = function (sub) { return call('/Notifications/Push/Subscribe', 'POST', sub); };
            var remove = function (sub) { return call('/Notifications/Push/Unsubscribe', 'POST', sub).catch(function () { /* already forgotten */ }); };
            var done = on
                ? dropAppSubscription().catch(function () { }).then(function () { return call('/Notifications/Push/Key'); }).then(function (k) { return push.subscribeWebPush({ registration: pushWorker(), publicKey: k.PublicKey, save: save }); })
                : push.unsubscribeWebPush({ registration: pushWorker(), remove: remove }).then(function (state) { return dropAppSubscription().catch(function () { }).then(function () { return state; }); });
            done.then(show, function () {
                toast(str(on ? 'RequestsErrorPushNotTurnedOn' : 'RequestsErrorPushNotTurnedOff'));
                push.webPushState(pushWorker()).then(show, function () { show('unsupported'); });
            });
        });
    }

    window.addEventListener('popstate', function (e) {
        // Before the viewer is known there is no page to show, and start() opens the one the address names.
        if (!ready) return;
        // The filter popover belongs to the page being left.
        closeFilterPopover();
        // An address typed or pasted in: opened as on arrival.
        if (!e.state) {
            if (dialogOpen) dropDialog();
            leavePage();
            pageStack = [];
            depth = 0;
            openFromAddress();
            return;
        }
        var state = e.state || {}, to = typeof state.depth === 'number' ? state.depth : 0;
        if (dialogOpen && !state.dialog) dropDialog();
        // Forward onto a dialog that has since closed: step back off it.
        else if (state.dialog && !dialogOpen) { history.back(); return; }
        if (state.dialog) return;
        // A page still known is shown as it was left. One known only by its address (from before a reload,
        // say) is looked up again from it.
        var known = to ? pageStack[to - 1] : null;
        if (to && (!known || known.hash !== location.hash)) known = pageFromHash(location.hash);
        if (to && !known) to = 0;
        if (to === depth && (to ? known === topPage() : location.hash === rootHash())) return;
        var left = topPage(), back = to < depth;
        leavePage();
        depth = to;
        if (depth) { pageStack[depth - 1] = known; renderPage(known); }
        else if (location.hash !== rootHash()) { showRootFromHash(location.hash); syncRootAddress(); }
        else renderRoot();
        if (back) restoreFocus(left);
    });

    // ---------- dialog ----------

    // Dialogs are the web client's, from Stolon's openWebDialog: form dialogs (request, decline) with Back and the title,
    // and its centered message dialog for confirmations (remove), Cancel then the action. One shows at a time.
    // As the web client's dialogHelper, an open dialog has its own history entry, so Back closes just the dialog.
    // Each opening gets a number: callbacks from an earlier dialog check it and leave a newer one alone.
    var dialog = null, dialogOpen = false, dialogPushed = false, dialogSeq = 0, returnFocus = null;
    // A dialog opened from another, such as an item's issue history, goes back to that one when it is dismissed.
    var dialogBack = null;
    // showDialog
    // Opens a dialog in place of the one showing. options are openWebDialog's, with footerClass for the footer and
    // onAction(id) for a footer button. Cancel, Back, Escape and a click outside dismiss it. Returns its number.
    function showDialog(options) {
        // A search the viewer was typing doesn't run behind the dialog, and nothing else stays open under it.
        clearTimeout(typingTimer);
        closeFilterPopover();
        if (!dialogOpen) returnFocus = document.activeElement;
        dialogBack = null;
        var previous = dialog;
        dialog = null;
        if (previous) previous.close('replaced');
        var opened = S.openWebDialog({
            look: options.look, title: options.title, html: options.html, text: options.text, content: options.content, buttons: options.buttons, footerHtml: options.footerHtml,
            onAction: function (id) {
                if (id === 'dialogCancel') return true;
                if (options.onAction) options.onAction(id);
                return false;
            },
            onClose: function (id) { if (dialog === opened) dialogClosed(id); }
        });
        if (options.footerClass) opened.footer.classList.add(options.footerClass);
        // A form takes the focus at its first field, as the web client's. On a touch screen it stays on Back, so the
        // keyboard doesn't open over the form at once. A confirmation keeps Stolon's, on Cancel.
        if (options.look !== 'message') {
            var touch = document.documentElement.classList.contains('layout-mobile');
            var first = (!touch && opened.content.querySelector('select, textarea, input:not(:disabled)')) || opened.element.querySelector('.btnCancel');
            if (first) first.focus();
        }
        dialog = opened;
        if (!dialogPushed) { history.pushState({ depth: depth, dialog: true }, ''); dialogPushed = true; }
        dialogOpen = true;
        return ++dialogSeq;
    }
    // The dialog showing closed: dismissed, it goes back to the one it opened from, else the page takes its focus back.
    function dialogClosed(id) {
        var back = dialogBack;
        dialog = null;
        dialogBack = null;
        if ((id === null || id === 'dialogCancel') && back) { back(); return; }
        dialogOpen = false;
        dialogSeq++;
        if (dialogPushed) {
            dialogPushed = false;
            if (history.state && history.state.dialog) history.back();
        }
        var focus = returnFocus;
        returnFocus = null;
        if (!focus || !focus.isConnected || focus.disabled || !focus.offsetParent) {
            focus = el('view-details').classList.contains('hide') ? null : el('detailButtons').querySelector('button:not(:disabled), a');
        }
        if (focus) focus.focus();
    }
    // The dialog's content, where its fields are.
    function dialogBody() { return dialog ? dialog.content : document.createElement('div'); }
    function openDialog(title, bodyHtml, submit) {
        return showDialog({
            title: title, html: bodyHtml,
            buttons: submit ? [{ id: 'dialogSubmit', text: submit.text, type: submit.type || 'submit' }] : [],
            onAction: function (id) { if (submit && id === 'dialogSubmit') submit.action(el('dialogSubmit')); }
        });
    }
    // A confirmation, with room under its sentence for what went wrong.
    function openConfirm(title, text, ok) {
        var error = document.createElement('div');
        error.className = 'stolon-web-error';
        error.id = 'dialogError';
        error.setAttribute('role', 'alert');
        return showDialog({
            look: 'message', title: title, text: text, content: error,
            buttons: [{ id: 'dialogCancel', text: WC.tr('ButtonCancel', 'Cancel') }, { id: 'dialogSubmit', text: ok.text, type: ok.type }],
            onAction: function (id) { if (id === 'dialogSubmit') ok.action(el('dialogSubmit')); }
        });
    }
    // Whether a dialog opened as number seq is still the one showing.
    function dialogLive(seq) { return dialogOpen && seq === dialogSeq; }
    // Takes the dialog down when the history entry under it is gone already.
    function dropDialog() {
        dialogPushed = false;
        dialogBack = null;
        if (dialog) dialog.close('history');
    }
    // Closing from the page takes the dialog's history entry back off. Then steps further back, if asked.
    function closeDialog(stepsBack) {
        var steps = (dialogPushed && history.state && history.state.dialog ? 1 : 0) + (stepsBack || 0);
        dialogPushed = false;
        dialogBack = null;
        if (dialog) dialog.close('done');
        if (steps) history.go(-steps);
    }

    // ---------- helpers ----------

    function runtime(minutes) {
        if (!minutes) return '';
        var h = Math.floor(minutes / 60), m = minutes % 60;
        var unit = function (n, u) { return new Intl.NumberFormat(LOCALE, { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n); };
        return h ? unit(h, 'hour') + (m ? ' ' + unit(m, 'minute') : '') : unit(m, 'minute');
    }
    function seasonCount(r) { return r.SeasonCount ? (r.SeasonCount === 1 ? str('RequestsSeasonCountOne') : str('RequestsSeasonCountMany', r.SeasonCount)) : ''; }
    function score(r) { return r.TmdbRating || r.CommunityRating || null; }
    function libraryHref(itemId) { return prefix + '/web/#/details?id=' + itemId; }
    function longDate(iso) {
        var d = new Date(iso);
        return isNaN(d) || d.getFullYear() < 1800 ? '' : d.toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric' });
    }
    function describeSeasons(seasons) {
        if (!seasons || !seasons.length) return str('RequestsRequestWholeShow');
        var sorted = seasons.slice().sort(function (a, b) { return a - b; }), parts = [];
        for (var i = 0; i < sorted.length; i++) {
            var start = sorted[i];
            while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
            parts.push(start === sorted[i] ? String(start) : start + '–' + sorted[i]);
        }
        return sorted.length === 1 ? str('NameSeasonNumber', parts[0]) : str('RequestsSeasonNumbers', parts.join(', '));
    }
    // What of a show a request asks for: its seasons, or its specials by name.
    function describeWanted(req) {
        if (!req.Specials || !req.Specials.length) return describeSeasons(req.Seasons);
        return req.Specials.map(function (x) { return x.Name || str('RequestsSpecialNumber', x.Number); }).join(', ');
    }
    function percent(p) { return Math.round(p * 100) + '%'; }

    // Where a title stands for the viewer: a short tag for the info row and the corner indicator.
    function standing(r) {
        var req = r.Request;
        if ((req && req.Status === 'Declined') || r.RequestStatus === 'Declined') return { cls: 'rejected', icon: 'thumb_down', tag: str('RequestsRequestStatusRejected') };
        if ((req && req.Status === 'Failed') || r.RequestStatus === 'Failed') {
            // Approved but not sent on yet: administrators see it's being retried. Requesters that it's approved.
            return me.IsAdministrator ? { cls: 'failed', icon: 'error', tag: str('RequestsRequestStatusRetrying') } : { cls: 'approved', icon: 'event', tag: str('StateApproved') };
        }
        if (droppedByArr(req)) return { cls: 'failed', icon: 'error', tag: str('RequestsRequestStatusNotDownloading') };
        // Made while its server didn't answer: it goes on once the server answers.
        if (waitingFor(req)) return { cls: 'requested', icon: 'cloud_off', tag: str('RequestsRequestStatusWaitingFor', req.WaitingFor) };
        if (r.LibraryItemId && r.Partial) return { cls: 'library', icon: 'check', tag: str('RequestsRequestStatusPartlyInLibrary') };
        if (r.LibraryItemId) return { cls: 'library', icon: 'check', tag: str('RequestsRequestStatusInLibrary') };
        if (r.RequestStatus === 'Pending') return { cls: 'requested', icon: 'hourglass_empty', tag: str('StatePending') };
        // Downloaded, waiting for the library to scan it in.
        if (downloaded(r)) return { cls: 'downloaded', icon: 'file_download', tag: str('RequestsRequestStatusDownloaded') };
        // Approved, or Radarr or Sonarr has it, and not downloaded yet.
        if (r.RequestStatus === 'Approved') {
            var p = req && typeof req.Progress === 'number' && req.Progress > 0 ? percent(req.Progress) : '';
            return { cls: 'approved', icon: 'event', tag: p ? str('RequestsRequestStatusApprovedProgress', p) : str('StateApproved') };
        }
        if (r.Partial) return { cls: 'requested', icon: 'schedule', tag: str('RequestsRequestStatusPartlyRequested') };
        if (r.Blocked) return { cls: 'rejected', icon: 'block', tag: str(me.IsAdministrator ? 'RequestsRequestStatusBlocked' : 'RequestsRequestStatusNotRequestable') };
        // Only administrators see this: some of a show is in Sonarr already.
        if (r.ArrHasFiles) return { cls: 'downloaded', icon: 'file_download', tag: str('RequestsRequestStatusPartlyDownloaded') };
        // In Radarr or Sonarr already, so it can't be requested. Requesters aren't told which.
        if (r.InArr) return { cls: 'approved', icon: 'event', tag: str(me.IsAdministrator ? 'RequestsRequestStatusMonitored' : 'StateWaiting') };
        return null;
    }

    // The same title from two places (a search result and a request's card): same type and a shared id.
    function sameTitle(a, b) {
        var x = a.ProviderIds || {}, y = b.ProviderIds || {};
        return a.Type === b.Type && ID_PARAMS.some(function (k) { return x[k[0]] && x[k[0]] === y[k[0]]; });
    }

    // Whether someone (the viewer, or whoever an administrator requests for) may request a type: their permission,
    // and a server set up for it.
    function mayType(type, who) { return !!(who || me)[TYPE_ACCESS[type] || 'Movies']; }
    // The profiles someone picks from for a type. None only when its server isn't set up.
    function profilesOf(type, who) { who = who || me; return (type === 'Series' ? who.ShowProfiles : isMusic(type) ? who.MusicProfiles : who.MovieProfiles) || []; }
    // Whether someone's requests of a type are approved as they're made.
    function autoApproves(type, who) { return type === 'Series' ? !!who.AutoApproveShows : isMusic(type) ? !!who.AutoApproveMusic : !!who.AutoApproveMovies; }

    // A movie Radarr has already downloaded is on its way to the library, so it isn't requested or blocked again.
    // Requesters get Downloaded, which doesn't name Radarr. Administrators also see ArrHasFiles.
    // Downloaded and waiting for the library to scan it in: as search marks it, or its request has all its files.
    function downloaded(r) { return !!r.Downloaded || (!!r.ArrHasFiles && r.Type === 'Movie') || (!!r.Request && r.Request.Status === 'Approved' && r.Request.Progress >= 1); }

    function canRequestSpecials(r) {
        return r.Type === 'Series' && !!me.AllowSpecials && !!me.CanRequest && !!me.Series && !(r.Blocked && !me.IsAdministrator);
    }
    // A title Radarr or Sonarr already has can't be requested (the server refuses it too). A declined request doesn't
    // stop one. Partial is the server's: a library show missing seasons.
    function canRequest(r) {
        var status = r.RequestStatus === 'Declined' ? null : r.RequestStatus;
        // The blocklist holds back everyone but administrators.
        return !!me.CanRequest && mayType(r.Type) && !(r.Blocked && !me.IsAdministrator) && !downloaded(r) && !r.InArr
            && ((!r.LibraryItemId && !status) || !!r.Partial) && !(r.Request && r.Request.Status !== 'Declined');
    }

    // A request still open that Radarr or Sonarr no longer has (removed there after it was sent): it no longer
    // holds a place, and its requester may remove it and ask again.
    function droppedByArr(req) { return !!req && !!req.RemovedFromArr && !!openStatus(req.Status); }
    // The server a request waits for, made while it didn't answer, while it's pending or approved. Null for any other.
    function waitingFor(req) { return req && req.WaitingFor && (req.Status === 'Pending' || req.Status === 'Approved') ? req.WaitingFor : null; }

    // A request's card, shaped like a search result so it opens the same details page.
    function fromRequest(req) {
        return {
            Type: req.Type, Title: req.Title, ArtistName: req.ArtistName, Year: req.Year, Overview: req.Overview, PosterUrl: req.PosterUrl, BackdropUrl: req.BackdropUrl,
            ProviderIds: req.ProviderIds || {}, LibraryItemId: req.LibraryItemId, Genres: [],
            RequestStatus: openStatus(req.Status), RequestId: req.Id,
            // As the server's MayRemove: the requester's own while pending or dropped by Radarr or Sonarr. Any waiting
            // or dropped one for administrators.
            CanCancel: (req.UserId === me.UserId && (req.Status === 'Pending' || droppedByArr(req)))
                || (me.IsAdministrator && (req.Status === 'Pending' || req.Status === 'Failed' || droppedByArr(req))),
            Partial: req.Status === 'PartiallyAvailable', Request: req
        };
    }

    // A request's status as a title's RequestStatus: one that's done (in the library, or declined) no longer holds it.
    function openStatus(status) { return status === 'Available' || status === 'Declined' ? null : status; }

    var emptyState = S.webEmptyState;

    // ---------- cards ----------
    // Every card on the page is registered under a key, so one click handler can open what it shows. A card's
    // entry goes when the markup holding it is replaced, so the registry only holds what is on the page.

    // Replaces a container's markup, first dropping the registry entries of the cards and rows inside it.
    function prune(node) {
        Array.prototype.forEach.call(node.querySelectorAll('[data-stolon-card]'), function (n) { delete cards[n.getAttribute('data-stolon-card')]; });
        Array.prototype.forEach.call(node.querySelectorAll('[data-stolon-list]'), function (n) { delete lists[n.getAttribute('data-stolon-list')]; });
    }
    function setHtml(node, html) { prune(node); node.innerHTML = html; }

    // Cards are jellyfin-web's own (cardBuilder.js and indicators.js), built by Stolon's webCard. The card functions
    // below feed it this page's titles and people instead of library items.
    var cardSeq = 0;
    // Rows of cards scroll (overflowPortrait). List pages lay them out in a grid (portrait), as the web client's do.
    // A card function takes its item and a shape, and a card keeps its shape when it is redrawn.
    var ROW = S.WEB_CARD_ROW, GRID = S.WEB_CARD_GRID;
    // A title's standing as the played indicator's round badge, in the standing's own colour. What the library has
    // keeps the theme's.
    function indicatorOf(s) { return s ? { icon: s.icon, title: s.tag, className: s.cls === 'library' ? '' : s.cls + 'Indicator' } : null; }
    // What shows behind a poster while it loads: a colour for a movie or a show.
    function imageClassOf(type) { return type === 'Movie' ? 'movieCardBackground' : type === 'Series' ? 'seriesCardBackground' : type === 'Music' ? 'musicArtistCardBackground' : ''; }
    // An album's card is square, as the web client's: in a row, and in a list page's grid.
    function shapeOf(type, shape) { return type !== 'Album' ? shape : shape === GRID ? 'square' : shape === ROW ? 'overflowSquare' : shape; }
    function cardsHtml(items, card, shape) { return items.map(function (x) { return card(x, shape || ROW); }).join(''); }
    // The year, or the run of years for a show, as the web client's card and info row show it: "2005 - 2013" for
    // one that has ended (EndYear, from the server), "2020 - Present" for one still running.
    function years(r) {
        if (!r.Year) return '';
        if (r.Type !== 'Series') return String(r.Year);
        if (r.EndYear && r.EndYear !== r.Year) return r.Year + ' - ' + r.EndYear;
        return r.Year + (r.Status === 'Continuing' ? ' - ' + str('RequestsSeriesPresent') : '');
    }
    // A link to a title on this page, as the web client's search links to it: what opening it in a new tab shows.
    function titleHref(r) {
        return r.LibraryItemId && !r.Partial ? libraryHref(r.LibraryItemId) : linkTo(titleHash(r));
    }
    function titleHash(r) {
        var ids = r.ProviderIds || {}, params = { type: r.Type, name: r.Title || '' };
        ID_PARAMS.forEach(function (k) { if (ids[k[0]]) params[k[1]] = ids[k[0]]; });
        return '#/details?' + toQuery(params);
    }

    // A title's card, as the web client's: poster, title and year, and where it stands in the corner. Hovering one
    // that can be requested offers it in the middle of the poster, where the web client puts play. A title with a
    // request also shows its download's progress along the poster, and on it Approve and Reject for an
    // administrator while it waits, or Remove for its requester once the download was dropped.
    function titleCard(r, shape) {
        shape = shapeOf(r.Type, shape);
        var key = 't' + (++cardSeq), req = r.Request;
        cards[key] = { type: 'title', item: r, shape: shape, render: function () { return titleCard(r, shape); } };
        // Each button's accessible name says which title it acts on, under its one word tooltip.
        var named = r.Title + (r.Year ? ' (' + r.Year + ')' : '');
        var fab = canRequest(r) ? { action: 'request', key: key, icon: 'playlist_add', title: str('RequestsButtonRequest'), label: str('RequestsLabelRequestTitle', named) } : null;
        var buttons = [];
        if (req && me.IsAdministrator && (req.Status === 'Pending' || req.Status === 'Failed')) {
            var retry = req.Status === 'Failed';
            buttons.push({ action: 'approve', key: key, icon: retry ? 'refresh' : 'thumb_up', title: retry ? WC.tr('Retry', 'Retry') : str('ButtonApprove'), label: str(retry ? 'RequestsLabelRetryTitle' : 'TitleApproveName', named) },
                { action: 'decline', key: key, icon: 'thumb_down', title: str('RequestsButtonReject'), label: str('RequestsLabelRejectTitle', named) });
        }
        if (req && req.UserId === me.UserId && droppedByArr(req)) buttons.push({ action: 'cancel', key: key, icon: 'delete_sweep', title: WC.tr('ButtonRemove', 'Remove'), label: str('TitleRemoveName', named) });
        var progress = req && typeof req.Progress === 'number' && (req.Status === 'Approved' || req.Status === 'PartiallyAvailable') ? req.Progress : null;
        var s = standing(r);
        // An album's second line is its artist, as the web client's.
        var secondary = r.Type === 'Album' ? r.ArtistName || years(r) : years(r);
        return S.webCard({ key: key, shape: shape, href: titleHref(r), type: r.Type, image: r.PosterUrl, imageClass: imageClassOf(r.Type), title: r.Title, secondary: secondary, indicator: indicatorOf(s), status: s && s.tag, fab: fab, progress: progress, buttons: buttons });
    }

    // A request's card: its title's, opened from the request.
    function requestCard(req, shape) { return titleCard(fromRequest(req), shape); }

    // A person's card. As the web client's: in Cast & Crew (given a subtitle, such as their role) a personCard with
    // two lines. In search results a plain card with just the name.
    function personCard(p, shape, subtitle) {
        var key = 'p' + (++cardSeq), cast = subtitle !== undefined;
        cards[key] = { type: 'person', person: p };
        return S.webCard({ key: key, shape: shape, href: linkTo(personHash(p)), type: 'Person', image: p.ImageUrl, title: p.Name, secondary: subtitle, personCard: cast, oneLine: !cast });
    }

    // A library title the web client knows (More Like This), opened in the web client itself.
    function jellyfinCard(item) {
        var tag = item.ImageTags && item.ImageTags.Primary;
        return S.webCard({
            href: libraryHref(item.Id), type: item.Type, title: item.Name, secondary: item.ProductionYear ? String(item.ProductionYear) : '',
            image: tag ? prefix + '/Items/' + item.Id + '/Images/Primary?fillHeight=480&quality=90&tag=' + tag : null,
            indicator: indicatorOf({ cls: 'library', icon: 'check', tag: str('RequestsRequestStatusInLibrary') })
        });
    }

    // Redraws, in place, every card on the page showing this title, wherever it is: search rows, list pages, person
    // pages. The rows around them keep their scroll, and focus inside a card moves to its replacement.
    function refreshCards(item) {
        var done = [];
        Array.prototype.forEach.call(document.querySelectorAll('[data-stolon-card]'), function (node) {
            var entry = cards[node.getAttribute('data-stolon-card')], root = node.closest('.card');
            if (!entry || entry.item !== item || !entry.render || !root || done.indexOf(root) >= 0) return;
            done.push(root);
            var focused = root.contains(document.activeElement), opener = root.contains(returnFocus), holder = document.createElement('div');
            holder.innerHTML = entry.render();
            var fresh = holder.firstChild;
            prune(root);
            root.parentNode.replaceChild(fresh, root);
            if (opener) returnFocus = fresh.querySelector('.cardImageContainer');
            if (focused) fresh.querySelector('.cardImageContainer').focus();
        });
    }

    // A plain left click, which the page answers itself. One with a modifier opens the link in a new tab or
    // window, as any link.
    function plainClick(e) { return e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey); }

    document.addEventListener('click', function (e) {
        if (!ready) return;
        var quick = e.target.closest('[data-stolon-action]');
        if (quick) { e.preventDefault(); quickAction(quick.getAttribute('data-stolon-action'), quick.getAttribute('data-stolon-key'), quick); return; }
        var c = e.target.closest('[data-stolon-card]');
        if (!c || !plainClick(e)) return;
        e.preventDefault();
        var target = cards[c.getAttribute('data-stolon-card')];
        if (!target || target.type === 'episode') return;
        if (target.type === 'issue') { openIssue(target.item.Id); return; }
        // A season opens its episodes' list.
        if (target.type === 'list') { pushPage(Object.assign({ type: 'list' }, target.list)); return; }
        // A title the library already has in full opens on Jellyfin's own page. The request page is for the rest, and
        // for people.
        var item = target.type === 'title' && target.item;
        if (item && item.LibraryItemId && !item.Partial) { location.href = libraryHref(item.LibraryItemId); return; }
        pushPage(target);
    });

    // Posters, as the web client's lazyLoader loads them: each card's set as its background once it comes near to
    // being seen (sideways in a row too), and faded in, quickly when it was already loaded.
    // Near is within 200px above or below the window, rather than a whole screen of rows nobody may scroll to. And
    // sideways, half a row's width past its scrolled edge (scrollMargin, which reaches past each row's own clipping.
    // A browser without it loads a card as it scrolls in), so the next posters are in before the row gets to them.
    var LAZY_MARGINS = { rootMargin: '200px 50%', scrollMargin: '0px 50%' };
    var lazyImages = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            var node = entry.target, src = node.getAttribute('data-src');
            lazyImages.unobserve(node);
            if (!src) return;
            var image = new Image(), started = Date.now();
            image.onload = image.onerror = function () {
                requestAnimationFrame(function () {
                    node.style.backgroundImage = cssUrl(src);
                    node.removeAttribute('data-src');
                    node.classList.add(Date.now() - started < 100 ? 'lazy-image-fadein-fast' : 'lazy-image-fadein');
                });
            };
            // The server's copy, which the poster is then drawn from.
            image.src = WC.artwork(src);
        });
    }, LAZY_MARGINS);
    // Every card poster (.lazy[data-src]) put on the page, wherever it's added, is watched for.
    new MutationObserver(function (changes) {
        changes.forEach(function (change) {
            Array.prototype.forEach.call(change.addedNodes, function (n) {
                if (n.nodeType !== 1) return;
                if (n.matches('.lazy[data-src]')) lazyImages.observe(n);
                Array.prototype.forEach.call(n.querySelectorAll('.lazy[data-src]'), function (x) { lazyImages.observe(x); });
            });
        });
    }).observe(document.body, { childList: true, subtree: true });

    // A row of cards on a page of rows (the empty search and search results), in the web client's markup (Stolon's webCardSection):
    // full width as the web client's home rows, the heading and the cards padded in from both edges, so a scrolled
    // row runs on under the gutters to the screen's edges. A row with a list page to open has the home row heading,
    // a link with its chevron. Others the search page's plain heading. The details page's rows are the template's
    // own sections (setDetailRow).
    var lists = {};
    function section(title, inner, scroll, list) {
        var id = 'sec' + (++cardSeq), listHref = null;
        if (list) {
            lists[id] = list;
            list.title = list.title || title;
            // Its own address, so opening it in a new tab works.
            listHref = linkTo(list.listHash || (topPage() ? topPage().hash : rootHash())) || addressOf('');
        }
        return S.webCardSection({ id: id, title: title, inner: inner, scroll: scroll, listHref: listHref, listKey: id });
    }

    document.addEventListener('click', function (e) {
        var l = e.target.closest('[data-stolon-list]');
        if (l && lists[l.getAttribute('data-stolon-list')] && plainClick(e)) { e.preventDefault(); pushPage(Object.assign({ type: 'list' }, lists[l.getAttribute('data-stolon-list')])); }
    });

    // Scroll arrows only for rows wider than the screen, each greyed at its end, as the web client's.
    // As the web client's (emby-scrollbuttons): the arrows themselves are hidden, and disabled, while the row
    // fits. The box stays.
    function syncScrollButtons() {
        // Every row measured first, then every button set, so the page is laid out once rather than once a row.
        var rows = Array.prototype.map.call(document.querySelectorAll('[data-stolon-buttons]'), function (buttons) {
            var row = el(buttons.getAttribute('data-stolon-buttons'));
            return { buttons: buttons, row: row, size: row ? { width: row.scrollWidth, shown: row.clientWidth, left: row.scrollLeft } : null };
        });
        rows.forEach(function (x) {
            var size = x.size, overflows = !!size && size.width > size.shown + 20;
            var prev = x.buttons.querySelector('[data-stolon-direction="-1"]'), next = x.buttons.querySelector('[data-stolon-direction="1"]');
            prev.hidden = !overflows;
            next.hidden = !overflows;
            prev.disabled = !overflows || size.left <= 1;
            next.disabled = !overflows || size.left + size.shown >= size.width - 1;
        });
    }
    var syncQueued = false;
    function queueSync() {
        if (syncQueued) return;
        syncQueued = true;
        requestAnimationFrame(function () { syncQueued = false; syncScrollButtons(); });
    }
    // Only changes that add or remove a row's buttons, or cards in a row, need the buttons set again.
    new MutationObserver(function (changes) {
        if (changes.some(function (c) { return c.target.closest && c.target.closest('.emby-scroller, #results, #childrenContent, #detailRows, .rq-homeRow') || Array.prototype.some.call(c.addedNodes, function (n) { return n.nodeType === 1 && (n.matches('[data-stolon-buttons]') || !!n.querySelector('[data-stolon-buttons]')); }); })) queueSync();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('scroll', function (e) { if (e.target.classList && e.target.classList.contains('emby-scroller')) queueSync(); }, true);
    window.addEventListener('resize', queueSync);

    // A whole row as a page: the first page of cards, then the next each time the end scrolls into view. The page
    // keeps what it has loaded and where it was scrolled, so coming back to it carries on from there.
    var listObserver = null, listSeq = 0, listRetry = null;
    // A list's title, with a short one on a phone where the row has one (Trending for Trending Shows), so the count,
    // Filter and paging keep their room.
    function syncListTitle(page) {
        el('pageTitle').innerHTML = page.shortTitle
            ? '<span class="rq-titleFull">' + esc(page.title) + '</span><span class="rq-titleShort">' + esc(page.shortTitle) + '</span>'
            : esc(page.title);
        el('pageTitle').setAttribute('aria-label', page.title);
    }
    // The count beside a list page's title, as the web client's library pages show their total, once it is known.
    function syncListCount(page) {
        if (page.pageSize) {
            // Paged, as the web client's: "1-100 of 532" while there's more than a page, the total otherwise, and a
            // bullet while the page loads.
            // A list read from TMDb skips what the viewer can't request, so its total isn't known: the range alone.
            var many = page.total > page.pageSize || page.start > 0, exact = !page.paged || page.exact;
            // Counted by what's shown: a list read from TMDb skips titles, so where it stands in TMDb runs ahead.
            var first = page.items.length ? page.before + 1 : 0, last = page.before + page.items.length;
            el('pageCountLabel').textContent = page.loading ? '\u2219'
                : !page.items.length ? String(page.before)
                : !exact ? first + '-' + last
                : many ? WC.format(WC.tr('ListPaging', '{0}-{1} of {2}'), first, last, page.total)
                : String(page.total);
            el('pageCount').classList.remove('hide');
            return;
        }
        // A list read from TMDb skips what the viewer can't request, so its total is TMDb's, not what shows: no count.
        var known = isFinite(page.total) && (!page.paged || page.exact);
        el('pageCountLabel').textContent = known ? String(page.total) : '';
        el('pageCount').classList.toggle('hide', !known);
    }
    // The viewer's library page size, as the web client keeps it (Display, Library page size): 100 unless set. 0
    // shows a list whole, read on as it scrolls.
    function libraryPageSize() {
        var n = parseInt(userSetting(me && me.UserId, 'libraryPageSize'), 10);
        return n === 0 ? 0 : n > 0 ? n : 100;
    }
    function renderList(page) {
        if (libraryPageSize() > 0) { renderPaged(page); return; }
        el('listPaging').classList.add('hide');
        // Read a page at a time before: read again from the start.
        if (page.pageSize) page.items = null;
        page.pageSize = 0;
        var seq = ++listSeq, busy = false, PAGE = 48;
        if (!page.items) { page.items = []; page.total = Infinity; page.next = null; page.paged = false; }
        syncListTitle(page);
        // Lists offer their filters, as the web client's library pages do.
        el('listFilterButton').classList.toggle('hide', !page.filterKind);
        syncFilterButtons();
        syncListAction(page);
        syncListCount(page);
        hide('listError');
        setHtml(el('listItems'), cardsHtml(page.items, page.card, GRID));
        window.scrollTo(0, page.scrollY || 0);
        if (listObserver) listObserver.disconnect();
        function more() {
            if (busy || page.items.length >= page.total || seq !== listSeq) return;
            busy = true;
            // The first page with placeholder cards in its place. Later ones with the spinner under the cards.
            var first = !page.items.length;
            if (first) { hide('listMore'); setHtml(el('listItems'), gridSkeleton(18)); } else show('listMore');
            hide('listError');
            page.fetch(page.next != null ? page.next : page.items.length, PAGE).then(function (result) {
                if (seq !== listSeq) return;
                busy = false;
                // A request that moved further along the list since its page was read (approved, say) isn't shown twice.
                if (page.filterKind === 'requests') {
                    var have = {};
                    page.items.forEach(function (x) { if (x && x.Id) have[x.Id] = true; });
                    result.items = result.items.filter(function (x) { return !(x && x.Id && have[x.Id]); });
                }
                page.items = page.items.concat(result.items);
                // A list read on from where the server says (its titles skipped or hidden) ends when it says so.
                if (result.paged) {
                    page.paged = true;
                    page.exact = !!result.exact;
                    page.next = result.next;
                    page.total = result.next == null ? page.items.length : Math.max(result.total, page.items.length + 1);
                } else {
                    page.total = result.items.length ? result.total : page.items.length;
                }
                syncListCount(page);
                if (first) setHtml(el('listItems'), cardsHtml(result.items, page.card, GRID));
                else el('listItems').insertAdjacentHTML('beforeend', cardsHtml(result.items, page.card, GRID));
                if (page.items.length >= page.total) { hide('listMore'); return; }
                show('listMore');
                if (el('listMore').getBoundingClientRect().top < innerHeight + 400) more();
            }).catch(function (err) {
                if (seq !== listSeq) return;
                busy = false;
                hide('listMore');
                if (first) setHtml(el('listItems'), '');
                el('listError').innerHTML = emptyState(page.items.length ? str('RequestsErrorLoadMore') : str('RequestsErrorLoadList', page.title), err.message,
                    S.webRaisedButton('listRetry', WC.tr('Retry', 'Retry')));
                show('listError');
            });
        }
        listRetry = more;
        listObserver = new IntersectionObserver(function (entries) { if (entries[0].isIntersecting) more(); }, { rootMargin: '400px' });
        listObserver.observe(el('listMore'));
        if (!page.items.length) more();
        else if (page.items.length < page.total) show('listMore'); else hide('listMore');
    }
    document.addEventListener('click', function (e) { if (e.target.closest('#listRetry') && listRetry) listRetry(); });

    // A list a page at a time, as the web client's library pages (LibraryToolbar's Pagination): the page size the
    // viewer set, Previous and Next at the end of the title bar, and each page read in place of the last, from the
    // top. A list read from TMDb carries on where the server says the last page stopped, as it skips what the
    // filters leave out, so Previous goes back to where each page began.
    function renderPaged(page) {
        var seq = ++listSeq, size = libraryPageSize();
        if (listObserver) listObserver.disconnect();
        listObserver = null;
        hide('listMore');
        if (!page.items || page.pageSize !== size) { page.items = []; page.start = 0; page.starts = []; page.before = 0; page.befores = []; page.total = 0; page.next = null; page.loaded = false; page.pageSize = size; }
        page.before = page.before || 0;
        page.befores = page.befores || [];
        syncListTitle(page);
        el('listFilterButton').classList.toggle('hide', !page.filterKind);
        syncFilterButtons();
        syncListAction(page);
        hide('listError');
        setHtml(el('listItems'), cardsHtml(page.items, page.card, GRID));
        function syncPaging() {
            // A list that fits on one page has nothing to page through, so Previous and Next show only once there is more.
            el('listPaging').classList.toggle('hide', page.start === 0 && page.next == null);
            el('listPrev').disabled = !!page.loading || page.start === 0;
            el('listNext').disabled = !!page.loading || page.next == null;
            el('listPrev').title = WC.tr('Previous', 'Previous');
            el('listNext').title = WC.tr('Next', 'Next');
            el('listPrev').setAttribute('aria-label', el('listPrev').title);
            el('listNext').setAttribute('aria-label', el('listNext').title);
            syncListCount(page);
        }
        listRetry = function () { page.loaded = false; renderPaged(page); };
        // Focus goes back to Previous or Next only after the load they started.
        var turned = page.turned;
        page.turned = null;
        if (page.loaded) { window.scrollTo(0, page.scrollY || 0); syncPaging(); return; }
        page.loading = true;
        page.loadSeq = seq;
        syncPaging();
        setHtml(el('listItems'), gridSkeleton(Math.min(size, 24)));
        page.fetch(page.start, size).then(function (result) {
            if (page.loadSeq === seq) page.loading = false;
            if (seq !== listSeq) return;
            page.loaded = true;
            page.items = result.items;
            page.paged = !!result.paged;
            page.exact = !!result.exact;
            // Where the next page starts: where the server says, for a list it reads on from. Else a page on.
            page.next = result.paged ? result.next : (page.start + result.items.length < result.total ? page.start + size : null);
            page.total = result.paged ? (result.next == null ? page.start + result.items.length : Math.max(result.total, page.start + result.items.length + 1)) : result.total;
            // An empty list says so, as the web client's libraries do, under the list's own title in the bar.
            setHtml(el('listItems'), page.items.length || page.start ? cardsHtml(page.items, page.card, GRID)
                : '<div class="rq-fullRow">' + emptyState(str(page.filterKind && isFiltered(filterOf(page.filterKind)) ? 'RequestsMessageNothingMatches' : 'RequestsMessageNothingLeft'), '') + '</div>');
            syncPaging();
            // The button that turned the page keeps focus, or its partner when it's now off.
            if (turned) {
                var again = el(turned), other = el(turned === 'listNext' ? 'listPrev' : 'listNext');
                (again.disabled ? other : again).focus();
            }
        }).catch(function (err) {
            if (page.loadSeq === seq) page.loading = false;
            if (seq !== listSeq) return;
            syncPaging();
            setHtml(el('listItems'), '');
            el('listError').innerHTML = emptyState(str('RequestsErrorLoadList', page.title), err.message, S.webRaisedButton('listRetry', WC.tr('Retry', 'Retry')));
            show('listError');
        });
    }
    // Back to where the page before began, and how many showed before it.
    function pageBack(page) {
        page.start = page.starts.length ? page.starts.pop() : Math.max(0, page.start - page.pageSize);
        page.before = page.befores.length ? page.befores.pop() : Math.max(0, page.before - page.pageSize);
    }
    function turnPage(forward) {
        var page = topPage();
        if (!page || page.type !== 'list' || !page.pageSize || page.loading) return;
        page.turned = forward ? 'listNext' : 'listPrev';
        if (forward) { if (page.next == null) return; page.starts.push(page.start); page.befores.push(page.before); page.start = page.next; page.before += page.items.length; }
        else { if (!page.start) return; pageBack(page); }
        page.loaded = false;
        page.items = [];
        page.scrollY = 0;
        window.scrollTo(0, 0);
        renderPaged(page);
    }

    // Takes a request out of the list pages in the stack, and its cards off an open one, without reloading them.
    // Matched by id, since a list page may hold its own copy of the request.
    function dropFromLists(req) {
        var sameRequest = function (x) { return x === req || (x && req && x.Id && x.Id === req.Id); };
        var indexIn = function (list) { for (var n = 0; list && n < list.length; n++) { if (sameRequest(list[n])) return n; } return -1; };
        pageStack.forEach(function (page) {
            var i = indexIn(page.items);
            if (i < 0) return;
            page.items.splice(i, 1);
            page.total--;
            // A page at a time: read again when it's shown, or the one before when it was the last on its page.
            if (page.pageSize) {
                page.loaded = false;
                if (!page.items.length && page.start > 0) pageBack(page);
            }
        });
        Array.prototype.forEach.call(el('listItems').querySelectorAll('.cardImageContainer[data-stolon-card]'), function (node) {
            var entry = cards[node.getAttribute('data-stolon-card')], root = node.closest('.card');
            if (entry && entry.item && sameRequest(entry.item.Request) && root) { prune(root); root.remove(); }
        });
        var page = topPage();
        // A page at a time: the page is read again, so the next one's first fills the gap, or the one before when
        // it was the last on its page.
        if (page && page.type === 'list' && page.pageSize && !page.loading) {
            if (!page.loaded) renderPaged(page);
            return;
        }
        if (page && page.type === 'list') syncListCount(page);
        if (page && page.type === 'list' && page.items && !page.items.length && page.total <= 0) setHtml(el('listItems'), '<div class="rq-fullRow">' + emptyState(str('RequestsMessageNothingLeft'), '') + '</div>');
    }

    document.addEventListener('click', function (e) {
        var b = e.target.closest('[data-stolon-scroll]');
        if (!b) return;
        var row = el(b.getAttribute('data-stolon-scroll'));
        if (row) row.scrollTo({ left: scrollStop(row, parseInt(b.getAttribute('data-stolon-direction'), 10)), behavior: 'smooth' });
    });

    // scrollStop
    // Where a row's arrow scrolls to: forward, to the first card cut off at the right edge, and back, to the
    // first card that ends a screen before the left edge, so each tap lands on a whole card and never past the row.
    //
    // Inputs
    // row [Element]: The scrolling row.
    // dir [number]: 1 forward, -1 back.
    //
    // Output
    // [number]: The row's scrollLeft to scroll to.
    function scrollStop(row, dir) {
        var left = row.scrollLeft, shown = row.clientWidth, max = row.scrollWidth - shown;
        var pad = parseFloat(getComputedStyle(row).paddingLeft) || 0;
        var origin = row.getBoundingClientRect().left - left + pad;
        var slider = row.querySelector('.scrollSlider') || row;
        var starts = Array.prototype.map.call(slider.children, function (c) {
            var r = c.getBoundingClientRect();
            return { start: r.left - origin, end: r.right - origin };
        });
        var stop = dir > 0 ? left + shown : left - shown;
        if (dir > 0) {
            var cut = starts.filter(function (c) { return c.end > left + shown + 1; })[0];
            if (cut && cut.start > left + 1) stop = cut.start;
        } else {
            var first = starts.filter(function (c) { return c.start >= left - shown - 1; })[0];
            if (first && first.start < left - 1) stop = first.start;
        }
        return Math.max(0, Math.min(max, Math.round(stop)));
    }

    // ---------- search ----------

    // A div rather than a form, as the web client's search: its stylesheet narrows every form to 54em.
    el('query').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(typingTimer); runSearch(); } });
    var typingTimer = null;
    el('query').addEventListener('input', function () {
        clearTimeout(typingTimer);
        // An emptied field empties the page, as the web client's search goes back to what it shows before a search.
        if (!el('query').value.trim()) { clearSearch(); return; }
        typingTimer = setTimeout(function () { if (el('query').value.trim().length >= 2) runSearch(); }, 450);
    });

    // No search: the Requests row, then the discover rows below the field, where the web client suggests titles
    // from its library (Trending Shows, Trending Movies, Upcoming Shows and Upcoming Movies, from TMDb, in the order
    // the server gives them).
    function clearSearch() {
        searchSeq++;
        abortSearch();
        searching = null;
        searchedQuery = '';
        lastResults = [];
        lastPeople = [];
        resultsFor = null;
        showNoResults(null);
        setHtml(el('results'), '');
        syncRootAddress();
        showHome();
    }

    // What the empty search shows: the request page's rows, or the issue page's suggestions. fresh redraws rows
    // already showing.
    function showHome(fresh) {
        if (ISSUES) showSuggestions(); else showDiscover(fresh);
    }

    // The discover rows, fetched once and kept, so clearing a search brings them straight back. Each row is a
    // home row of the web client's (its heading a link to the row's list page), its cards the search's.
    var discovering = null, DISCOVER_TITLES = { RecentlyAdded: 'TabLatest', RecommendedForYou: 'RequestsRecommendedForYou', TrendingShows: 'RequestsTrendingShows', TrendingMovies: 'RequestsTrendingMovies', UpcomingMovies: 'RequestsUpcomingMovies', UpcomingShows: 'RequestsUpcomingShows', PopularShows: 'RequestsPopularShows', PopularMovies: 'RequestsPopularMovies' };
    function loadDiscover() {
        if (!discovering) {
            discovering = me.Movies || me.Series ? call('Discover').then(function (rows) {
                // Each title is a Jellyfin item, with the title as the page uses it under Result.
                return (rows || []).map(function (row) { return { Key: row.Key, Title: row.Title, Items: (row.Items || []).map(function (i) { return i.Result; }), Pending: !!row.Pending }; });
            }) : Promise.resolve([]);
            // A failed fetch is tried again the next time the search is empty.
            discovering.catch(function () { discovering = null; });
        }
        return discovering;
    }
    // Reads the rows the server was still waiting on TMDb for (Recommended for You) and puts their titles in, once
    // however often it's asked. One that can't be read goes, as an empty one does.
    function fillPending(rows) {
        if (!rows.filling) {
            rows.filling = Promise.all(rows.filter(function (row) { return row.Pending; }).map(function (row) {
                return call('Discover/' + encodeURIComponent(row.Key) + '?startIndex=0&limit=20').then(function (p) {
                    row.Items = ((p && p.Items) || []).map(function (i) { return i.Result; });
                }, function () { row.Items = []; }).then(function () { row.Pending = false; });
            }));
        }
        return rows.filling;
    }
    function discoverItems() {
        return discoverRows ? discoverRows.reduce(function (all, row) { return all.concat(row.Items || []); }, []) : [];
    }
    var discoverRows = null, homeSeq = 0;
    // The viewer's own requests in one row, and for an administrator everyone else's in another (with approve and
    // reject on the cards), each waiting for approval first, then by where they stand and by title. Each heading
    // opens its list page.
    function requestRow() {
        function row(path) { return call(path).then(function (p) { return requestsOf(p).Items; }).catch(function () { return []; }); }
        return Promise.all([row('Mine?limit=20&sort=status'), me.IsAdministrator ? row('All?limit=20&sort=status&others=true') : Promise.resolve([])])
            .then(function (both) { return { mine: both[0], others: both[1] }; });
    }
    // The home rows as last shown, kept in this browser for a week for the viewer signed in: shown at once when the
    // page opens again, in any tab, while they're read afresh.
    var HOME_KEY = 'requestsHome', HOME_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
    function readHome() {
        try {
            var kept = JSON.parse(localStorage.getItem(HOME_KEY) || 'null');
            if (kept && kept.user === me.UserId && kept.state && Date.now() - kept.at < HOME_KEPT_MS) return kept.state;
            // Someone else's, or old: it holds what they could see, so it goes.
            localStorage.removeItem(HOME_KEY);
        } catch (e) { /* nothing kept */ }
        return null;
    }
    // Signed out, the rows kept go too.
    function forgetHome() {
        try { localStorage.removeItem(HOME_KEY); } catch (e) { /* nothing kept */ }
    }
    function saveHome(state) {
        try { localStorage.setItem(HOME_KEY, JSON.stringify({ user: me.UserId, at: Date.now(), state: state })); } catch (e) { forgetHome(); }
    }
    // The rows as last drawn, which a later showDiscover starts from: coming back to rows still on the page (Back
    // from a title, the page restored from the browser's cache) then redraws only the rows whose cards changed,
    // rather than swapping every row for placeholders and back.
    var homeState = null;
    // The Requests row and the discover rows, each drawn as soon as it's in rather than waiting for both, and those
    // last shown drawn first while they come in. fresh redraws rows already showing, so the requests in them are
    // up to date.
    function showDiscover(fresh) {
        var seq = searchSeq, home = ++homeSeq, showing = el('results').children.length > 0;
        var mayDraw = fresh || !showing, last = homeState || readHome();
        var state = last && last.mine ? { mine: last.mine, others: last.others, rows: last.rows } : { mine: null, others: null, rows: null };
        function draw() {
            // Only while the search is still empty.
            if (!mayDraw || seq !== searchSeq || home !== homeSeq || searchedQuery) return;
            var mine = state.mine || [], others = state.others || [], rows = state.rows || [];
            // Each row in a holder of its own, redrawn only when what it shows has changed, so a row arriving
            // leaves the others (and how far they're scrolled) alone.
            var drawn = (mine.length ? [{ key: 'RequestsMyRequests', items: mine, html: function () { return section(WC.title(str('RequestsMyRequests')), cardsHtml(mine, requestCard), true, requestsList('mine')); } }] : [])
                .concat(others.length ? [{ key: 'Requests', items: others, html: function () { return section(WC.title(str('TabRequests')), cardsHtml(others, requestCard), true, requestsList('others')); } }] : [])
                .concat(rows.filter(function (row) { return (row.Items || []).length || row.Pending; }).map(function (row) {
                    // Its place held until its titles are in.
                    if (!(row.Items || []).length) return { key: row.Key, items: [], html: function () { return S.webPlaceholderRow(8); } };
                    return { key: row.Key, items: row.Items, html: function () { return section(WC.title(DISCOVER_TITLES[row.Key] ? str(DISCOVER_TITLES[row.Key]) : row.Title), cardsHtml(row.Items, titleCard), true, discoverList(row.Key, row.Title, (row.Items[0] || {}).Type)); } };
                }));
            // Until the rows are in, placeholder rows hold their place under what has arrived.
            if (state.rows === null) drawn.push({ key: 'Loading', items: [], html: homeSkeleton });
            var results = el('results'), refocus = focusOnLoad;
            var holders = Array.prototype.slice.call(results.children);
            var same = holders.length === drawn.length && holders.every(function (n, i) { return n.getAttribute('data-home-row') === drawn[i].key; });
            if (!drawn.length) {
                setHtml(results, '');
            } else if (same) {
                drawn.forEach(function (row, i) {
                    var mark = rowMark(row.items);
                    if (holders[i].getAttribute('data-mark') === mark) return;
                    setHtml(holders[i], row.html());
                    holders[i].setAttribute('data-mark', mark);
                });
            } else {
                setHtml(results, drawn.map(function (row) {
                    return '<div class="rq-homeRow" data-home-row="' + esc(row.key) + '" data-mark="' + rowMark(row.items) + '">' + row.html() + '</div>';
                }).join(''));
            }
            homeState = state;
            if (refocus) restoreFocus(refocus);
        }
        draw();
        // The Requests row asked for as the page started, the first time. Afresh after that.
        var asking = earlyRequestRow || requestRow();
        earlyRequestRow = null;
        var requests = asking.then(function (got) { state.mine = got.mine; state.others = got.others; draw(); });
        var rows = loadDiscover().catch(function () { return []; }).then(function (got) {
            // A row still being read shows the titles it had last time until then.
            var before = state.rows || [];
            got.forEach(function (row) {
                var had = row.Pending && !row.Items.length && before.filter(function (x) { return x.Key === row.Key; })[0];
                if (had) row.Items = had.Items || [];
            });
            discoverRows = got; state.rows = got; draw();
        });
        function keep() { if (home === homeSeq) saveHome(state); }
        // Kept as soon as they're in, and again with the rows that came later.
        Promise.all([requests, rows]).then(function () {
            keep();
            if (state.rows.some(function (row) { return row.Pending; })) fillPending(state.rows).then(function () { draw(); keep(); });
        });
    }
    // A short mark of what a row shows, everything its cards are drawn from (a title's or a request's every field,
    // progress included), to tell whether it needs redrawing.
    function rowMark(items) {
        var text = JSON.stringify(items || []);
        var hash = 0;
        for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
        return String(hash) + ':' + text.length;
    }
    // Back on the page from the browser's cache (from a title in the web client, say): what it shows is read again
    // quietly, as things may have moved on.
    window.addEventListener('pageshow', function (e) {
        if (!e.persisted || !ready) return;
        var page = topPage();
        if (!page && !searchedQuery) { discovering = null; showHome(true); }
        else if (page && page.type === 'list' && page.filterKind === 'requests') { page.items = null; renderList(page); }
    });
    // A discover row as a list page (#/search?list=TrendingMovies), read on from the server a page at a time
    // (Requests/Discover/{key}). Recently Added and Recommended for You hold movies and shows both, so have no type.
    var DISCOVER_TYPES = { TrendingShows: 'Series', TrendingMovies: 'Movie', UpcomingMovies: 'Movie', UpcomingShows: 'Series', PopularShows: 'Series', PopularMovies: 'Movie' };
    // Lists TMDb discovers (Popular, the server's own rows), which it sorts and narrows itself: they have the fuller
    // filters. Trending and Upcoming keep the titles' own.
    var SORTABLE_ROWS = { PopularShows: true, PopularMovies: true };
    // A row of the server's own (Custom-…) carries its heading and type in its address, as they're the server's.
    function discoverList(key, name, type) {
        var custom = /^Custom-[A-Za-z0-9]+$/.test(key || '') && (type === 'Movie' || type === 'Series');
        if (!DISCOVER_TITLES[key] && !custom) return null;
        var kind = custom || SORTABLE_ROWS[key] ? 'discover' : 'titles';
        return {
            title: WC.title(custom ? (name || '') : str(DISCOVER_TITLES[key])), shortTitle: custom || !/(Shows|Movies)$/.test(key) ? null : WC.title(str(key.replace(/(Shows|Movies)$/, ''))), listHash: '#/search?' + toQuery(custom ? { list: key, name: name || '', type: type } : { list: key }),
            reload: function () { discovering = null; discoverRows = null; },
            card: titleCard, filterKind: kind, filterType: custom ? type : DISCOVER_TYPES[key],
            fetch: function (skip, take) { return pagedList('Discover/' + encodeURIComponent(key) + '?', skip, take, kind); }
        };
    }

    // Titles with a genre, from a studio, or on a network, from TMDb (#/search?browse=Genre&id=18&type=Movie&name=Drama),
    // a page at a time. Null for an address that doesn't name one.
    function browseList(p) {
        if (['Genre', 'Company', 'Network'].indexOf(p.browse) < 0 || !/^\d+$/.test(p.id || '') || (p.type !== 'Movie' && p.type !== 'Series')) return null;
        return {
            title: p.name || '', listHash: '#/search?' + toQuery({ browse: p.browse, id: p.id, type: p.type, name: p.name || '' }), reload: function () {},
            card: titleCard, filterKind: 'discover', filterType: p.type,
            fetch: function (skip, take) { return pagedList('Browse?' + toQuery({ type: p.type, kind: p.browse, id: p.id }) + '&', skip, take, 'discover'); }
        };
    }

    // A TMDb collection's movies (#/search?collection=726871&name=Dune+Collection), read whole, with Request All for
    // the ones that can still be requested. Null for an address that doesn't name one.
    function collectionList(p) {
        if (!/^\d+$/.test(p.collection || '')) return null;
        // The page as it's opened is a copy of this one (see pageFromHash), so what's found is kept on whichever
        // page reads it: fetch is called on it.
        return {
            title: p.name || '', listHash: '#/search?' + toQuery({ collection: p.collection, name: p.name || '' }), reload: function () {},
            card: titleCard, filterKind: null,
            fetch: function (skip) {
                var page = this;
                if (skip > 0) return Promise.resolve({ items: [], total: page.items.length });
                return call('Collections/' + p.collection).then(function (c) {
                    page.title = c.Name || page.title;
                    if (topPage() === page) syncListTitle(page);
                    page.collection = c;
                    page.action = c.Requestable > 0 && me.Movies ? { label: str('RequestsButtonRequestAll'), run: function () { requestCollection(page); } } : null;
                    if (topPage() === page) syncListAction(page);
                    var items = (c.Items || []).map(function (i) { return i.Result; });
                    return { items: items, total: items.length };
                });
            }
        };
        // The request form for every movie that can be requested, with one profile and note for all of them, as
        // for one. For an administrator, for whoever they pick.
        function requestCollection(page) {
            var c = page.collection;
            openRequestDialog({ Type: 'Movie', Title: c.Name, PosterUrl: c.PosterUrl, Overview: c.Overview, Genres: [] }, null, {
                count: c.Requestable,
                request: function (note, profileId, target) {
                    var other = target && target.UserId !== me.UserId ? '?userId=' + encodeURIComponent(target.UserId) : '';
                    return call('Collections/' + p.collection + '/Request' + other, 'POST', { Note: note || '', ProfileId: profileId || null }).then(function (r) {
                        if (!r.Done) throw new Error(r.Error || str('RequestsToastNothingToRequest'));
                        toast(r.Error ? str('RequestsToastRequestedCollectionSome', page.title, r.Error) : str('RequestsToastTitleRequested', page.title));
                        page.items = null;
                        if (topPage() === page) renderList(page);
                    });
                }
            });
        }
    }
    // A title's ids as an address carries them (tmdb, tvdb, imdb).
    function idsOf(p) {
        var ids = {};
        [['Tmdb', 'tmdb'], ['Tvdb', 'tvdb'], ['Imdb', 'imdb']].forEach(function (k) { if (p[k[1]]) ids[k[0]] = p[k[1]]; });
        return ids;
    }
    // A show's seasons, a grid of them under its details as the web client's: each a card opening its episodes. A season
    // with no episodes yet is left out, as the web client leaves out seasons it has nothing in, so the cards match the
    // count beside the year.
    function loadSeasons(r, seq) {
        cachedTitleCall('Titles/Seasons', 'Series', r, { Title: r.Title, Year: r.Year, ProviderIds: r.ProviderIds }).then(function (details) {
            var seasons = ((details && details.Seasons) || []).filter(function (s) { return s.InLibrary || s.EpisodeCount > 0; });
            if (seq !== renderSeq || !seasons.length) return;
            setChildren(S.webChildrenGrid(cardsHtml(seasons, function (s, shape) { return seasonCard(r, s, shape); })), WC.tr('HeaderSeasons', 'Seasons'));
        }).catch(function () { /* the seasons are a nicety */ });
    }
    // An artist's albums, a grid of them under its details as the web client's artist page has: each album's card
    // requests it and opens its own page. Nothing shows when Lidarr lists none or can't be asked.
    function loadAlbums(r, seq) {
        setChildren(S.webChildrenGrid(S.webPlaceholderCards(8, 'overflowSquare')), WC.tr('Albums', 'Albums'));
        cachedTitleCall('Titles/Albums', 'Album', r, { Type: 'Music', Title: r.Title, Year: r.Year, ProviderIds: r.ProviderIds }).then(function (data) {
            if (seq !== renderSeq) return;
            var albums = ((data && data.Items) || []).map(function (i) { return i.Result; }).filter(Boolean);
            setChildren(albums.length ? S.webChildrenGrid(cardsHtml(albums, titleCard)) : '', albums.length ? WC.tr('Albums', 'Albums') : '');
        }).catch(function () { if (seq === renderSeq) setChildren(''); });
    }
    function seasonCard(r, s, shape) {
        var key = 's' + (++cardSeq), list = seasonList(r, s);
        cards[key] = { type: 'list', list: list };
        var aired = s.AirDate ? new Date(s.AirDate).getFullYear() : null;
        var count = s.EpisodeCount === 1 ? str('ValueOneEpisode') : s.EpisodeCount ? str('ValueEpisodeCount', s.EpisodeCount) : '';
        return S.webCard({
            key: key, shape: shape, href: linkTo(list.listHash), type: 'Season', image: s.PosterUrl || r.PosterUrl, title: s.Name || str('NameSeasonNumber', s.Number),
            secondary: [aired, count].filter(Boolean).join(' \u00b7 '),
            indicator: s.InLibrary ? indicatorOf({ cls: 'library', icon: 'check', tag: str('RequestsRequestStatusInLibrary') }) : null
        });
    }
    // A season's episodes (#/search?season=2&name=…&tmdb=…), from TMDb, with their air dates and which the library has.
    function seasonList(r, s) {
        var ids = r.ProviderIds || {}, name = s.Name || str('NameSeasonNumber', s.Number);
        return {
            title: r.Title ? r.Title + ' \u00b7 ' + name : name,
            listHash: '#/search?' + toQuery({ season: s.Number, seasonName: s.Name || '', name: r.Title, year: r.Year || '', tmdb: ids.Tmdb || '', tvdb: ids.Tvdb || '', imdb: ids.Imdb || '' }),
            reload: function () {}, card: episodeCard, filterKind: null,
            fetch: function (skip) {
                var page = this;
                if (skip > 0) return Promise.resolve({ items: [], total: page.items.length });
                return call('Titles/Episodes', 'POST', { Title: r.Title, Year: r.Year, ProviderIds: ids, Season: s.Number }).then(function (d) {
                    if (d && d.Name && !s.Name) { page.title = (r.Title ? r.Title + ' \u00b7 ' : '') + d.Name; if (topPage() === page) syncListTitle(page); }
                    var items = (d && d.Episodes) || [];
                    return { items: items, total: items.length };
                });
            }
        };
    }
    // An episode, as the web client's episode cards: its still, its number and name, and when it aired or will.
    function episodeCard(e) {
        var key = 'e' + (++cardSeq);
        cards[key] = { type: 'episode' };
        var when = e.AirDate ? new Date(e.AirDate) : null;
        var date = when ? longDate(e.AirDate) : '';
        return S.webCard({
            key: key, shape: 'backdrop', type: 'Episode', image: e.StillUrl, title: e.Number + '. ' + (e.Name || str('RequestsEpisodeNumber', e.Number)),
            secondary: !when ? str('RequestsEpisodeAirDateUnknown') : when > new Date() ? str('RequestsEpisodeAirs', date) : date,
            indicator: e.InLibrary ? indicatorOf({ cls: 'library', icon: 'check', tag: str('RequestsRequestStatusInLibrary') }) : null
        });
    }

    // The list page's own action (a collection's Request All), beside its count.
    function syncListAction(page) {
        var action = page && page.action, btn = el('listActionButton');
        el('listActions').classList.toggle('hide', !action);
        if (action) { el('listActionLabel').textContent = action.label; btn.title = action.label; btn.setAttribute('aria-label', action.label); }
    }

    // A page of a list the server reads from TMDb, filtered, where skip is where the last page said to carry on (it
    // skips titles the blocklist holds back and those the filters leave out, so a count can't say).
    function pagedList(path, skip, take, kind) {
        return call(path + 'startIndex=' + skip + '&limit=' + take + (kind === 'discover' ? discoverQuery() : titleQuery(false))).then(function (p) {
            var items = ((p && p.Items) || []).map(function (i) { return i.Result; });
            return { items: items, total: (p && p.TotalRecordCount) || 0, next: p && p.NextStartIndex != null ? p.NextStartIndex : null, paged: true };
        });
    }

    // ---------- filters ----------
    // As the web client's library filters, kept per viewer in this browser: the titles' (search, discovery, browsing,
    // More Like This) and the Requests page's apart, as their choices differ. The server does the filtering, so
    // paging carries on as it does unfiltered.

    // Where a title stands with requests (Requests/Discover's states), each as its badge says it.
    var TITLE_STATES = [
        { key: 'NotRequested', label: 'RequestsFilterNotRequested' }, { key: 'Requested', label: 'RequestsRequestStatusRequested' },
        { key: 'Approved', label: 'StateApproved' }, { key: 'Monitored', label: 'RequestsFilterMonitored' },
        { key: 'Downloaded', label: 'RequestsRequestStatusDownloaded' }
    ];
    // Where a request stands, each the request statuses it covers.
    var REQUEST_GROUPS = [
        { key: 'Pending', label: 'StatePending', statuses: ['Pending'] },
        { key: 'Approved', label: 'StateApproved', statuses: ['Approved', 'Failed'] },
        { key: 'PartiallyAvailable', label: 'RequestsRequestStatusPartlyInLibrary', statuses: ['PartiallyAvailable'] },
        { key: 'Available', label: 'RequestsRequestStatusInLibrary', statuses: ['Available'] },
        { key: 'Declined', label: 'RequestsRequestStatusRejected', statuses: ['Declined'] }
    ];
    function emptyTitleFilter() { return { inLibrary: null, states: [], types: [], genres: [] }; }
    function emptyRequestFilter() { return { statuses: [], types: [], genres: [] }; }
    // A list TMDb discovers: the titles' filters, an order, and what TMDb narrows by.
    function emptyDiscoverFilter() { return { inLibrary: null, states: [], types: [], genres: [], sort: '', decades: [], rating: null, runtimes: [], languages: [], providers: [] }; }
    var FILTER_KINDS = {
        titles: { name: 'requestsTitleFilter', empty: emptyTitleFilter },
        discover: { name: 'requestsDiscoverFilter', empty: emptyDiscoverFilter },
        requests: { name: 'requestsRequestFilter', empty: emptyRequestFilter }
    };
    function filterOf(kind) { return readFilter(FILTER_KINDS[kind].name, FILTER_KINDS[kind].empty); }
    function readFilter(name, empty) {
        var f = empty();
        try { Object.assign(f, JSON.parse(userSetting(me && me.UserId, name) || '{}')); } catch (e) { /* the empty filter */ }
        // A list kept as anything else (by another script, or by hand) is read as empty rather than breaking every list.
        var lists = empty();
        Object.keys(lists).forEach(function (k) { if (Array.isArray(lists[k]) && !Array.isArray(f[k])) f[k] = []; });
        return f;
    }
    function titleFilter() { return filterOf('titles'); }
    function requestFilter() { return filterOf('requests'); }
    function saveFilter(kind, f) {
        try { localStorage.setItem(me.UserId + '-' + FILTER_KINDS[kind].name, JSON.stringify(f)); } catch (e) { /* kept for this visit only */ }
    }
    // Whether a filter narrows anything: an order alone doesn't, as the web client's sort doesn't.
    function isFiltered(f) {
        return (f.inLibrary !== undefined && f.inLibrary !== null) || (f.rating !== undefined && f.rating !== null)
            || ['states', 'types', 'genres', 'statuses', 'decades', 'runtimes', 'languages', 'providers'].some(function (k) { return f[k] && f[k].length; });
    }
    // The titles' filters as query parameters, each after an &. Types only where a list holds both.
    function titleQuery(withTypes) {
        var f = titleFilter(), q = {};
        if (f.inLibrary !== null) q.inLibrary = String(f.inLibrary);
        if (f.states.length) q.states = f.states.join(',');
        if (withTypes && f.types.length === 1) q.types = f.types[0];
        if (f.genres.length) q.genres = f.genres.join('|');
        var text = toQuery(q);
        return text ? '&' + text : '';
    }
    // A list TMDb discovers: its filters and order as query parameters, each after an &.
    function discoverQuery() {
        var f = filterOf('discover'), q = {};
        if (f.inLibrary !== null) q.inLibrary = String(f.inLibrary);
        if (f.states.length) q.states = f.states.join(',');
        if (f.genres.length) q.genres = f.genres.join('|');
        if (f.sort) q.sort = f.sort;
        if (f.decades.length) q.decades = f.decades.join(',');
        if (f.rating) q.minRating = String(f.rating);
        if (f.runtimes.length) q.runtimes = f.runtimes.join(',');
        if (f.languages.length) q.languages = f.languages.join(',');
        if (f.providers.length) q.providers = f.providers.join(',');
        var text = toQuery(q);
        return text ? '&' + text : '';
    }
    // The request statuses the Requests page's filters keep, or null for all of them.
    function keptStatuses() {
        var f = requestFilter();
        return f.statuses.length ? REQUEST_GROUPS.filter(function (g) { return f.statuses.indexOf(g.key) >= 0; }).reduce(function (all, g) { return all.concat(g.statuses); }, []) : null;
    }
    // Whether the Requests page keeps a request of this status.
    function keepsStatus(status) { var kept = keptStatuses(); return !kept || kept.indexOf(status) >= 0; }
    // The Requests page's filters as query parameters, each after an &.
    function requestQuery() {
        var f = requestFilter(), q = {}, statuses = keptStatuses();
        if (statuses) q.status = statuses.join(',');
        if (f.types.length === 1) q.type = f.types[0];
        if (f.genres.length) q.genres = f.genres.join('|');
        var text = toQuery(q);
        return text ? '&' + text : '';
    }
    // The Filter buttons, with their badge while their filters narrow anything.
    function syncFilterButtons() {
        var page = topPage(), listKind = page && page.type === 'list' ? page.filterKind : null;
        var button = el('listFilterButton'), on = !!listKind && isFiltered(filterOf(listKind));
        button.querySelector('.MuiBadge-dot').classList.toggle('MuiBadge-invisible', !on);
        button.title = WC.tr('Filter', 'Filter');
        button.setAttribute('aria-label', button.title);
        var reset = el('listResetButton');
        reset.classList.toggle('hide', !listKind || !isFiltered(filterOf(listKind)));
        reset.querySelector('.rq-resetLabel').textContent = WC.tr('ResetFilters', 'Reset Filters');
    }
    // Every filter of a kind let go at once.
    function resetFilters(kind) {
        saveFilter(kind, FILTER_KINDS[kind].empty());
        filtersChanged(kind);
    }
    // After a change, the list page showing is read again with the filters, from its start.
    function filtersChanged(kind) {
        syncFilterButtons();
        var page = topPage();
        // Every list page of this kind in the stack reads again with the new filters when next shown.
        pageStack.forEach(function (p) { if (p.type === 'list' && p.filterKind === kind) { if (p.reload) p.reload(); p.items = null; p.scrollY = 0; } });
        if (page && page.type === 'list' && page.filterKind === kind) renderList(page);
    }

    // The library toolbar's filter popover (FilterButton.tsx), under the button that opened it: sections of
    // checkboxes that apply as they're ticked. context.types offers Movies and Shows, and context.genreType limits the
    // genres offered.
    var FILTER_POPOVER = ['filter-popover', 'filterBackdrop'], filterSeq = 0, filterOpener = null;
    function openFilterPopover(kind, context, button) {
        var titles = kind !== 'requests', discover = kind === 'discover', f = filterOf(kind), pop = el('filter-popover');
        var check = S.webFilterCheckbox;
        // A list TMDb discovers can be read in another order: as a section of its own, first, one choice at a time.
        var sorting = discover ? S.webFilterAccordion('filtersSort', str('HeaderSortBy'), DISCOVER_SORTS.map(function (x) { return check({ 'data-sort': x.key }, str(x.label), (f.sort || '') === x.key); }).join('')) : '';
        var html = sorting + (titles
            ? S.webFilterAccordion('filtersAvailability', WC.tr('Filters', 'Filters'), check({ 'data-library': 'true' }, str('LabelAvailable'), f.inLibrary === true)
                + check({ 'data-library': 'false' }, str('RequestsFilterUnavailable'), f.inLibrary === false))
                + S.webFilterAccordion('filtersStatus', WC.tr('HeaderStatus', 'Status'), TITLE_STATES.map(function (x) { return check({ 'data-state': x.key }, str(x.label), f.states.indexOf(x.key) >= 0); }).join(''))
            : S.webFilterAccordion('filtersStatus', WC.tr('HeaderStatus', 'Status'), REQUEST_GROUPS.map(function (x) { return check({ 'data-status': x.key }, str(x.label), f.statuses.indexOf(x.key) >= 0); }).join('')));
        // Only the types a server is set up for, and only when there's more than one to pick between.
        var offered = TYPES.filter(function (k) { return mayType(k); });
        if (context.types && offered.length > 1) {
            html += S.webFilterAccordion('filtersType', WC.tr('LabelType', 'Type'), offered.map(function (k) {
                return check({ 'data-type': k }, TYPE_NAMES[k](), f.types.indexOf(k) >= 0);
            }).join(''));
        }
        // What TMDb narrows a list it discovers by, after the genres. Streaming services as they're read.
        var narrowing = !discover ? '' : S.webFilterAccordion('filtersDecade', str('RequestsFilterDecade'), DECADES.map(function (y) { return check({ 'data-decade': y }, y === 1900 ? str('RequestsDecadeBefore1970') : str('RequestsDecadeLabel', y), f.decades.indexOf(y) >= 0); }).join(''))
            + S.webFilterAccordion('filtersRating', str('RequestsFilterRating'), [8, 7, 6, 5].map(function (n) { return check({ 'data-rating': n }, str('RequestsRatingAtLeast', n), f.rating === n); }).join(''))
            + S.webFilterAccordion('filtersRuntime', str('Runtime'), [['Short', str('RequestsRuntimeShort')], ['Medium', str('RequestsRuntimeMedium')], ['Long', str('RequestsRuntimeLong')]].map(function (k) { return check({ 'data-runtime': k[0] }, k[1], f.runtimes.indexOf(k[0]) >= 0); }).join(''))
            + S.webFilterAccordion('filtersLanguage', WC.tr('LabelOriginalLanguage', 'Original language'), LANGUAGES.map(function (c) { return [c, languageName(c)]; })
                .sort(function (a, b) { return a[1].localeCompare(b[1]); })
                .map(function (l) { return check({ 'data-language': l[0] }, l[1], f.languages.indexOf(l[0]) >= 0); }).join(''))
            + '<div id="filterProviders"></div>';
        pop.innerHTML = html + '<div id="filterGenres"></div>' + narrowing + S.webResetFiltersButton('filterReset', WC.tr('ResetFilters', 'Reset Filters'), !isFiltered(f));
        if (discover) {
            var providerSeq = filterSeq + 1;
            providersFor(context.genreType || 'Movie').then(function (list) {
                if (providerSeq !== filterSeq || !list || !list.length) return;
                el('filterProviders').innerHTML = S.webFilterAccordion('filtersStreaming', str('RequestsFilterStreaming'), list.map(function (p) {
                    return check({ 'data-provider': p.Id }, p.Name, f.providers.indexOf(p.Id) >= 0);
                }).join(''));
            }).catch(function () { /* no services to offer */ });
        }
        pop.setAttribute('aria-label', WC.tr('Filters', 'Filters'));

        // The page stays put under it, as under a dialog, so it stays under its button: set first, as the scrollbar
        // going can move the button.
        document.body.classList.add('noScroll');
        // MUI's Popover: centred under the button, kept 16px inside the window, grown from the button.
        var r = button.getBoundingClientRect(), width = document.documentElement.clientWidth;
        var left = Math.min(Math.max(16, r.left + r.width / 2 - 125), width - 250 - 16);
        pop.style.left = left + 'px';
        pop.style.top = r.bottom + 'px';
        pop.style.transformOrigin = (r.left + r.width / 2 - left) + 'px 0';
        show('filterBackdrop');
        show(pop);
        setInert(true, FILTER_POPOVER);
        filterOpener = button;
        button.setAttribute('aria-expanded', 'true');
        pop.focus();
        var mine = ++filterSeq;

        // Only the genres TMDb has, of the type the list holds. A genre chosen before that TMDb no longer lists at
        // all is let go. One chosen for the other type (the filter is shared) is listed too, so it can be unticked.
        genresFor(context.genreType).then(function (names) {
            if (mine !== filterSeq) return;
            names = (names || []).slice();
            if (!names.length) return;
            if (!context.genreType && f.genres.some(function (g) { return names.indexOf(g) < 0; })) {
                f.genres = f.genres.filter(function (g) { return names.indexOf(g) >= 0; });
                saveFilter(kind, f);
                filtersChanged(kind);
            }
            if (context.genreType) f.genres.forEach(function (g) { if (names.indexOf(g) < 0) names.push(g); });
            el('filterGenres').innerHTML = S.webFilterAccordion('filtersGenres', WC.tr('Genres', 'Genres'), names.map(function (g) {
                return check({ 'data-genre': g }, g, f.genres.indexOf(g) >= 0);
            }).join(''));
        }).catch(function () { /* no genres to offer */ });

        pop.onclick = function (e) {
            if (e.target.closest('#filterReset')) {
                f = FILTER_KINDS[kind].empty();
                Array.prototype.forEach.call(pop.querySelectorAll('input[type="checkbox"]'), function (c) { c.checked = c.getAttribute('data-sort') === ''; });
                // Focus stays in the filters as the button it was on turns off.
                pop.focus();
                el('filterReset').disabled = true;
                resetFilters(kind);
                return;
            }
            var head = e.target.closest('.MuiAccordionSummary-root');
            if (!head) return;
            var open = head.getAttribute('aria-expanded') !== 'true';
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
            el(head.getAttribute('aria-controls')).hidden = !open;
        };
        pop.onchange = function (e) {
            // Available and Unavailable can't both be ticked.
            var library = e.target.closest('[data-library]');
            if (library && library.checked) {
                Array.prototype.forEach.call(pop.querySelectorAll('[data-library]'), function (c) { if (c !== library) c.checked = false; });
            }
            // One order, and one least rating, at a time. An order unticked goes back to most popular.
            var one = e.target.closest('[data-sort], [data-rating]'), attr = one && (one.hasAttribute('data-sort') ? 'data-sort' : 'data-rating');
            if (one && one.checked) {
                Array.prototype.forEach.call(pop.querySelectorAll('[' + attr + ']'), function (c) { if (c !== one) c.checked = false; });
            } else if (one && attr === 'data-sort') {
                Array.prototype.forEach.call(pop.querySelectorAll('[data-sort]'), function (c) { c.checked = c.getAttribute('data-sort') === ''; });
            }
            var ticked = function (attr) {
                return Array.prototype.filter.call(pop.querySelectorAll('[' + attr + ']'), function (c) { return c.checked; }).map(function (c) { return c.getAttribute(attr); });
            };
            var types = context.types ? ticked('data-type') : f.types;
            // Genres not drawn yet (still loading) stay as they were.
            var genres = el('filterGenres').children.length ? ticked('data-genre') : f.genres;
            var before = f;
            f = titles
                ? { inLibrary: ticked('data-library').length ? ticked('data-library')[0] === 'true' : null, states: ticked('data-state'), types: types, genres: genres }
                : { statuses: ticked('data-status'), types: types, genres: genres };
            if (discover) {
                Object.assign(f, {
                    sort: ticked('data-sort')[0] || '',
                    decades: ticked('data-decade').map(Number),
                    rating: ticked('data-rating').length ? Number(ticked('data-rating')[0]) : null,
                    runtimes: ticked('data-runtime'),
                    languages: ticked('data-language'),
                    // Services not drawn yet (still loading) stay as they were.
                    providers: el('filterProviders').children.length ? ticked('data-provider').map(Number) : before.providers
                });
            }
            saveFilter(kind, f);
            el('filterReset').disabled = !isFiltered(f);
            filtersChanged(kind);
        };
    }
    // A list TMDb discovers: the orders it can be read in, the decades and languages it can be narrowed to.
    var DISCOVER_SORTS = [
        { key: '', label: 'RequestsSortPopular' }, { key: 'TopRated', label: 'RequestsSortTopRated' }, { key: 'Newest', label: 'RequestsSortNewest' },
        { key: 'Oldest', label: 'RequestsSortOldest' }, { key: 'Title', label: 'LabelTitle' }
    ];
    var DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1900];
    var LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'zh', 'hi', 'ru', 'sv', 'da', 'no', 'nl', 'pl', 'tr', 'th'];
    // The streaming services to offer for a type, asked for once a visit.
    var providerLists = {};
    function providersFor(type) {
        if (!providerLists[type]) {
            providerLists[type] = call('Providers?type=' + type);
            providerLists[type].catch(function () { delete providerLists[type]; });
        }
        return providerLists[type];
    }
    // The genres to offer, of a type or both, asked for once a visit: they're TMDb's and hardly change.
    var genreLists = {};
    function genresFor(type) {
        var key = type || '';
        if (!genreLists[key]) {
            genreLists[key] = call('Genres' + (type ? '?type=' + type : ''));
            genreLists[key].catch(function () { delete genreLists[key]; });
        }
        return genreLists[key];
    }
    function closeFilterPopover() {
        if (el('filter-popover').classList.contains('hide')) return;
        hide('filter-popover');
        hide('filterBackdrop');
        setInert(false, FILTER_POPOVER);
        if (!dialogOpen) document.body.classList.remove('noScroll');
        filterSeq++;
        var opener = filterOpener;
        filterOpener = null;
        if (opener) { opener.setAttribute('aria-expanded', 'false'); if (opener.offsetParent) opener.focus(); }
    }
    el('filterBackdrop').addEventListener('click', closeFilterPopover);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !dialogOpen) closeFilterPopover(); });
    // Only when the width changes: a phone's toolbar showing or hiding changes the height alone.
    var popoverWidth = innerWidth;
    window.addEventListener('resize', function () { if (innerWidth !== popoverWidth) { popoverWidth = innerWidth; closeFilterPopover(); } });

    // A search row as a list page (Movies, Shows or People for query q), with its own address
    // (#/search?query=…&list=Movies), so a reload or a copied link opens it again. It shows the search's own results
    // when they are for q, so its cards are the rows' and follow them. Otherwise it searches again. Null for a key
    // there's no such row for.
    var resultsFor = null;
    function searchList(key, q) {
        var kind = { Movies: 'Movie', Shows: 'Series', Artists: 'Music', Albums: 'Album', People: 'Person' }[key];
        if (!kind || !q) return null;
        var all = null;
        return {
            title: WC.tr(key, key), listHash: '#/search?' + toQuery({ query: q, list: key }), reload: function () { all = null; },
            card: kind === 'Person' ? function (p, shape) { return personCard(p, shape); } : titleCard,
            filterKind: kind === 'Person' ? null : 'titles', filterType: kind === 'Person' ? null : kind,
            fetch: function (skip, take) {
                if (!all) {
                    // The search's own results, unless the page's filters narrow them.
                    var mine = resultsFor === q && !isFiltered(titleFilter());
                    all = kind === 'Person'
                        ? (mine ? Promise.resolve(lastPeople) : searchPeople(q))
                        : (mine ? Promise.resolve(lastResults) : searchTitles(q, kind, true)).then(function (items) {
                            return (items || []).filter(function (r) { return r.Type === kind; });
                        });
                    all.catch(function () { all = null; });
                }
                return all.then(function (items) {
                    items = items || [];
                    return { items: items.slice(skip, skip + take), total: items.length };
                });
            }
        };
    }

    // Titles matching a search, of one type when given, narrowed by the filters for a list page.
    // The rows and their pages show the first 200, the most a page of the API holds. Each title and person is a
    // Jellyfin item, with what the page uses under Result and Person.
    // signal, given, lets a newer search abort this one.
    function searchTitles(q, type, filtered, signal) {
        return call('Search?searchTerm=' + encodeURIComponent(q) + (type ? '&type=' + type : '') + '&limit=200' + (filtered ? titleQuery(!type) : ''), 'GET', undefined, signal).then(function (p) { return ((p && p.Items) || []).map(function (i) { return i.Result; }); });
    }
    function searchPeople(q, signal) { return call('Persons?searchTerm=' + encodeURIComponent(q) + '&limit=200', 'GET', undefined, signal).then(function (p) { return ((p && p.Items) || []).map(function (i) { return i.Person; }); }); }

    // Runs the search in the field. Its promise, kept as searching, gives the titles found (null when the
    // search failed), so a title known only by its address can be picked out of them. A search still on its way
    // when the next starts, or the field is emptied, is aborted (searchAbort), so typing doesn't leave a queue of
    // searches nobody will see.
    var searchSeq = 0, searching = null, searchAbort = null;
    function abortSearch() {
        if (searchAbort) searchAbort.abort();
        searchAbort = null;
    }
    function runSearch() {
        if (ISSUES) return runIssueSearch();
        var q = el('query').value.trim();
        if (!q) return Promise.resolve();
        var seq = ++searchSeq;
        abortSearch();
        var abort = typeof AbortController === 'function' ? new AbortController() : null, signal = abort ? abort.signal : undefined;
        searchAbort = abort;
        searchedQuery = q;
        syncRootAddress();
        // A placeholder row per type searched, each with the search page's heading and both lines of card text.
        var row = S.webPlaceholderRow(8);
        showNoResults(null);
        setHtml(el('results'), typeFilter ? row : row + row);
        // Titles and people side by side. A failed people search just leaves that row out.
        searching = Promise.all([
            searchTitles(q, typeFilter, false, signal),
            searchPeople(q, signal).catch(function (err) { if (aborted(err)) throw err; return []; })
        ]).then(function (both) {
            if (searchAbort === abort) searchAbort = null;
            if (seq !== searchSeq) return both[0] || [];
            lastResults = both[0] || [];
            lastPeople = both[1] || [];
            resultsFor = q;
            renderResults(q);
            return lastResults;
        }).catch(function (err) {
            // An aborted search was overtaken by a newer one, which draws instead.
            if (seq === searchSeq && !aborted(err)) setHtml(el('results'), emptyState(str('RequestsErrorSearchFailed'), err.message));
            return null;
        });
        return searching;
    }

    // The web client's own no-results message (SearchResults.tsx) for query q, in place of the results. Null takes
    // it away.
    function showNoResults(q) {
        el('noResults').textContent = q == null ? '' : S.webNoResultsText(q);
        el('noResults').classList.toggle('hide', q == null);
        el('results').classList.toggle('hide', q != null);
    }

    // Grouped like the web client's search: movies, shows, artists, albums, then people, each a scrolling row under a plain heading.
    // q is the query these results are for, which the field may have moved on from. A row draws only its first
    // ROW_RESULTS cards: its heading opens the whole list (searchList), so the rest needn't be built up front.
    var ROW_RESULTS = 24;
    function renderResults(q) {
        if (!lastResults.length && !lastPeople.length) {
            setHtml(el('results'), '');
            showNoResults(q);
            return;
        }
        var html = '';
        [['Movie', 'Movies', WC.tr('Movies', 'Movies')], ['Series', 'Shows', WC.tr('Shows', 'Shows')], ['Music', 'Artists', WC.tr('Artists', 'Artists')], ['Album', 'Albums', WC.tr('Albums', 'Albums')]].forEach(function (k) {
            var items = lastResults.filter(function (r) { return r.Type === k[0]; });
            if (items.length) html += section(k[2], cardsHtml(items.slice(0, ROW_RESULTS), titleCard), true, searchList(k[1], q));
        });
        if (lastPeople.length) html += section(WC.tr('People', 'People'), cardsHtml(lastPeople.slice(0, ROW_RESULTS), personCard), true, searchList('People', q));
        showNoResults(null);
        setHtml(el('results'), html);
    }

    // ---------- issues ----------
    // The issue page (/issues/) is this page with its search finding the library's playable items, as the web
    // client's search finds them, and its empty search suggesting what the viewer played last. Picking an item
    // opens its issue in a dialog: the viewer's own to change or delete, someone else's to join, or a new one.

    // The web client's search rows for what the issue page finds (SearchResults.tsx, 12.4), in its order: each
    // row's heading (label, a Jellyfin key, with its English), the item types in it, and its cards' shape.
    var ISSUE_ROWS = [
        { label: 'Movies', english: 'Movies', types: ['Movie'], shape: ROW },
        { label: 'Episodes', english: 'Episodes', types: ['Episode'], shape: 'overflowBackdrop' },
        { label: 'Songs', english: 'Songs', types: ['Audio'], shape: 'overflowSquare' },
        { label: 'HeaderVideos', english: 'Videos', types: ['Video', 'MusicVideo'], shape: 'overflowBackdrop' },
        { label: 'HeaderAudioBooks', english: 'Audiobooks', types: ['AudioBook'], shape: 'overflowSquare' }
    ];
    // What a reporter can say is wrong, in the order the form offers them.
    var ISSUE_TYPES = ['Video', 'Audio', 'Subtitles', 'Metadata', 'WontPlay', 'Other'];
    function issueTypeName(type) {
        return type === 'Metadata' ? str('IssuesTypeMetadata') : type === 'WontPlay' ? str('IssuesTypeWontPlay')
            : type === 'Video' ? WC.tr('Video', 'Video') : type === 'Audio' ? WC.tr('Audio', 'Audio') : type === 'Subtitles' ? WC.tr('Subtitles', 'Subtitles') : WC.tr('Other', 'Other');
    }
    function issueStateName(state) {
        return { Reported: str('StateReported'), Confirmed: str('StateConfirmed'), Resolved: str('StateResolved'), Declined: str('StateDeclined'), Rescinded: str('StateRescinded') }[state] || state;
    }
    // An item's picture from the server, as the web client asks for it (imageHelper), its tag keeping it cached.
    function itemImage(id, tag, height) { return prefix + '/Items/' + id + '/Images/Primary?fillHeight=' + height + '&quality=90' + (tag ? '&tag=' + encodeURIComponent(tag) : ''); }
    function issueHash(id) { return '#/item?' + toQuery({ id: id }); }
    // itemHelper.getDisplayName (12.4): an episode as S1:E2 - Name.
    function episodeLine(item) { return item.SeasonNumber != null && item.EpisodeNumber != null ? 'S' + item.SeasonNumber + ':E' + item.EpisodeNumber + ' - ' + item.Name : item.Name; }

    // A found item's card, as the web client's search draws it (cardBuilder with SearchResults.tsx's options): an
    // episode under its show's name with its number and name, a movie with its year, the rest with their artist.
    function issueCard(item, shape) {
        var key = 'i' + (++cardSeq), episode = item.Type === 'Episode';
        cards[key] = { type: 'issue', item: item };
        var image = item.ImageTag ? itemImage(item.Id, item.ImageTag, 360) : episode && item.SeriesImageTag ? itemImage(item.SeriesId, item.SeriesImageTag, 360) : null;
        var secondary = episode ? episodeLine(item) : item.Type === 'Movie' ? (item.Year ? String(item.Year) : '') : (item.ParentName || '');
        return S.webCard({ key: key, shape: shape, href: linkTo(issueHash(item.Id)), type: item.Type, image: image, title: episode ? (item.ParentName || item.Name) : item.Name, secondary: secondary });
    }

    // The empty search's suggestions: what the viewer played last, newest first, as the web client's Suggestions.
    var suggestSeq = 0;
    function showSuggestions() {
        var seq = ++suggestSeq;
        call('/Issues/Suggestions').then(function (got) {
            if (seq !== suggestSeq || searchedQuery) return;
            var items = (got && got.Items) || [];
            // The web client's suggestions follow its search fields directly, outside the results' top padding.
            el('results').classList.remove('padded-top');
            // As the web client's, a suggestion searches for the item by its own name, which finds an episode by its title.
            // An episode reads as its show and its own name, anything else as its name alone.
            setHtml(el('results'), items.length ? S.webSearchSuggestions(items.map(function (i) {
                var text = i.Type === 'Episode' && i.ParentName && i.Name ? i.ParentName + ' · ' + i.Name : i.Name || i.Title;
                return { href: linkTo('#/search?' + toQuery({ query: i.Name || i.Title })), text: text };
            })) : '');
        }).catch(function () { if (seq === suggestSeq && !searchedQuery) setHtml(el('results'), ''); });
    }

    // Runs the search in the field over the library's playable items, in the web client's rows. A search still on
    // its way when the next starts is aborted, as the request page's is.
    function runIssueSearch() {
        var q = el('query').value.trim();
        if (!q) return Promise.resolve();
        var seq = ++searchSeq;
        abortSearch();
        var abort = typeof AbortController === 'function' ? new AbortController() : null;
        searchAbort = abort;
        searchedQuery = q;
        syncRootAddress();
        showNoResults(null);
        el('results').classList.add('padded-top');
        setHtml(el('results'), S.webPlaceholderRow(8));
        searching = call('/Issues/Search?searchTerm=' + encodeURIComponent(q), 'GET', undefined, abort ? abort.signal : undefined).then(function (got) {
            if (searchAbort === abort) searchAbort = null;
            if (seq !== searchSeq) return [];
            var items = (got && got.Items) || [], html = '';
            ISSUE_ROWS.forEach(function (row) {
                var found = items.filter(function (i) { return row.types.indexOf(i.Type) >= 0; });
                if (found.length) html += section(WC.tr(row.label, row.english), found.map(function (i) { return issueCard(i, row.shape); }).join(''), true);
            });
            if (!html) { setHtml(el('results'), ''); showNoResults(q); return []; }
            showNoResults(null);
            setHtml(el('results'), html);
            return items;
        }).catch(function (err) {
            if (seq === searchSeq && !aborted(err)) setHtml(el('results'), emptyState(str('RequestsErrorSearchFailed'), err.message));
            return null;
        });
        return searching;
    }

    // Opens an item's issue, once the server says where it stands. Only the last one asked for opens.
    var issueSeq = 0;
    function openIssue(itemId) {
        var seq = ++issueSeq;
        return call('/Issues/Items/' + encodeURIComponent(itemId)).then(function (view) {
            if (seq === issueSeq && view) showIssueDialog(view);
        }).catch(function (err) { if (seq === issueSeq) toast(err.message); });
    }

    // The poster the dialog shows: an episode's show's, else the item's own in the shape it has.
    function issuePoster(item) {
        if (item.Type === 'Episode' && item.SeriesImageTag) return { shape: 'portrait', url: itemImage(item.SeriesId, item.SeriesImageTag, 480) };
        var ratio = item.ImageAspectRatio || 2 / 3;
        return { shape: ratio > 1.3 ? 'backdrop' : ratio > 0.8 ? 'square' : 'portrait', url: item.ImageTag ? itemImage(item.Id, item.ImageTag, 480) : null };
    }

    // One issue as a row of the web client's paper list: the details page's info row (its state as a chip, what is
    // wrong, and when it was reported), who reported it for an administrator, then each note under who wrote it. The
    // server leaves out other people's names and notes for anyone but an administrator.
    function issueDetails(issue) {
        var admin = !!(me && me.IsAdministrator);
        var reporters = issue.Reporters || [];
        var types = reporters.map(function (r) { return issueTypeName(r.Type); }).filter(function (v, i, a) { return a.indexOf(v) === i; });
        var chip = S.webStatusTag(issueStateName(issue.State));
        var who = function (id, name) { return id === me.UserId ? str('RequestsRequesterYou') : name; };
        var by = admin && reporters.length ? str('IssuesReportedBy', reporters.map(function (r) { return who(r.UserId, r.UserName); }).join(', ')) : '';
        // A decision made without words is noted for the dashboard, and leaves nothing to show here.
        var notes = (issue.Notes || []).filter(function (n) { return !!n.Text; }).map(function (n) {
            return { by: n.UserId === me.UserId ? str('RequestsRequesterYou') : admin ? n.User : n.Admin ? str('LabelAdministrator') : n.User, text: n.Text };
        });
        return S.webNoteRow({ title: types.join(', '), secondary: longDate(issue.CreatedUtc), asideHtml: chip, by: by, notes: notes });
    }

    // A form dialog with Cancel and an action at its foot, as the web client's dialogs that ask (dialog.js).
    function openIssueDialog(title, bodyHtml, action) {
        return showDialog({
            title: title, html: bodyHtml,
            footerHtml: action ? S.webCancelDialogFooter(action.text, action.type) : '',
            footerClass: action ? 'formDialogFooter-flex' : '',
            onAction: function (id) { if (action && id === 'dialogSubmit') action.run(el('dialogSubmit')); }
        });
    }

    // An item's issues, newest first. An administrator can decline, confirm or resolve its open one from here.
    // Dismissing it goes back to the item's dialog with what was typed.
    function showIssueHistory(view, past, typed) {
        var issue = view.Mine || view.Open;
        var verbs = !me.IsAdministrator || !issue ? [] : [{ id: 'issueDecline', verb: 'Decline', text: str('ButtonDecline'), done: str('IssuesToastDeclined'), type: 'delete' }]
            .concat(issue.State === 'Reported' ? [{ id: 'issueConfirm', verb: 'Confirm', text: str('IssuesButtonConfirm'), done: str('IssuesToastConfirmed') }] : [])
            .concat([{ id: 'issueResolve', verb: 'Resolve', text: str('IssuesButtonResolve'), done: str('IssuesToastResolved'), type: 'submit' }]);
        showDialog({
            title: str('RequestsHeaderIssueHistory'), html: S.webPaperList(past.map(issueDetails).join(''), 'issueList'),
            footerHtml: verbs.length ? S.webActionsDialogFooter(verbs) : '',
            footerClass: verbs.length ? 'formDialogFooter-flex' : '',
            onAction: function (id) {
                var v = verbs.filter(function (x) { return x.id === id; })[0];
                if (v) decideIssue(issue, v, function () { showIssueHistory(view, past, typed); });
            }
        });
        dialogBack = function () { showIssueDialog(view, typed); };
    }

    // An administrator's decision on an issue, with a note its reporters see. Dismissing it goes back to the history.
    function decideIssue(issue, v, back) {
        var body = S.webTextareaField({ id: 'issueDecisionNote', label: str('IssuesLabelNoteShown'), rows: 3, maxLength: 1000 })
            + '<div class="stolon-web-error" id="dialogError" role="alert"></div>';
        var seq = openIssueDialog(v.text, body, {
            text: v.text, type: v.type || 'submit',
            run: function (btn) {
                btn.disabled = true;
                el('dialogError').textContent = '';
                call('/Issues/' + issue.Id + '/' + v.verb, 'POST', { Note: el('issueDecisionNote').value.trim() }).then(function () {
                    if (!dialogLive(seq)) return;
                    closeDialog();
                    toast(v.done);
                }, function (err) {
                    if (!dialogLive(seq)) return;
                    btn.disabled = false;
                    el('dialogError').textContent = err.message;
                });
            }
        });
        dialogBack = back;
    }

    // The tag above an item's title: its open issue's state, reported or confirmed, else resolved for 30 days after its
    // last issue was resolved. An issue declined or deleted in that time leaves it resolved.
    var RESOLVED_BADGE_DAYS = 30;
    function issueBadge(open, closed) {
        var chip = function (key) { return S.webInfoRow(S.webStatusTag(str(key))); };
        if (open) return open.State === 'Confirmed' ? chip('IssuesBadgeConfirmed') : chip('IssuesEventReported');
        var since = Date.now() - RESOLVED_BADGE_DAYS * 86400000;
        var resolved = closed.some(function (i) { return i.State === 'Resolved' && new Date(i.UpdatedUtc).getTime() >= since; });
        return resolved ? chip('IssuesEventResolved') : '';
    }

    // The item's dialog: its poster and title, then its open issue (the viewer's own to change or delete, someone
    // else's to join), or its closed issues and a new report. Other needs a note.
    function showIssueDialog(view, keep) {
        var item = view.Item, mine = view.Mine, open = view.Open, issue = mine || open;
        var past = issue ? [issue] : view.Closed || [];
        var own = mine ? (mine.Reporters || []).filter(function (r) { return r.UserId === me.UserId; })[0] : null;
        var ownNote = mine ? (mine.Notes || []).filter(function (n) { return n.UserId === me.UserId && !n.Admin; })[0] : null;
        var refused = mine ? null : view.Refusal;
        var poster = issuePoster(item);
        // A movie or video reads as its name with its year under it, as the web client's details do. An episode keeps its
        // show and numbers, with its own name under them.
        var heading = item.Type === 'Episode' || !item.Name ? item.Title : item.Name;
        var facts = item.Type === 'Episode' ? item.Name : item.Year ? String(item.Year) : (item.ParentName || '');
        // An item that already has an open issue says so above the form: the viewer's own to change, or someone else's to join.
        var notice = mine ? S.webNoticeBlock(str('IssuesExistingTitle'), str('IssuesExistingMine')) : open ? S.webNoticeBlock(str('IssuesExistingTitle'), str('IssuesExistingJoin')) : '';
        var badge = issueBadge(issue, view.Closed || []);
        var body = '<div class="requestHeader issueHeader">' + S.webPosterCard(poster.shape, poster.url, item.Title, item.Type, 'requestPoster')
            + '<div class="requestInfo">' + badge + '<div class="issueTitleRow"><h2 class="requestTitle">' + esc(heading) + '</h2>'
            + (past.length ? S.webDetailButton('issueHistory', 'history', str('RequestsHeaderIssueHistory')) : '') + '</div>'
            + (facts ? S.webSecondaryText(facts, 'requestFacts') : '') + '</div></div>' + notice;
        if (!refused) {
            body += S.webSelectField('issueType', str('IssuesLabelType'), ISSUE_TYPES.map(function (t) { return { value: t, text: issueTypeName(t) }; }))
                + S.webTextareaField({ id: 'issueNote', label: str('RequestsLabelRequestNote'), rows: 3, maxLength: 1000, descriptions: [{ text: '', id: 'issueNoteHelp' }] });
        }
        if (mine) body += S.webBlockButton('issueDelete', WC.tr('Delete', 'Delete'), 'delete');
        body += '<div class="stolon-web-error" id="dialogError" role="alert">' + esc(refused || '') + '</div>';
        var action = refused ? null : mine ? { text: WC.tr('Save', 'Save'), run: function (btn) { send('/Issues/' + mine.Id, btn, str('ToastSaved')); } }
            : open ? { text: str('RequestsButtonJoinIssue'), run: function (btn) { send('/Issues/' + open.Id + '/Join', btn, str('RequestsToastIssueJoined')); } }
            : { text: WC.tr('ButtonSubmit', 'Submit'), run: function (btn) { send('/Issues', btn, str('RequestsToastIssueReported')); } };
        var seq = openIssueDialog(str('RequestsHeaderReportIssue'), body, action);
        // The item's issues open over the form, and going back keeps what was typed.
        if (past.length) el('issueHistory').addEventListener('click', function () {
            showIssueHistory(view, past, el('issueType') ? { type: el('issueType').value, note: el('issueNote').value } : null);
        });
        if (refused) return;
        if (own) el('issueType').value = own.Type;
        if (ownNote) el('issueNote').value = ownNote.Text;
        if (keep) { el('issueType').value = keep.type; el('issueNote').value = keep.note; }
        // Other says what is wrong in the note, so it asks for one.
        function syncNote() {
            var other = el('issueType').value === 'Other';
            el('issueNoteHelp').textContent = other ? str('RequestsHelpIssueNoteOther') : '';
            el('issueNote').placeholder = '';
        }
        el('issueType').addEventListener('change', syncNote);
        syncNote();
        function send(path, btn, done) {
            var body = { ItemId: item.Id, Type: el('issueType').value, Note: el('issueNote').value.trim() };
            if (body.Type === 'Other' && !body.Note) { el('dialogError').textContent = str('IssuesErrorNoteRequired'); el('issueNote').focus(); return; }
            btn.disabled = true;
            el('dialogError').textContent = '';
            call(path, 'POST', body).then(function () {
                if (!dialogLive(seq)) return;
                closeDialog();
                toast(done);
            }, function (err) {
                if (!dialogLive(seq)) return;
                btn.disabled = false;
                el('dialogError').textContent = err.message;
            });
        }
        if (!mine) return;
        // Deleting rescinds an issue its only reporter made, and otherwise takes the viewer out of it.
        el('issueDelete').addEventListener('click', function () {
            var alone = (mine.Reporters || []).every(function (r) { return r.UserId === me.UserId; });
            openConfirm(str('RequestsHeaderDeleteIssue'), str(alone ? 'RequestsDeleteIssueConfirmRescind' : 'RequestsDeleteIssueConfirmLeave'), {
                text: WC.tr('Delete', 'Delete'), type: 'delete',
                action: function (btn) {
                    btn.disabled = true;
                    call('/Issues/' + mine.Id, 'DELETE').then(function () {
                        closeDialog();
                        toast(str('RequestsToastIssueDeleted'));
                    }, function (err) {
                        btn.disabled = false;
                        el('dialogError').textContent = err.message;
                    });
                }
            });
        });
    }

    // ---------- title details ----------

    // Each render of a details or person page gets a number, so a late answer for an earlier one is dropped,
    // even when it was for the same title.
    var renderSeq = 0;
    function renderTitle(r) {
        var seq = ++renderSeq;
        current = r;
        setBackdrop(r.BackdropUrl);
        setLogo(r.LogoUrl, r.Title);
        setPoster(r.PosterUrl, r.Title, r.Type);
        setName(r.Title, r.OriginalTitle && r.OriginalTitle !== r.Title ? r.OriginalTitle : null);

        renderMisc(r);
        renderTitleButtons(r);

        el('detailTagline').textContent = '';
        hide('detailTagline');
        setOverview(r.Overview);
        setLifeDates(null);
        setChildren('');
        renderLinks(r);
        renderTitleRows(r, null);
        setDetailRow('castCollapsible', '', '');
        setDetailRow('similarCollapsible', '', '');

        // Cast, crew and tagline come from the library, or through Jellyfin's metadata providers. More Like This is
        // asked for at the same time.
        var similar = fetchSimilar(r);
        if (r.Type === 'Series') loadSeasons(r, seq);
        if (r.Type === 'Music' && mayType('Album')) loadAlbums(r, seq);
        setDetailRow('castCollapsible', WC.tr('HeaderCastAndCrew', 'Cast & Crew'), S.webPlaceholderCards(8));
        cachedTitleCall('Titles/Details', r.Type, r, { Type: r.Type, Title: r.Title, Year: r.Year, ProviderIds: r.ProviderIds, LibraryItemId: r.LibraryItemId }).then(function (d) {
            if (seq !== renderSeq || !d) return;
            // A title opened from a request doesn't know whether it's blocked. The details say, and administrators
            // learn too whether the title itself is (TitleBlocked), which their button undoes.
            // Blocked covers every rule (the title, its genre, rating or a word). TitleBlocked, for administrators
            // only, is just the title being on the list, which is all their Block button changes.
            var changed = false;
            if (typeof d.TitleBlocked === 'boolean' && d.TitleBlocked !== r.TitleBlocked) { r.TitleBlocked = d.TitleBlocked; changed = true; }
            if (typeof d.Blocked === 'boolean' && d.Blocked !== !!r.Blocked) { r.Blocked = d.Blocked; changed = true; }
            if (typeof d.Blocked === 'boolean') r.BlockedReason = d.BlockedReason || null;
            // An ended show's last year, and a show's community rating, which a search result may lack.
            if (d.EndYear && !r.EndYear) { r.EndYear = d.EndYear; changed = true; }
            if (d.CommunityRating && !score(r)) { r.CommunityRating = d.CommunityRating; changed = true; }
            // A trailer TMDb lists, for a title whose search result didn't carry one.
            if (d.TrailerUrl && !r.TrailerUrl) { r.TrailerUrl = d.TrailerUrl; changed = true; }
            if (changed) { renderMisc(r); renderTitleButtons(r); refreshCards(r); }
            if (d.Tagline) { el('detailTagline').textContent = d.Tagline; show('detailTagline'); }
            renderTitleRows(r, d);
            setDetailRow('castCollapsible', WC.tr('HeaderCastAndCrew', 'Cast & Crew'), d.Cast && d.Cast.length
                ? cardsHtml(d.Cast, function (p, shape) { return personCard(p, shape, p.Role ? WC.format(WC.tr('PersonRole', 'as {0}'), p.Role) : (p.Type || '')); }) : '');
            loadSimilar(similar, seq);
        }).catch(function () { if (seq === renderSeq) { setDetailRow('castCollapsible', '', ''); loadSimilar(similar, seq); } });
    }

    // The details page's own rows (the web client's Cast & Crew and More Like This sections), filled with cards, or
    // emptied and hidden given none.
    function setDetailRow(id, title, cardsMarkup) {
        prune(el(id));
        S.webFillDetailSection(el(id), id + 'Row', title, cardsMarkup);
    }
    // What goes beside a person's photo (their titles), a show's seasons, or a title's spinner or error, in the web
    // client's #childrenContent, whose section shows only with something in it. heading, given, is the section's own
    // (Seasons), as the web client titles a show's seasons. The person's titles carry their own.
    function setChildren(html, heading) {
        setHtml(el('childrenContent'), html);
        var title = el('listChildrenCollapsible').querySelector('.sectionTitle');
        title.querySelector('span').textContent = heading || '';
        title.classList.toggle('hide', !heading);
        el('listChildrenCollapsible').classList.toggle('hide', !html);
    }

    // The poster that hangs over the ribbon, as the web client's details card: portrait, or square when there's no
    // image to take a shape from.
    function setPoster(url, title, type) {
        // The web client draws the poster twice: beside the ribbon on desktop, inside it on phones.
        var poster = S.webPosterCard(url ? 'portrait' : 'square', url, title, type);
        el('detailImage').innerHTML = poster;
        el('detailImageMobile').innerHTML = poster;
    }
    function setLogo(url, title) {
        var logo = el('detailLogo');
        logo.style.backgroundImage = url ? cssUrl(url) : '';
        logo.setAttribute('aria-label', title || '');
        logo.classList.toggle('hide', !url);
    }
    function setName(name, original) {
        el('detailName').innerHTML = S.webBdi(name);
        el('detailName').classList.toggle('withOriginalTitle', !!original);
        el('detailOriginal').textContent = original || '';
        el('detailOriginal').classList.toggle('hide', !original);
    }
    // The overview, clamped as the web client's with Show more when it runs over.
    function setOverview(text) {
        var o = el('detailOverview');
        o.innerHTML = S.webBdi(text);
        o.classList.toggle('hide', !text);
        o.classList.add('detail-clamp-text');
        el('overviewExpand').textContent = WC.tr('ShowMore', 'Show more');
        measureOverview();
    }
    // Show more only while the clamp cuts something off. Measured clamped, even when it is expanded.
    function measureOverview() {
        var o = el('detailOverview');
        if (el('view-details').classList.contains('hide')) return;
        if (!o.textContent) { hide('overviewControls'); return; }
        var expanded = !o.classList.contains('detail-clamp-text');
        if (expanded) o.classList.add('detail-clamp-text');
        var over = o.scrollHeight > o.clientHeight + 1;
        if (expanded) o.classList.remove('detail-clamp-text');
        el('overviewControls').classList.toggle('hide', !over);
    }
    var overviewQueued = false;
    window.addEventListener('resize', function () {
        if (overviewQueued) return;
        overviewQueued = true;
        requestAnimationFrame(function () { overviewQueued = false; measureOverview(); });
    });
    el('overviewExpand').addEventListener('click', function (e) {
        e.preventDefault();
        var clamped = el('detailOverview').classList.toggle('detail-clamp-text');
        el('overviewExpand').textContent = clamped ? WC.tr('ShowMore', 'Show more') : WC.tr('ShowLess', 'Show less');
    });

    // The web client's info row: year, length, age rating, community and critic scores, then where it stands.
    function renderMisc(r) {
        var misc = [], text = function (t) { return S.webMediaInfoItem(esc(t)); };
        if (r.Year) misc.push(text(years(r)));
        if (r.Type === 'Movie' && r.RuntimeMinutes) misc.push(text(runtime(r.RuntimeMinutes)));
        if (r.Type === 'Series' && r.SeasonCount) misc.push(text(seasonCount(r)));
        if (r.Certification) misc.push(S.webOfficialRating(r.Certification));
        var stars = score(r);
        if (stars) misc.push(S.webStarRating(stars));
        if (r.RottenTomatoes) misc.push(S.webCriticRating(r.RottenTomatoes));
        // The run of years says Continuing and Ended already, as in the web client. Any other status is said.
        if (r.Type === 'Series' && r.Status && r.Status !== 'Continuing' && r.Status !== 'Ended') misc.push(text(r.Status));
        var s = standing(r);
        if (s) misc.push(S.webStatusTag(s.tag));
        el('detailMisc').innerHTML = misc.join('');
        // An empty row is hidden, as the web client hides it.
        el('detailMisc').classList.toggle('hide', !misc.length);
    }

    // The detail buttons of the web client's item details template: flat, an icon each.
    var iconButton = S.webDetailButton, linkButton = S.webDetailLinkButton, statusIcon = S.webDetailStatus;

    // Blocks a title, or allows it again, for the administrator's button on its details page.
    function setBlocked(r, blocked) {
        var ids = r.ProviderIds || {}, btn = el('blockButton');
        if (btn) btn.disabled = true;
        call('Blocklist/' + (blocked ? 'Block' : 'Unblock'), 'POST', { Type: r.Type, Title: r.Title, Year: r.Year, Tmdb: ids.Tmdb, Tvdb: ids.Tvdb, Imdb: ids.Imdb }).then(function () {
            // Unblocking the title leaves it blocked when its genre, rating or a word blocks it too. The details,
            // asked again, say which.
            var otherwise = !!r.BlockedReason && r.BlockedReason !== 'Blocked by an administrator';
            r.TitleBlocked = blocked;
            r.Blocked = blocked || otherwise;
            if (!otherwise) r.BlockedReason = blocked ? 'Blocked by an administrator' : null;
            refreshTitle(r);
            toast(str(blocked ? 'RequestsToastTitleBlocked' : 'RequestsToastTitleUnblocked', r.Title));
        }).catch(function (err) { if (btn) btn.disabled = false; toast(err.message); });
    }

    // Flat icon buttons on the right of the ribbon, as on the web client's details page: list-plus to request, then
    // the request's state, which opens its details, then what can be done with it: remove while the requester's own
    // waits, approve and decline for administrators. A title with no request shows where it stands as a plain icon:
    // in the library, downloaded, on its way or blocked. Administrators can remove any request.
    function renderTitleButtons(r) {
        var b = '', waiting = r.RequestStatus === 'Pending' || r.RequestStatus === 'Failed';
        var hadFocus = el('detailButtons').contains(document.activeElement), opener = el('detailButtons').contains(returnFocus);
        // A waiting request keeps its own buttons even when more of the title can still be requested, such as
        // other seasons of a show, so it can always be approved, rejected or cancelled from here.
        var actions = '';
        if (waiting && me.IsAdministrator && r.RequestId) {
            actions = iconButton('approveButton', r.RequestStatus === 'Failed' ? 'refresh' : 'thumb_up', r.RequestStatus === 'Failed' ? WC.tr('Retry', 'Retry') : str('ButtonApprove'))
                + iconButton('declineButton', 'thumb_down', str('RequestsButtonReject'));
        } else if (r.CanCancel && r.RequestId && !me.IsAdministrator) {
            // The requester's own while it waits, or (as the server allows) dropped by Radarr or Sonarr, so it can be
            // asked for again. Administrators have Remove for any request, below.
            actions = iconButton('cancelButton', 'delete_sweep', WC.tr('ButtonRemove', 'Remove'));
        }
        var state = requestState(r);
        if (canRequest(r)) b += iconButton('requestButton', 'playlist_add', str('RequestsButtonRequest'));
        // The state opens the request's details for those who may read it. For anyone else it's only said.
        if (state) b += mayOpen(r) ? iconButton('requestInfoButton', state.icon, state.title) : statusIcon(state.icon, state.title);
        if (canEdit(r)) b += iconButton('editRequestButton', 'edit', WC.tr('Edit', 'Edit'));
        if (canJoin(r)) b += iconButton('joinButton', joinedByMe(r) ? 'group_remove' : 'group_add', str(joinedByMe(r) ? 'RequestsButtonLeaveRequest' : 'RequestsButtonJoinRequest'));
        // A show's specials can be asked for whatever stands with its seasons. One that can be requested has them
        // in its own form.
        if (canRequestSpecials(r) && !canRequest(r)) b += iconButton('specialsButton', 'star', str('RequestsButtonRequestSpecials'));
        b += actions;
        if (state || canRequest(r)) {
            // Its state is said above.
        } else if (r.LibraryItemId && !r.Partial) {
            b += linkButton(libraryHref(r.LibraryItemId), 'check', str('RequestsRequestStatusInLibrary'), false);
        } else if (downloaded(r)) {
            b += statusIcon('download_done', str('RequestsRequestStatusAwaitingScan'));
        } else if (r.InArr) {
            b += statusIcon('event', str(me.IsAdministrator ? 'RequestsRequestStatusMonitored' : 'StateWaiting'));
        } else if (r.Blocked) {
            b += statusIcon('block', str('RequestsRequestStatusNotRequestable'));
        }
        if (r.TrailerUrl && /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(r.TrailerUrl)) {
            b += linkButton(r.TrailerUrl, 'theaters', WC.tr('ButtonTrailer', 'Trailer'), true);
        }
        if (me.IsAdministrator && r.RequestId) b += iconButton('removeButton', 'delete_sweep', WC.tr('ButtonRemove', 'Remove'));
        // Administrators block a title from here, or allow it again, until it's downloaded: a title already
        // downloaded, in the library, or in Radarr or Sonarr can't be requested anyway, so there's nothing to stop,
        // though one blocked before can still be allowed again. The settings page lists them all. Blocked, the button shows the struck-through block icon.
        // Only TitleBlocked, from the details, says whether the title itself is listed. Until it's known there's no
        // button, since a block by genre, rating or word isn't the title's and isn't undone here.
        var titleKnown = typeof r.TitleBlocked === 'boolean', titleBlocked = r.TitleBlocked === true;
        var done = (r.LibraryItemId && !r.Partial) || downloaded(r) || !!r.InArr;
        // The blocklist knows titles by their TMDb, TVDB and IMDb ids, which artists and albums don't have.
        if (me.IsAdministrator && titleKnown && !isMusic(r.Type) && (!done || titleBlocked)) b += iconButton('blockButton', titleBlocked ? 'do_not_disturb_off' : 'block', str(titleBlocked ? 'ButtonUnblock' : 'ButtonBlock'));
        el('detailButtons').innerHTML = b;

        var bind = function (id, fn) { var x = el(id); if (x) x.addEventListener('click', fn); };
        bind('requestButton', function () { openRequestDialog(r); });
        bind('specialsButton', function () { openRequestDialog(r, null, null, true); });
        bind('requestInfoButton', function () { openRequestInfo(r); });
        bind('editRequestButton', function () { withRequest(r, function () { openRequestDialog(r, r.Request); }); });
        bind('joinButton', function () { toggleJoin(r); });
        bind('cancelButton', function () { cancelRequest(r); });
        bind('approveButton', function () { approve(r.RequestId, r, el('approveButton')); });
        bind('declineButton', function () { openDeclineDialog(r.RequestId, r.Title, r); });
        bind('removeButton', function () { openRemoveDialog(r); });
        // Blocking asks first, as removing does. Unblocking needs no asking.
        bind('blockButton', function () {
            if (titleBlocked) { setBlocked(r, false); return; }
            openConfirm(str('ButtonBlock'), str('RequestsBlockTitleConfirm', r.Title), {
                text: str('ButtonBlock'), type: 'delete', action: function () { closeDialog(); setBlocked(r, true); }
            });
        });
        // Redrawn under the focus, the focus goes to the first button rather than the page.
        var first = el('detailButtons').querySelector('button, a');
        if (opener) returnFocus = first;
        if (hadFocus && first) first.focus();
    }

    // Runs then once the title carries its request, reading it first when it doesn't (a title opened from search).
    function withRequest(r, then) {
        if (r.Request) { then(); return; }
        // Not opened over another page left for meanwhile.
        var at = topPage();
        call(r.RequestId).then(requestOf).then(function (found) { if (found) { r.Request = found; if (topPage() === at) then(); } }).catch(function (err) { toast(err.message); });
    }

    // A request may be changed while it waits for approval: by its requester, or anyone's by an administrator (as
    // the server's MayEdit).
    function canEdit(r) {
        return !!me.CanRequest && !!r.RequestId && (ownRequest(r) || me.IsAdministrator) && (r.Request ? r.Request.Status : r.RequestStatus) === 'Pending';
    }

    // Everyone who can sign in, read once a visit for the administrator's "request for" choice.
    var usersRead = null;
    // Whether the request is the viewer's own: by its requester, or by the name search gives a title's request.
    function ownRequest(r) { return r.Request ? r.Request.UserId === me.UserId : r.RequestedBy === me.UserName; }
    // Whether the viewer joined the request, someone else's (the request's list, or search's flag).
    function joinedByMe(r) { return r.Request ? (r.Request.Joined || []).some(function (j) { return j.UserId === me.UserId; }) : !!r.Joined; }
    // Who may read the request (as the server's One): its requester, those who joined it, administrators and those
    // who see everyone's.
    function mayOpen(r) { return ownRequest(r) || joinedByMe(r) || !!me.IsAdministrator || !!me.SeeAllRequests; }
    // Someone else's request still open, for a type the viewer may request: they may join it, wanting the title too,
    // to be told about it as its requester is (as the server's Join).
    function canJoin(r) {
        var status = r.Request ? r.Request.Status : r.RequestStatus;
        return !!me.CanRequest && mayType(r.Type) && !!r.RequestId && !ownRequest(r)
            && ['Pending', 'Approved', 'Failed', 'PartiallyAvailable'].indexOf(status) >= 0 && !droppedByArr(r.Request);
    }
    function toggleJoin(r) {
        var joined = joinedByMe(r), btn = el('joinButton');
        if (btn) btn.disabled = true;
        call(r.RequestId + '/Join', joined ? 'DELETE' : 'POST').then(requestOf).then(function (updated) {
            if (updated) r.Request = sameRequest(r.Request, updated);
            r.Joined = !joined;
            refreshTitle(r);
            toast(str(joined ? 'RequestsToastLeftRequest' : 'RequestsToastJoinedRequest', r.Title));
        }).catch(function (err) { if (btn && btn.isConnected) btn.disabled = false; toast(err.message); if (err.status === 404) reloadView(); });
    }

    // A request's state, for its button on the title's page: null when the title has no request of the viewer's to
    // show, or one that's done (in the library).
    function requestState(r) {
        var req = r.Request, status = req ? req.Status : r.RequestStatus;
        if (!r.RequestId || !status || status === 'Available') return null;
        // One icon for every state (the request's details are a click away), its title saying where it stands.
        var info = function (title) { return { icon: 'info_outline', title: title }; };
        if (status === 'Declined') return info(str('RequestsRequestStatusRejected'));
        if (droppedByArr(req)) return info(str('RequestsRequestStatusNotDownloading'));
        if (waitingFor(req)) return info(str('RequestsRequestStatusWaitingFor', req.WaitingFor));
        if (status === 'Pending') return info(str('StatePending'));
        if (status === 'Failed') return info(str('RequestsRequestStatusWaitingToSend'));
        if (downloaded(r)) return info(str('RequestsRequestStatusAwaitingScan'));
        return info(str('StateApproved'));
    }

    // The request's details, from its state button, laid out as the web client's Media Info dialog: the title, then a
    // Status section (where it stands, its progress and the decision) and a Requester one (who asked, when, for
    // what, and their note). A title opened from search doesn't carry its request. It's read first.
    function openRequestInfo(r) {
        if (!r.Request) { withRequest(r, function () { openRequestInfo(r); }); return; }
        var heading = r.Title + (r.Year ? ' (' + r.Year + ')' : '');
        openDialog(str('RequestsHeaderRequestInfo'), S.webMediaInfoContent(S.webMediaInfoSource(heading,
            S.webMediaInfoStream(WC.tr('HeaderStatus', 'Status'), statusLines(r)) + S.webMediaInfoStream(str('RequestsLabelRequester'), requesterLines(r.Request)))), null);
    }

    // Each download progress code the server keeps by its string key, and each count of what the queue holds by its
    // keys for one and for many, as the Requests tool words them.
    var PROGRESS = {
        Sent: 'RequestsProgressSent', NotSent: 'RequestsProgressNotSent', Gone: 'RequestsProgressGone', Importing: 'RequestsProgressImporting',
        Retrying: 'RequestsProgressRetrying', Paused: 'RequestsProgressPaused', Queued: 'RequestsProgressQueued', Downloading: 'ValueDownloading',
        DownloadingPercent: 'RequestsProgressDownloadingPercent', Searching: 'RequestsProgressSearching', AwaitingScan: 'RequestsRequestStatusAwaitingScan',
        Tracks: 'RequestsProgressTracks', Specials: 'RequestsProgressSpecials', Episodes: 'RequestsProgressEpisodes'
    };
    var PROGRESS_COUNTS = { AlbumCount: ['ValueOneAlbum', 'ValueAlbumCount'], EpisodeCount: ['ValueOneEpisode', 'ValueEpisodeCount'] };
    // A download progress code, such as DownloadingPercent:40|EpisodeCount:3, in the viewer's language, or text the
    // server kept in words as it is.
    function progressText(text) {
        text = String(text || '');
        var parts = text.split('|'), state = parts[0].split(':'), count = parts.length === 2 ? parts[1].split(':') : null;
        var numbers = function (list) { return list.every(function (n) { return /^\d+$/.test(n); }); };
        if (parts.length > 2 || !PROGRESS[state[0]] || !numbers(state.slice(1))) return text;
        if (count && (count.length !== 2 || !PROGRESS_COUNTS[count[0]] || !numbers(count.slice(1)))) return text;
        var words = str.apply(null, [PROGRESS[state[0]]].concat(state.slice(1)));
        if (!count) return words;
        return str('RequestsProgressWithCount', words, count[1] === '1' ? str(PROGRESS_COUNTS[count[0]][0]) : str(PROGRESS_COUNTS[count[0]][1], count[1]));
    }

    // How long a download has left, as the download client last estimated it, after a separator. Empty when it
    // did not say or the time has passed.
    function timeLeft(done) {
        var ms = done ? new Date(done).getTime() - Date.now() : 0;
        if (!(ms > 0)) return '';
        var minutes = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(minutes / 60);
        return ' \u00b7 ' + (hours ? str('RequestsTimeLeftHours', hours, minutes % 60) : str('RequestsTimeLeftMinutes', minutes));
    }
    // Where the request stands: its state (a request dropped by the downloader says its requester can remove it and
    // ask again), its progress, and who decided it, when, and why.
    function statusLines(r) {
        var req = r.Request, state = requestState(r), declined = req.Status === 'Declined', lines = '';
        var said = droppedByArr(req) && req.UserId === me.UserId ? str('RequestsRequestStatusDroppedOwn') : state && state.title;
        if (said) lines += attribute(WC.tr('HeaderStatus', 'Status'), esc(said));
        if (waitingFor(req)) lines += attribute(WC.tr('HeaderStatus', 'Status'), esc(str('RequestsHelpWaitingFor', req.WaitingFor)));
        if (!droppedByArr(req) && req.ProgressText && (req.Status === 'Approved' || req.Status === 'PartiallyAvailable')) {
            lines += attribute(str('RequestsLabelRequestProgress'), esc(progressText(req.ProgressText) + timeLeft(req.DownloadDoneUtc)));
            // A show's seasons one by one, as Sonarr last had them.
            (req.SeasonProgress || []).forEach(function (s) { lines += attribute(s.Season === 0 ? str('OptionSpecialEpisode') : str('NameSeasonNumber', s.Season), esc(seasonState(s, req))); });
        }
        if (req.Status !== 'Pending') {
            if (req.DecidedBy) lines += attribute(str(declined ? 'RequestsLabelRejectedBy' : 'RequestsLabelApprovedBy'), esc(req.DecidedBy));
            if (req.DecidedUtc && longDate(req.DecidedUtc)) lines += attribute(str(declined ? 'RequestsLabelRejectedOn' : 'RequestsLabelApprovedOn'), esc(longDate(req.DecidedUtc)));
        }
        if (req.Note && (declined || req.Status === 'Failed')) lines += attribute(str(declined ? 'RequestsLabelRequestReason' : 'LabelProblem'), esc(req.Note));
        return lines;
    }

    // Where one season stands: in the library, downloaded and waiting for the scan, part downloaded (and how much is
    // downloading), or waiting.
    function seasonState(s, req) {
        if ((req.AvailableSeasons || []).indexOf(s.Season) >= 0) return str('RequestsRequestStatusInLibrary');
        if (s.Episodes > 0 && s.Files >= s.Episodes) return str('RequestsRequestStatusAwaitingScan');
        var have = s.Files > 0 || s.Downloading > 0 ? str('RequestsSeasonEpisodes', s.Files, s.Episodes) : str('StateWaiting');
        return s.Downloading > 0 ? have + ', ' + str('RequestsSeasonDownloading', s.Downloading) : have;
    }

    // Who asked (someone else's name only to those allowed to see it), when, the seasons, the profile they picked
    // (by its name, from the profiles the viewer has. The server keeps someone else's from requesters), and their
    // note last.
    function requesterLines(req) {
        var who = req.UserId === me.UserId ? str('RequestsRequesterYou') : req.UserName, lines = '';
        var profile = profilesOf(req.Type).filter(function (p) { return p.Id === req.ProfileId; })[0];
        if (who) lines += attribute(WC.tr('LabelName', 'Name'), esc(who));
        lines += attribute(str('RequestsLabelRequestedOn'), esc(longDate(req.CreatedUtc)));
        if (req.Type === 'Series' && req.Specials && req.Specials.length) lines += attribute(str('OptionSpecialEpisode'), esc(describeWanted(req)));
        else if (req.Type === 'Series') lines += attribute(WC.tr('HeaderSeasons', 'Seasons'), esc(describeSeasons(req.Seasons) + (req.AvailableSeasons ? ' (' + str('RequestsSeasonsInLibrary', describeSeasons(req.AvailableSeasons)) + ')' : '')));
        if (profile) lines += attribute(WC.tr('Profile', 'Profile'), esc(profile.Name));
        // Who else wants it: by name where the viewer may see who, the rest counted.
        var joiners = req.Joined || [], names = joiners.filter(function (j) { return j.UserName; }).map(function (j) { return j.UserId === me.UserId ? str('RequestsRequesterYou') : j.UserName; });
        var hidden = joiners.length - names.length;
        if (joiners.length) {
            var counted = !hidden ? [] : names.length ? [str('RequestsJoinersMore', hidden)] : [hidden === 1 ? str('RequestsJoinersCountOne') : str('RequestsJoinersCount', hidden)];
            lines += attribute(str('RequestsLabelAlsoWantedBy'), esc(names.concat(counted).join(', ')));
        }
        if (req.RequesterNote) lines += attribute(str('RequestsLabelRequestNote'), '“' + esc(req.RequesterNote) + '”');
        return lines;
    }

    // A line of the request dialog. A row of the details page's details group.
    var attribute = S.webMediaInfoAttribute, row = S.webDetailsGroupItem;

    // Re-draws what a request changes on an open details page, and every card showing the title, in place.
    function refreshTitle(r) {
        // Its details and seasons, as kept, would say what it was before.
        forgetTitle(r);
        if (current === r) { renderMisc(r); renderTitleButtons(r); }
        refreshCards(r);
        // The same title in the search results, which a request's own copy doesn't share, follows too.
        lastResults.concat(discoverItems()).forEach(function (x) {
            if (x === r || !sameTitle(x, r)) return;
            // Only what a request decides. Partial and blocking come from the search itself, and a request's own copy
            // of the title doesn't know them.
            ['RequestStatus', 'RequestId', 'CanCancel', 'Joined'].forEach(function (k) { x[k] = r[k]; });
            if ('TitleBlocked' in r) { x.TitleBlocked = r.TitleBlocked; x.Blocked = r.Blocked; x.BlockedReason = r.BlockedReason; }
            refreshCards(x);
        });
        refreshMe();
    }

    // ---------- requesting, as a web client form dialog ----------

    // The limits a request counts against, for whoever it's requested for (access, from Requests/Me): the quota of the
    // title's type and the requests open at once, each with what's left (or, with none, when more come back) over a
    // bar of how much is used. Empty without either.
    function limitsHtml(r, access) {
        var q = quotaOf(r, access), rows = [];
        var name = r.Type === 'Series' ? WC.tr('Shows', 'Shows') : isMusic(r.Type) ? WC.tr('TabMusic', 'Music') : WC.tr('Movies', 'Movies');
        if (q && q.Limit > 0) {
            rows.push({
                label: name + ' \u00b7 ' + str('EveryNDays', q.Days),
                amount: q.Remaining > 0 ? str('RequestsQuotaLeft', q.Remaining, q.Limit) : q.NextFreeUtc && longDate(q.NextFreeUtc) ? str('RequestsQuotaMoreOn', longDate(q.NextFreeUtc)) : str('RequestsQuotaNoneLeft'),
                percent: Math.min(100, q.Used / q.Limit * 100)
            });
        }
        if (access.MaxOpenRequests > 0) {
            var open = access.OpenRequests || 0;
            rows.push({
                label: str('RequestsQuotaOpen'),
                amount: open < access.MaxOpenRequests ? str('RequestsQuotaLeft', access.MaxOpenRequests - open, access.MaxOpenRequests) : str('RequestsQuotaNoneLeft'),
                percent: Math.min(100, open / access.MaxOpenRequests * 100)
            });
        }
        return rows.length ? S.webLimitsBox(str('HeaderLimits'), rows) : '';
    }
    // The quota a title's request counts against: movies, shows, or music (artists and albums together).
    function quotaOf(r, access) { return r.Type === 'Series' ? access.ShowQuota : isMusic(r.Type) ? access.MusicQuota : access.MovieQuota; }
    function quotaSpent(r, access) { var q = quotaOf(r, access); return !!q && q.Remaining <= 0; }
    function openSpent(access) { return !!access.MaxOpenRequests && (access.OpenRequests || 0) >= access.MaxOpenRequests; }

    // The request form, for a new request or, given the requester's own still waiting (editing), to change its
    // seasons, profile and note. Given a group (a collection's Request All), it's the form for all of them: one
    // profile and note for each, sent by group.request.
    // specialsOnly is a show's specials alone: for a show whose seasons can't be requested (in the library, on its
    // way, already asked for) where the server lets specials be.
    function openRequestDialog(r, editing, group, specialsOnly) {
        var series = r.Type === 'Series', seasons = null;
        // Whether the whole show can be asked for where seasons aren't picked, and whether its seasons were sent
        // already, when the specials that went with them failed and are sent again.
        var wholeOk = false, seasonsSent = false;
        // A season this request itself asked for: every one not in the library, for a whole show.
        var ours = function (s) { return !!editing && !s.InLibrary && (!editing.Seasons || editing.Seasons.indexOf(s.Number) >= 0); };
        // The profiles they pick from, always asked. None only when Radarr or Sonarr isn't set up.
        var profiles = profilesOf(r.Type);
        // Who it's for: the viewer, or for an administrator anyone they pick, whose rules, profiles and quota apply.
        var target = me;
        // What happens next, said under the notes so the form leads with the title.
        var after = editing ? [] : [{ text: autoApproves(r.Type, me) ? '' : str('RequestsRequestNeedsApproval'), id: 'dialogApproval' }];
        // The title as its card would show it: poster, title and year, then its runtime or seasons and rating,
        // its genres, and the start of its overview.
        var facts = group ? [group.count === 1 ? str('RequestsCollectionToRequestOne') : str('RequestsCollectionToRequest', group.count)]
            : [series ? seasonCount(r) : runtime(r.RuntimeMinutes), r.Certification, score(r) ? '\u2605 ' + score(r) : ''].filter(Boolean);
        var body = '<div class="requestHeader">'
            + S.webPosterCard('portrait', r.PosterUrl, r.Title, r.Type, 'requestPoster')
            + '<div class="requestInfo"><h2 class="requestTitle">' + esc(r.Title) + (r.Year ? ' (' + esc(r.Year) + ')' : '') + '</h2>'
            + (facts.length ? S.webSecondaryText(facts.join(' \u00b7 '), 'requestFacts') : '')
            + (r.Genres && r.Genres.length ? S.webSecondaryText(r.Genres.slice(0, 3).join(', '), 'requestFacts') : '')
            + (r.Overview ? '<p class="requestOverview">' + esc(r.Overview) + '</p>' : '')
            + '</div></div>'
            + (me.IsAdministrator && !editing ? S.webSelectField('dialogFor', str('RequestsLabelRequestFor'), [{ value: me.UserId, text: me.UserName }]) : '')
            + (profiles.length ? S.webSelectField('dialogProfile', WC.tr('Profile', 'Profile'), profiles.map(function (p) { return { value: p.Id, text: p.Name }; })) : '')
            + (series && !specialsOnly ? S.webCheckboxListContainer(WC.tr('HeaderSeasons', 'Seasons'), 'dialogSeasons', '…') : '')
            + (series && !editing ? '<div id="dialogSpecialsWrap">' + S.webCheckboxListContainer(str('OptionSpecialEpisode'), 'dialogSpecials', '…') + '</div>' : '')
            + (editing ? '' : '<div id="dialogLimits"></div>')
            + S.webTextareaField({ id: 'dialogNote', label: str('RequestsLabelRequestNote'), rows: 3, maxLength: 500, descriptions: after })
            + '<div class="stolon-web-error" id="dialogError" role="alert"></div>';
        var mine = editing
            ? openDialog(str('RequestsHeaderEditRequest'), body, { text: WC.tr('Save', 'Save'), action: function (btn) { submit(btn); } })
            : openDialog(str(group ? 'RequestsButtonRequestAll' : specialsOnly ? 'RequestsButtonRequestSpecials' : 'RequestsButtonRequest'), body, { text: str(group ? 'RequestsButtonRequestAll' : specialsOnly ? 'RequestsButtonRequestSpecials' : 'RequestsButtonRequest'), action: function (btn) { submit(btn); } });
        // The specials' list shows once the show is known to have some to ask for.
        if (!specialsOnly && el('dialogSpecialsWrap')) el('dialogSpecialsWrap').classList.add('hide');
        // The quota spent, the button stays off. The limits above the notes say when more come back.
        function syncTarget() {
            var approval = autoApproves(r.Type, target) ? '' : str('RequestsRequestNeedsApproval');
            if (el('dialogApproval')) { el('dialogApproval').textContent = approval; el('dialogApproval').classList.toggle('hide', !approval); }
            if (el('dialogLimits')) setHtml(el('dialogLimits'), limitsHtml(r, target));
            blocked = quotaSpent(r, target) || openSpent(target) || !target.CanRequest || !mayType(r.Type, target);
            if (blocked) el('dialogError').textContent = !target.CanRequest || !mayType(r.Type, target) ? str('RequestsRequestNotAllowedFor', target.UserName) : '';
            else el('dialogError').textContent = '';
            if (pickingSeasons()) syncSeasons(); else if (!series) submitButton.disabled = sending || blocked; else if (seasons) syncWhole();
        }
        if (editing) {
            if (el('dialogProfile') && editing.ProfileId && profiles.some(function (p) { return p.Id === editing.ProfileId; })) el('dialogProfile').value = editing.ProfileId;
            el('dialogNote').value = editing.RequesterNote || '';
        }
        // Set while the request is on its way, so ticking a season meanwhile can't enable the button for a second.
        var sending = false;
        var submitButton = el('dialogSubmit');
        var blocked = false;
        if (!editing) {
            syncTarget();
            if (el('dialogFor')) {
                // Everyone who can sign in, the administrator first. Picking one reads their rules and profiles.
                (usersRead = usersRead || call('/Users').catch(function (err) { usersRead = null; throw err; })).then(function (users) {
                    if (!dialogLive(mine)) return;
                    el('dialogFor').innerHTML = S.webSelectOptions([{ value: me.UserId, text: me.UserName }].concat((users || []).filter(function (u) {
                        return u.Id !== me.UserId && !(u.Policy && u.Policy.IsDisabled);
                    }).map(function (u) { return { value: u.Id, text: u.Name }; })));
                }).catch(function () { /* only the administrator to pick */ });
                el('dialogFor').addEventListener('change', function () {
                    var id = el('dialogFor').value, ask = id;
                    (id === me.UserId ? Promise.resolve(me) : call('Me?userId=' + encodeURIComponent(id))).then(function (access) {
                        if (!dialogLive(mine) || el('dialogFor').value !== ask) return;
                        target = access;
                        var list = profilesOf(r.Type, access), select = el('dialogProfile'), was = select && select.value;
                        if (select) {
                            select.innerHTML = S.webSelectOptions(list.map(function (p) { return { value: p.Id, text: p.Name }; }));
                            if (list.some(function (p) { return p.Id === was; })) select.value = was;
                        }
                        syncTarget();
                    }).catch(function (err) { if (dialogLive(mine)) el('dialogError').textContent = err.message; });
                });
            }
        }
        // A show's seasons to pick from. Failing, the box says why with a Retry beside it, since the button stays off
        // until they're in.
        function loadDialogSeasons() {
            submitButton.disabled = true;
            cachedTitleCall('Titles/Seasons', 'Series', r, { Title: r.Title, Year: r.Year, ProviderIds: r.ProviderIds }).then(function (details) {
                if (!dialogLive(mine)) return;
                seasons = details;
                renderSpecials(details);
                var box = el('dialogSeasons');
                if (!box) { syncWhole(); return; }
                // A request for specials keeps what it asked for: its note and profile are what change.
                if (editing && editing.Specials && editing.Specials.length) {
                    wholeOk = true;
                    seasons = Object.assign({}, details, { CanPickSeasons: false });
                    box.textContent = str('OptionSpecialEpisode') + ': ' + describeWanted(editing);
                    syncWhole();
                    return;
                }
                var open = details.Seasons.filter(function (s) { return !s.InLibrary && (!s.Requested || ours(s)); });
                if (details.WholeShowOnly) {
                    // Only whole shows here: every season the library doesn't have, none picked.
                    wholeOk = !!editing || open.length > 0;
                    box.textContent = !wholeOk ? str('RequestsRequestNoSeasonsLeft') : details.LibraryItemId || r.LibraryItemId ? str('RequestsRequestWholeShowMissing') : str('RequestsRequestWholeShow');
                    syncWhole();
                    return;
                }
                if (!details.CanPickSeasons) {
                    // Without season picking only the whole show can be asked for, which the server refuses for a
                    // show the library already has (some of): said here, with the button left to the specials.
                    wholeOk = !(details.LibraryItemId || r.LibraryItemId);
                    box.textContent = str(wholeOk ? 'RequestsRequestWholeShow' : 'RequestsRequestMissingSeasonsUnavailable');
                    syncWhole();
                    return;
                }
                if (!open.length) { box.textContent = str('RequestsRequestNoSeasonsLeft'); seasons = Object.assign({}, details, { CanPickSeasons: false }); syncWhole(); return; }
                // A checkbox list, as the web client's. Seasons already here or asked for are ticked and fixed. Editing,
                // the request's own seasons are ticked and free, and the rest start unticked.
                box.className = S.WEB_CHECKBOX_LIST;
                box.innerHTML = details.Seasons.map(function (s) {
                    var taken = s.InLibrary || (s.Requested && !ours(s));
                    var note = s.InLibrary ? str('RequestsRequestStatusInLibrary') : taken ? str('RequestsRequestStatusRequested') : s.EpisodeCount === 1 ? WC.tr('ValueOneEpisode', '1 episode') : s.EpisodeCount ? WC.format(WC.tr('ValueEpisodeCount', '{0} episodes'), s.EpisodeCount) : '';
                    return S.webCheckbox({ 'data-season': s.Number }, str('NameSeasonNumber', s.Number), note, !editing || taken || ours(s), taken);
                }).join('') + '<div class="rq-checkboxListTools">' + S.webLinkButton({ 'data-all': '1' }, WC.tr('SelectAll', 'Select All')) + S.webLinkButton({ 'data-all': '0' }, str('RequestsButtonSelectNone')) + '</div>';
                syncSeasons();
            }).catch(function (err) {
                var box = el('dialogSeasons');
                if (box && dialogLive(mine)) setHtml(box, '<div>' + esc(err.message) + '</div>' + S.webRaisedButton('dialogSeasonsRetry', WC.tr('Retry', 'Retry')));
            });
        }
        if (series) loadDialogSeasons();

        // A show's specials, each to tick on its own, where the server lets them be requested: those already here
        // or asked for are ticked and fixed, the rest start unticked.
        function renderSpecials(details) {
            var wrap = el('dialogSpecialsWrap'), box = el('dialogSpecials'), list = details.Specials || [];
            if (!wrap || !box) return;
            if (!list.length) { wrap.classList.toggle('hide', !specialsOnly); box.textContent = str('RequestsRequestNoSpecialsLeft'); return; }
            wrap.classList.remove('hide');
            if (!list.some(function (x) { return !x.InLibrary && !x.Requested; })) { box.textContent = str('RequestsRequestNoSpecialsLeft'); return; }
            box.className = S.WEB_CHECKBOX_LIST;
            box.innerHTML = list.map(function (x) {
                var taken = x.InLibrary || x.Requested;
                var note = x.InLibrary ? str('RequestsRequestStatusInLibrary') : taken ? str('RequestsRequestStatusRequested') : x.AirDate ? longDate(x.AirDate) : '';
                return S.webCheckbox({ 'data-special': x.Number }, x.Name || str('RequestsSpecialNumber', x.Number), note, taken, taken);
            }).join('');
        }
        function pickingSeasons() { return !!(seasons && seasons.CanPickSeasons && el('dialogSeasons')); }
        function specialsOn() {
            return Array.prototype.slice.call(dialogBody().querySelectorAll('[data-special]:not(:disabled)'))
                .filter(function (c) { return c.checked; }).map(function (c) { return parseInt(c.getAttribute('data-special'), 10); });
        }
        function specialsLabel(n) { return n === 1 ? str('RequestsButtonRequestSpecial') : str('RequestsButtonRequestSpecials'); }
        // The button where seasons aren't picked: on for the whole show when that can be asked for, or for the
        // specials ticked.
        function syncWhole() {
            var sp = specialsOn().length;
            submitButton.disabled = sending || blocked || !(wholeOk || sp);
            if (!editing) submitButton.innerHTML = '<span>' + esc(!wholeOk && sp ? specialsLabel(sp) : specialsOnly ? str('RequestsButtonRequestSpecials') : str('RequestsButtonRequest')) + '</span>';
        }

        function chips() { return Array.prototype.slice.call(dialogBody().querySelectorAll('[data-season]:not(:disabled)')); }
        // The server's cap on seasons of a show, said up front and held to before sending. The server also counts
        // the requester's other requests for the show. It's the cap of whoever the request is for, so the line under
        // the seasons follows an administrator's pick of who.
        function syncSeasons() {
            var n = chips().filter(function (c) { return c.checked; }).length, all = chips().length, max = target.MaxSeasonsPerShow || 0;
            var cap = el('dialogSeasonCap'), said = max ? (max === 1 ? str('RequestsRequestSeasonCapOne') : str('RequestsRequestSeasonCap', max)) : '';
            if (cap && cap.textContent !== said) { cap.parentNode.removeChild(cap); cap = null; }
            if (said && !cap && el('dialogSeasons')) el('dialogSeasons').insertAdjacentHTML('afterend', S.webFieldDescription(said, 'dialogSeasonCap'));
            var sp = specialsOn().length;
            submitButton.disabled = sending || blocked || !(n || sp) || (max > 0 && n > max);
            if (!editing) submitButton.innerHTML = '<span>' + esc(!n ? (sp ? specialsLabel(sp) : str('RequestsButtonRequest')) : n === all ? str('RequestsButtonRequestAll') : n === 1 ? str('RequestsButtonRequestSeason') : str('RequestsButtonRequestSeasons', n)) + '</span>';
        }
        dialogBody().onchange = function (e) {
            if (e.target.closest('[data-season]')) syncSeasons();
            else if (e.target.closest('[data-special]')) { if (pickingSeasons()) syncSeasons(); else syncWhole(); }
        };
        dialogBody().onclick = function (e) {
            var a = e.target.closest('[data-all]');
            if (a) { chips().forEach(function (x) { x.checked = a.getAttribute('data-all') === '1'; }); syncSeasons(); }
            if (e.target.closest('#dialogSeasonsRetry')) { el('dialogSeasons').textContent = '\u2026'; loadDialogSeasons(); }
        };

        function submit(btn) {
            var picked = null, wantSeasons = !series || !!editing || wholeOk, specials = series && !editing && !group ? specialsOn() : [];
            if (pickingSeasons()) {
                var list = chips(), on = list.filter(function (c) { return c.checked; }).map(function (c) { return parseInt(c.getAttribute('data-season'), 10); });
                // Every season of a show the library doesn't have yet is the whole show, so new seasons come too.
                var whole = on.length === list.length && !seasons.LibraryItemId && !seasons.Seasons.some(function (s) { return s.Requested && !ours(s); });
                picked = whole ? null : on;
                wantSeasons = !!editing || on.length > 0;
            }
            if (sending) return;
            sending = true;
            btn.disabled = true;
            el('dialogError').textContent = '';
            var profileId = el('dialogProfile') ? el('dialogProfile').value : null;
            (editing ? saveRequest(r, editing, picked, el('dialogNote').value, profileId)
                : group ? group.request(el('dialogNote').value, profileId, target)
                : (wantSeasons && !seasonsSent ? sendRequest(r, picked, el('dialogNote').value, profileId, target) : Promise.resolve()).then(function () {
                    // The specials are a request of their own, sent after the seasons'.
                    seasonsSent = wantSeasons;
                    return specials.length ? sendRequest(r, null, el('dialogNote').value, profileId, target, specials) : null;
                })).then(function () {
                if (dialogLive(mine)) closeDialog();
            }, function (err) {
                sending = false;
                if (!dialogLive(mine)) { toast(err.message); return; }
                // Its seasons went through and its specials didn't: only the specials are left to send.
                if (seasonsSent && el('dialogSeasons')) { el('dialogSeasons').className = 'secondaryText'; el('dialogSeasons').textContent = str('RequestsRequestStatusRequested'); seasons = Object.assign({}, seasons, { CanPickSeasons: false }); wholeOk = false; }
                if (pickingSeasons()) syncSeasons(); else if (series && seasons) syncWhole(); else btn.disabled = false;
                el('dialogError').textContent = err.message;
            });
        }
    }

    // Sends a request for a title and shows it as requested. A details page and the cards follow.
    // forUser, when given, is the access of someone else an administrator requests it for.
    function sendRequest(r, seasons, note, profileId, forUser, specials) {
        var other = forUser && forUser.UserId !== me.UserId ? forUser : null;
        return call('/Requests' + (other ? '?userId=' + encodeURIComponent(other.UserId) : ''), 'POST', {
            Type: r.Type, Title: r.Title, ArtistName: r.ArtistName || null, Year: r.Year, Overview: r.Overview, PosterUrl: r.PosterUrl, BackdropUrl: r.BackdropUrl,
            ProviderIds: r.ProviderIds, Seasons: seasons, Specials: specials || null, Note: note || '', ProfileId: profileId || null
        }).then(requestOf).then(function (created) {
            // Specials asked for of a show that's otherwise as it was: its card and page say what they did.
            if (specials && (r.LibraryItemId || r.InArr || (r.RequestId && r.RequestId !== created.Id))) {
                toast(str(created.Status === 'Approved' ? 'RequestsToastTitleRequestedApproved' : 'RequestsToastTitleRequested', r.Title));
                return created;
            }
            r.RequestStatus = openStatus(created.Status);
            r.RequestId = created.Id;
            r.CanCancel = created.Status === 'Pending' || (me.IsAdministrator && created.Status === 'Failed');
            // Some seasons of a show requested, more of it can still be.
            if (r.Type === 'Series' && created.Seasons && created.Seasons.length) r.Partial = true;
            // What was asked for, so a cancel can be undone as it was.
            r.LastRequest = created;
            if (r.Request) r.Request = created;
            // Whose it is, as search gives it, so the viewer's own isn't offered to them to join.
            r.RequestedBy = created.UserName || (other || me).UserName;
            r.Joined = false;
            refreshTitle(r);
            toast(created.Status === 'Failed' ? str('RequestsToastRequestedRetrying')
                : other ? str('RequestsToastTitleRequestedFor', r.Title, other.UserName)
                : str(created.Status === 'Approved' ? 'RequestsToastTitleRequestedApproved' : 'RequestsToastTitleRequested', r.Title));
            return created;
        });
    }

    // A request as the server now has it, in the object the list pages already hold (when there is one), so their
    // cards show it too.
    // It's made to match the server's answer exactly: a field the answer leaves out (left empty, as the joined list
    // once the viewer leaves) goes too.
    function sameRequest(held, updated) {
        if (!(held && updated && held.Id === updated.Id)) return updated;
        Object.keys(held).forEach(function (k) { if (!(k in updated)) delete held[k]; });
        return Object.assign(held, updated);
    }

    // Saves the requester's change to their waiting request. The details page and the cards follow.
    function saveRequest(r, req, seasons, note, profileId) {
        return call(req.Id, 'POST', { Seasons: seasons, Note: note || '', ProfileId: profileId || null }).then(requestOf).then(function (changed) {
            if (r.Type === 'Series') r.Partial = !!(changed.Seasons && changed.Seasons.length) || !!r.LibraryItemId;
            r.Request = sameRequest(r.Request, changed);
            r.LastRequest = r.Request;
            refreshTitle(r);
            toast(str('RequestsToastRequestUpdated'));
            return changed;
        });
    }

    // A title with its request gone, cancelled or removed: requestable again, as far as the request went.
    function clearRequest(r) {
        // Partly requested came from this request. A show partly in the library stays partly there.
        if (!r.LibraryItemId) r.Partial = false;
        r.RequestStatus = null;
        r.RequestId = null;
        r.CanCancel = false;
        r.Request = null;
        r.LastRequest = null;
    }

    // Cancelling needs no confirmation: the toast offers to send the same request again. after, if given, runs
    // once it's gone. button is the one clicked (a card's), or the details page's.
    function cancelRequest(r, after, button) {
        var btn = button || el('cancelButton'), held = !!r.Request, known = r.Request || r.LastRequest;
        if (btn) btn.disabled = true;
        // Search results don't carry the request itself. Read on its own, it has its seasons and note.
        var find = known && known.Id === r.RequestId ? Promise.resolve(known)
            : call(r.RequestId).then(requestOf).catch(function () { return null; });
        var prior = null;
        find.then(function (found) {
            prior = found;
            return call(r.RequestId, 'DELETE');
        }).then(function () {
            if (r.Request) dropFromLists(r.Request);
            clearRequest(r);
            refreshTitle(r);
            toast(str('RequestsToastRequestCancelled'), str('ButtonUndo'), function () {
                if (!prior) { openRequestDialog(r); return; }
                if (held) r.Request = prior;
                sendRequest(r, prior.Seasons || null, prior.RequesterNote, prior.ProfileId).then(function () {
                    // Back on the Requests page, which it had left.
                    var top = topPage();
                    if (top && top.type === 'list' && top.filterKind === 'requests') { top.items = null; renderList(top); }
                }).catch(function (err) { if (held) r.Request = null; toast(err.message); });
            });
            if (after) after();
        }).catch(function (err) {
            if (btn && btn.isConnected) btn.disabled = false;
            toast(err.message);
            if (err.status === 404) reloadView();
        });
    }

    // ---------- administrators ----------

    // Approves (or retries) a request. The button that asked is disabled until it's answered, and ignored meanwhile.
    function approve(id, r, btn) {
        if (btn) { if (btn.disabled) return Promise.resolve(null); btn.disabled = true; }
        return call(id + '/Approve', 'POST').then(requestOf).then(function (updated) {
            toast(updated.Status === 'Failed' ? str('RequestsToastApprovedRetrying') : str('RequestsToastTitleApproved', updated.Title));
            if (r) applyUpdate(r, updated);
            return updated;
        }).catch(function (err) {
            if (btn) btn.disabled = false;
            toast(err.message);
            if (err.status === 404) reloadView();
            return null;
        });
    }

    // A request approved or rejected from its details page: the page and cards follow, and a request the Requests
    // page's filters no longer keep leaves it.
    function applyUpdate(r, updated) {
        if (r.Request && !keepsStatus(updated.Status)) dropFromLists(r.Request);
        r.RequestStatus = openStatus(updated.Status);
        r.CanCancel = me.IsAdministrator && (updated.Status === 'Pending' || updated.Status === 'Failed' || droppedByArr(updated));
        // The same request, so the list pages holding it see the change too.
        if (r.Request) sameRequest(r.Request, updated);
        refreshTitle(r);
    }

    // A request changed or gone since the page was drawn (the server answered 404): what's showing is looked up
    // again from the server.
    function reloadView() {
        var page = topPage();
        if (!page) {
            if (searchedQuery) { el('query').value = searchedQuery; runSearch(); } else showDiscover(true);
            return;
        }
        if (page.type === 'list') {
            if (!page.reload) return;
            page.reload();
            page.items = null;
            page.scrollY = window.scrollY;
            renderList(page);
            return;
        }
        if (page.type === 'title') {
            var fresh = pageFromHash(page.hash);
            if (!fresh) return;
            fresh.opener = page.opener;
            // Looked up afresh, not picked out of the search already run.
            searching = null;
            pageStack[depth - 1] = fresh;
            renderPage(fresh);
        }
    }

    function openDeclineDialog(id, title, r, after) {
        var mine = openDialog(str('RequestsButtonReject'), '<p>' + esc(str('RequestsRejectRequestConfirm', title)) + '</p>'
            + S.webTextareaField({ id: 'dialogReason', label: str('RequestsLabelRequestReason'), rows: 3, maxLength: 500, descriptions: [str('RequestsRequestReasonHelp')] })
            + '<div class="stolon-web-error" id="dialogError" role="alert"></div>', {
                text: str('RequestsButtonReject'), type: 'delete', action: function (btn) {
                    btn.disabled = true;
                    call(id + '/Decline', 'POST', { Reason: el('dialogReason').value }).then(requestOf).then(function (updated) {
                        if (dialogLive(mine)) closeDialog();
                        toast(str('RequestsToastTitleRejected', title));
                        if (r) applyUpdate(r, updated);
                        if (after) after(updated);
                    }).catch(function (err) {
                        if (err.status === 404) { if (dialogLive(mine)) closeDialog(); toast(err.message); reloadView(); return; }
                        if (!dialogLive(mine)) { toast(err.message); return; }
                        btn.disabled = false;
                        el('dialogError').textContent = err.message;
                    });
                }
            });
    }

    function openRemoveDialog(r) {
        // A title opened from search doesn't carry its request. It's read first, for whose it is.
        if (!r.Request) { withRequest(r, function () { openRemoveDialog(r); }); return; }
        var req = r.Request;
        // Someone else's request disappears for them too, which is said. The viewer's own needs no such warning.
        var others = req.UserId !== me.UserId && req.UserName ? ' ' + str('RequestsRemoveRequestOthers', req.UserName) : '';
        var mine = openConfirm(str('RequestsHeaderRemoveRequest'), str('RequestsRemoveRequestConfirm', r.Title) + others, {
                text: WC.tr('ButtonRemove', 'Remove'), type: 'delete', action: function (btn) {
                    btn.disabled = true;
                    call(r.RequestId, 'DELETE').then(function () {
                        dropFromLists(req);
                        // The title's page is left, but its object lives on in the pages and cards under it.
                        clearRequest(r);
                        refreshTitle(r);
                        toast(str('RequestsToastRequestRemoved'));
                        // Off the dialog's history entry and then the removed request's page.
                        if (dialogLive(mine)) closeDialog(1);
                    }).catch(function (err) {
                        if (err.status === 404) { if (dialogLive(mine)) closeDialog(); toast(err.message); reloadView(); return; }
                        if (!dialogLive(mine)) { toast(err.message); return; }
                        btn.disabled = false;
                        el('dialogError').textContent = err.message;
                    });
                }
            });
    }

    // Request from a title's card. Approve and reject straight from a card in everyone's requests. A card the
    // Requests page's filters no longer keep leaves the list. Otherwise it's updated in place.
    function quickAction(action, key, btn) {
        var entry = cards[key];
        if (!entry) return;
        if (action === 'request') { openRequestDialog(entry.item); return; }
        var req = entry.item.Request, page = topPage();
        if (!req) return;
        // Gone from what's showing: a list page just drops the card. The search's rows reload.
        var moved = function () {
            if (page && page.type === 'list') dropFromLists(req);
            else if (!page && !searchedQuery) showDiscover(true);
        };
        if (action === 'cancel') { cancelRequest(entry.item, moved, btn); return; }
        var after = function (updated) {
            if (!updated) return;
            // Still kept by the Requests page's filters, it stays, updated as a details page would be.
            if (keepsStatus(updated.Status)) { applyUpdate(entry.item, updated); return; }
            moved();
        };
        if (action === 'decline') { openDeclineDialog(req.Id, req.Title, null, after); return; }
        // Both of the card's buttons wait on the approval, and repeat clicks are ignored.
        var buttons = Array.prototype.slice.call(btn.closest('.card').querySelectorAll('[data-stolon-action]'));
        if (buttons.some(function (b) { return b.disabled; })) return;
        buttons.forEach(function (b) { b.disabled = true; });
        approve(req.Id, null, null).then(function (updated) {
            if (!updated) buttons.forEach(function (b) { b.disabled = false; });
            after(updated);
        });
    }

    // ---------- links, people rows, more like this ----------

    // The web client's external links line: IMDb, TMDb, TVDB, and MusicBrainz for an artist or album.
    function renderLinks(r) {
        var ids = r.ProviderIds || {}, links = [];
        if (ids.Imdb && /^tt\d+$/.test(ids.Imdb)) links.push({ text: 'IMDb', href: 'https://www.imdb.com/title/' + ids.Imdb });
        if (ids.Tmdb && /^\d+$/.test(ids.Tmdb)) links.push({ text: 'TMDb', href: 'https://www.themoviedb.org/' + (r.Type === 'Series' ? 'tv' : 'movie') + '/' + ids.Tmdb });
        if (ids.Tvdb && /^\d+$/.test(ids.Tvdb)) links.push({ text: 'TVDB', href: 'https://www.thetvdb.com/?tab=series&id=' + ids.Tvdb });
        if (ids.MusicBrainzArtist && /^[0-9a-f-]{36}$/.test(ids.MusicBrainzArtist)) links.push({ text: 'MusicBrainz', href: 'https://musicbrainz.org/artist/' + ids.MusicBrainzArtist });
        if (ids.MusicBrainzReleaseGroup && /^[0-9a-f-]{36}$/.test(ids.MusicBrainzReleaseGroup)) links.push({ text: 'MusicBrainz', href: 'https://musicbrainz.org/release-group/' + ids.MusicBrainzReleaseGroup });
        el('detailLinks').innerHTML = S.webExternalLinks(links);
        el('detailLinks').classList.toggle('hide', !links.length);
    }

    // Director, Writers, Studios, Genres, as the web client lists them. People open their page.
    function renderTitleRows(r, d) {
        function people(list) {
            return S.webPersonLinks(list.map(function (p) {
                var key = 'p' + (++cardSeq);
                cards[key] = { type: 'person', person: p };
                return { href: linkTo(personHash(p)), key: key, name: p.Name };
            }));
        }
        var rows = '';
        var tr = WC.tr;
        // An album's artist, as the web client's album page names it.
        var artist = r.Type === 'Album' ? r.ArtistName || (r.Request && r.Request.ArtistName) : null;
        if (artist) rows += row(tr('AlbumArtist', 'Album artist'), artist);
        if (d && d.Directors && d.Directors.length) rows += row(d.Directors.length > 1 ? tr('Directors', 'Directors') : tr('Director', 'Director'), people(d.Directors), true);
        if (d && d.Writers && d.Writers.length) rows += row(d.Writers.length > 1 ? tr('Writers', 'Writers') : tr('Writer', 'Writer'), people(d.Writers), true);
        // Names as given, blanks left out. The label singular or plural by count, as the web client's.
        var named = function (list) { return (list || []).map(function (n) { return String(n || '').trim(); }).filter(Boolean); };
        // With TMDb, each genre, studio and network opens a list of its titles. Without, they're only named.
        function browse(kind) {
            return ((d && d.Browse) || []).filter(function (b) { return b.Kind === kind; }).map(function (b) {
                var key = 'b' + (++cardSeq), spec = { browse: b.Kind, id: String(b.Id), type: r.Type, name: b.Name };
                lists[key] = browseList(spec);
                return { href: linkTo('#/search?' + toQuery(spec)), key: key, name: b.Name };
            });
        }
        var places = browse(r.Type === 'Series' ? 'Network' : 'Company');
        var studios = places.length ? places : named((d && d.Studios && d.Studios.length) ? d.Studios : (r.Studio ? [r.Studio] : []));
        var studioLabel = r.Type === 'Series' ? str(studios.length > 1 ? 'RequestsLabelNetworks' : 'RequestsLabelNetwork') : (studios.length > 1 ? tr('Studios', 'Studios') : tr('Studio', 'Studio'));
        if (studios.length) rows += places.length ? row(studioLabel, S.webListLinks(places), true) : row(studioLabel, studios.join(', '));
        var kinds = browse('Genre');
        var genres = kinds.length ? kinds : named((r.Genres && r.Genres.length) ? r.Genres : (d && d.Genres) || []);
        var genreLabel = genres.length > 1 ? tr('Genres', 'Genres') : tr('Genre', 'Genre');
        if (genres.length) rows += kinds.length ? row(genreLabel, S.webListLinks(kinds), true) : row(genreLabel, genres.join(', '));
        if (r.ReleaseDate && longDate(r.ReleaseDate)) rows += row(str(r.Type === 'Series' ? 'RequestsLabelFirstAired' : 'RequestsLabelReleased'), longDate(r.ReleaseDate));
        if (r.Language) rows += row(tr('LabelLanguage', 'Language'), languageName(r.Language));
        // A movie in a TMDb collection opens the collection's page, with the rest of it.
        if (d && d.Collection && d.Collection.Id && me.Movies) {
            var setKey = 'b' + (++cardSeq), setSpec = { collection: String(d.Collection.Id), name: d.Collection.Name };
            lists[setKey] = collectionList(setSpec);
            rows += row(tr('LabelCollection', 'Collection'), S.webListLinks([{ href: linkTo('#/search?' + toQuery(setSpec)), key: setKey, name: d.Collection.Name }]), true);
        }
        setHtml(el('detailGroup'), rows);
    }

    // A language by name, in the viewer's language: TMDb gives a code (en, pt-BR), Radarr a name already.
    function languageName(language) {
        if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language)) return language;
        try {
            var name = new Intl.DisplayNames(LOCALE ? [LOCALE] : undefined, { type: 'language' }).of(language);
            return name && name !== language ? name.charAt(0).toLocaleUpperCase(LOCALE) + name.slice(1) : language;
        } catch (e) { return language; }
    }

    // More Like This: the web client's own similar items for a library title, TMDb's recommendations for any other.
    // Asked for as the page opens (it needs nothing from the details), and drawn by loadSimilar once the details are
    // placed, so the page doesn't shift under it.
    function fetchSimilar(r) {
        var done = !r.LibraryItemId
            ? cachedTitleCall('Titles/Similar', r.Type, r, { Type: r.Type, Title: r.Title, Year: r.Year, ProviderIds: r.ProviderIds }).then(function (items) {
                var titles = ((items && items.Items) || []).map(function (i) { return i.Result; }).filter(Boolean);
                return titles.length ? function () { return cardsHtml(titles, titleCard); } : null;
            })
            : cachedTitleCall('/Items/' + r.LibraryItemId + '/Similar?limit=16&userId=' + me.UserId + '&fields=ProductionYear', r.Type, r).then(function (data) {
                return data && data.Items && data.Items.length ? function () { return cardsHtml(data.Items, jellyfinCard); } : null;
            });
        // The row is a nicety.
        return done.catch(function () { return null; });
    }
    function loadSimilar(similar, seq) {
        similar.then(function (cards) {
            if (seq !== renderSeq || !cards) return;
            setDetailRow('similarCollapsible', WC.tr('HeaderMoreLikeThis', 'More Like This'), cards());
        });
    }

    // ---------- person page ----------

    // A person's birth and death under their biography, as the web client writes them.
    function setLifeDates(d) {
        var born = d && d.BirthDate ? new Date(d.BirthDate) : null, died = d && d.DeathDate ? new Date(d.DeathDate) : null;
        var valid = function (x) { return x && !isNaN(x) && x.getFullYear() > 1800; };
        var age = function (from, to) {
            var years = to.getFullYear() - from.getFullYear();
            if (to.getMonth() < from.getMonth() || (to.getMonth() === from.getMonth() && to.getDate() < from.getDate())) years--;
            return years;
        };
        var line = function (id, text) { el(id).textContent = text || ''; el(id).classList.toggle('hide', !text); };
        var tr = WC.tr, f = WC.format, aged = function (n) { return ' ' + f(tr('AgeValue', '({0} years old)'), n); };
        line('detailBorn', valid(born) ? f(tr('BirthDateValue', 'Born: {0}'), born.toLocaleDateString(LOCALE)) + (valid(died) ? '' : aged(age(born, new Date()))) : '');
        line('detailBirthPlace', d && d.Birthplace ? f(tr('BirthPlaceValue', 'Birth place: {0}'), d.Birthplace) : '');
        line('detailDied', valid(died) ? f(tr('DeathDateValue', 'Died: {0}'), died.toLocaleDateString(LOCALE)) + (valid(born) ? aged(age(born, died)) : '') : '');
    }

    function renderPerson(p) {
        var seq = ++renderSeq;
        current = p;
        clearDetails(p.Name, p.ImageUrl, 'Person');

        // A person the library knows gets the web client's favourite button, the button its person page has (beside
        // More, whose menu has nothing here to offer).
        call('/Persons?searchTerm=' + encodeURIComponent(p.Name) + '&limit=10&enableUserData=true&userId=' + encodeURIComponent(me.UserId)).then(function (res) {
            if (seq !== renderSeq) return;
            var name = p.Name.toLowerCase();
            var match = ((res && res.Items) || []).filter(function (x) { return x && x.Id && String(x.Name || '').toLowerCase() === name; })[0];
            if (match) renderFavorite(match.Id, !!(match.UserData && match.UserData.IsFavorite));
        }).catch(function () { /* no button without the library */ });

        setChildren(S.webPlaceholderGrid(12, GRID));
        call('Persons/Details', 'POST', { Name: p.Name, TmdbId: p.TmdbId, ImageUrl: p.ImageUrl }).then(function (d) {
            if (seq !== renderSeq) return;
            if (d.ImageUrl && d.ImageUrl !== p.ImageUrl) setPoster(d.ImageUrl, p.Name, 'Person');
            setOverview(d.Overview);
            setLifeDates(d);
            if (d.TmdbId && /^\d+$/.test(d.TmdbId)) {
                el('detailLinks').innerHTML = S.webExternalLinks([{ text: 'TMDb', href: 'https://www.themoviedb.org/person/' + d.TmdbId }]);
                show('detailLinks');
            }
            // Beside the photo, as the web client lists a person's titles (itemDetails renderChildren): a heading and
            // a wrapping grid each for Movies and Shows, with what the library has first, then the best known of the
            // rest from TMDb. One left out when it has nothing.
            var grid = function (type, title) {
                var mine = (d.LibraryTitles || []).filter(function (t) { return t.Type === type; });
                var more = (d.Credits || []).filter(function (t) { return t.Type === type; }).slice(0, 24);
                var items = mine.concat(more);
                return items.length ? S.webDetailGrid(title, cardsHtml(items, titleCard)) : '';
            };
            setChildren(grid('Movie', WC.tr('Movies', 'Movies')) + grid('Series', WC.tr('Shows', 'Shows')));
        }).catch(function (err) { if (seq === renderSeq) { setOverview(''); setChildren(emptyState(str('RequestsErrorLoadPerson'), err.message)); } });
    }

    // The web client's favourite button (emby-ratingbutton): the heart, red once a favourite, titled as the web
    // client titles it. A click sets it on the server and the button follows the answer.
    function renderFavorite(itemId, isFavorite) {
        el('detailButtons').innerHTML = S.webFavoriteButton('favoriteButton', isFavorite);
        el('favoriteButton').addEventListener('click', function () {
            var btn = el('favoriteButton'), seq = renderSeq;
            btn.disabled = true;
            call('/UserFavoriteItems/' + encodeURIComponent(itemId) + '?userId=' + encodeURIComponent(me.UserId), isFavorite ? 'DELETE' : 'POST').then(function (data) {
                if (seq !== renderSeq) return;
                var focused = document.activeElement === btn;
                renderFavorite(itemId, data && typeof data.IsFavorite === 'boolean' ? data.IsFavorite : !isFavorite);
                if (focused) el('favoriteButton').focus();
            }).catch(function (err) { if (btn.isConnected) btn.disabled = false; toast(err.message); });
        });
    }

    // ---------- Requests ----------

    // The Requests page (#/requests), as a library: every request the viewer may see, by where they stand and by
    // title, filtered as its filters say. Everyone's for those who see them, otherwise their own and everyone's
    // scheduled ones.
    // A list of requests: the viewer's own (and those they joined), or for an administrator everyone else's.
    function requestsList(kind) {
        var others = kind === 'others';
        return {
            title: str(others ? 'TabRequests' : 'RequestsMyRequests'), listHash: others ? '#/requests?view=all' : '#/requests', reload: function () {}, card: requestCard, filterKind: 'requests',
            fetch: function (skip, take) {
                return call((others ? 'All?sort=status&others=true' : 'Mine?sort=status') + requestQuery() + '&startIndex=' + skip + '&limit=' + take).then(function (p) {
                    return { items: requestsOf(p).Items, total: (p && p.TotalRecordCount) || 0, next: p && p.NextStartIndex != null ? p.NextStartIndex : null, paged: true, exact: true };
                });
            }
        };
    }

    begin();

    if ('serviceWorker' in navigator && window.isSecureContext) {
        appWorker().catch(function () { });
        pushWorker().catch(function () { });
    }
})();
