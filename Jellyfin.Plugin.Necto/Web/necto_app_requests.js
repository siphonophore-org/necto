// necto_app_requests.js
// The Requests block: finding something the server does not have, asking for it, and following what was asked for. It uses Necto's own Requests tool and its rules.

import { HttpError, PREVIEW, ROOT, appear, ask, h, icon, server, session, sheet, t, toast } from './core.js?v={{VERSION}}';
import { appButton } from './buttons.js?v={{VERSION}}';
import { blank, failed, setOffline, waiting } from './items.js?v={{VERSION}}';
import { frame } from './poster.js?v={{VERSION}}';

const MOST_FOUND = 40;
const MOST_MINE = 30;

const STATES = { Pending: 'Pending', Approved: 'Approved', Declined: 'Rejected', Available: 'InLibrary', Failed: 'Retrying', PartiallyAvailable: 'PartlyInLibrary' };

// posterOf
// Finds a title's poster. TMDb's come through the server, which keeps them, so a phone never asks TMDb.
function posterOf(url) {
    const [, size, file] = /^https:\/\/image\.tmdb\.org\/t\/p\/(\w+)\/([\w.-]+)$/.exec(url || '') || [];
    return size ? ROOT + 'requests/img/' + size + '/' + file : /^https:\/\//.test(url || '') ? url : null;
}

// stateText
// Says where a title stands, or nothing when it can be requested.
function stateText(title) {
    if (title.Blocked) return t('Blocked');
    if (title.RequestStatus && title.RequestStatus !== 'Available') return t(STATES[title.RequestStatus]);
    if (title.LibraryItemId) return t(title.Partial ? 'PartlyInLibrary' : 'InLibrary');
    return '';
}

// titleArt
// A title's poster, or its name on its own colors.
function titleArt(title) {
    return frame(h('div', { className: 'art ' + (title.Type === 'Album' || title.Type === 'Music' ? 'square' : 'poster') }), { Id: title.Title + title.Year, Name: title.Title }, posterOf(title.PosterUrl), { words: title.Title, keep: false });
}

// titleCard
// A title that was found, which opens its request.
function titleCard(title, open) {
    const state = stateText(title);
    return h('button', { type: 'button', className: 'item title', onclick: () => open(title) }, titleArt(title),
        h('b', {}, title.Title), h('span', { className: 'quiet' }, [title.Year, state].filter(Boolean).join(' · ')));
}

// openTitle
// What a title is, and the button that requests it, with the seasons to pick for a show.
//
// Inputs
// title [object]: The title, as a search finds it.
// done [function]: Runs after a request was made or removed.
function openTitle(title, done) {
    sheet(title.Title, close => {
        const state = stateText(title);
        const status = h('p', { className: 'quiet small' }, [title.Year, ...(title.Genres || []).slice(0, 3)].filter(Boolean).join(' · '));
        const seasons = h('div', { className: 'seasons' });
        const actions = h('div', { className: 'answers' });
        const requested = title.RequestId && title.RequestStatus && title.RequestStatus !== 'Available';
        const open = !title.Blocked && !requested && (!title.LibraryItemId || title.Partial);
        let picks = null;

        async function send() {
            const picked = picks && picks.filter(pick => pick.input.checked).map(pick => pick.number);
            if (picks && !picked.length) {
                toast(t('PickSeason'));
                return;
            }
            button.disabled = true;
            try {
                // Every season that is left is the whole show, so seasons still to come are included.
                const whole = !picks || (picked.length === picks.length && !title.LibraryItemId);
                await server.own('Requests', { method: 'POST', data: {
                    Type: title.Type, Title: title.Title, ArtistName: title.ArtistName || null, Year: title.Year, Overview: title.Overview, PosterUrl: title.PosterUrl, BackdropUrl: title.BackdropUrl,
                    ProviderIds: title.ProviderIds, Seasons: whole ? null : picked, Note: ''
                } });
                close();
                toast(t('RequestSent', title.Title));
                done();
            } catch (error) {
                button.disabled = false;
                if (session) toast(error instanceof HttpError && !error.message.startsWith('HTTP') ? error.message : t('RequestFailed'));
            }
        }

        async function cancel() {
            if (!await ask(t('AskFirst', t('CancelRequest')), title.Title, t('CancelRequest'))) return;
            try {
                await server.own('Requests/' + title.RequestId, { method: 'DELETE' });
                close();
                done();
            } catch {
                if (session) toast(t('SaveFailed'));
            }
        }

        const button = h('button', { type: 'button', className: 'button primary', onclick: send }, icon('done'), h('span', {}, t('Request')));
        if (open) actions.append(button);
        if (requested && title.CanCancel) actions.append(h('button', { type: 'button', className: 'button destructive', onclick: cancel }, t('CancelRequest')));
        if (title.LibraryItemId) {
            const details = appButton('Details', 'info', t('Details'), '#/item/' + title.LibraryItemId);
            details.addEventListener('click', close);
            actions.append(details);
        }

        if (open && title.Type === 'Series') {
            button.disabled = true;
            server.own('Requests/Titles/Seasons', { method: 'POST', data: { Title: title.Title, Year: title.Year, ProviderIds: title.ProviderIds } }).then(found => {
                const left = found.Seasons.filter(season => !season.InLibrary && !season.Requested && season.Number > 0);
                button.disabled = !left.length && found.Seasons.length > 0;
                if (!found.CanPickSeasons || !left.length) return;
                picks = left.map(season => ({ number: season.Number, input: h('input', { type: 'checkbox', checked: true }), name: season.Name || t('SeasonNumber', season.Number) }));
                seasons.replaceChildren(...picks.map(pick => h('label', {}, pick.input, h('span', {}, pick.name))));
                appear(seasons);
            }).catch(() => { button.disabled = false; });
        }

        return h('div', { className: 'request' },
            h('div', { className: 'summary' }, titleArt(title), h('div', {}, status, state && h('p', {}, h('b', {}, state)), title.Overview && h('p', { className: 'quiet small' }, title.Overview))),
            seasons, actions.childElementCount > 0 && actions);
    });
}

// drawRequests
// A search over what can be requested, with suggestions until something is typed, and the viewer's own requests. It hides for someone who may not request.
export function drawRequests(block) {
    const finds = block.Requests !== 'Mine';
    const lists = block.Requests !== 'Search';
    const results = h('div', {});
    const mine = h('div', {});
    const problem = h('div', { className: 'problem' });
    const head = block.Title && h('div', { className: 'head' }, h('h2', {}, block.Title));
    let suggested = null;
    let turn = 0;
    let timer = 0;
    const input = finds && h('input', {
        className: 'field', type: 'search', placeholder: t('FindToRequest'), 'aria-label': t('FindToRequest'), enterKeyHint: 'search', autocomplete: 'off',
        oninput: () => { clearTimeout(timer); timer = setTimeout(search, 400); },
        onkeydown: event => event.key === 'Enter' && input.blur()
    });
    const element = h('section', { className: 'block requests', hidden: true }, head, input, results, mine, problem);
    const made = { element, refresh, state: 'waiting', error: null };
    const open = title => openTitle(title, refresh);
    const row = (name, titles) => h('div', { className: 'shelf' }, h('div', { className: 'head' }, h('h2', {}, name)), h('div', { className: 'row poster' }, titles.map(title => titleCard(title, open))));

    async function search() {
        const mineNow = ++turn;
        const term = input.value.trim();
        if (term.length < 2) {
            results.replaceChildren(...(suggested || []).filter(shelf => shelf.Items.length).map(shelf => row(shelf.Title, shelf.Items.map(item => item.Result))));
            mine.hidden = false;
            problem.replaceChildren();
            return;
        }
        mine.hidden = true;
        results.replaceChildren(h('div', { className: 'grid poster found' }, waiting(6, true)));
        problem.replaceChildren();
        try {
            const { Items } = await server.own('Requests/Search', { params: { searchTerm: term, limit: MOST_FOUND } });
            if (mineNow !== turn) return;
            results.replaceChildren(h('div', { className: 'grid poster found' }, Items.map(item => titleCard(item.Result, open))));
            appear(results);
            if (!Items.length) problem.replaceChildren(blank('nothing', t('NothingMatchesTerm', term), t('SearchAgainHint')));
        } catch (error) {
            if (mineNow !== turn || !session) return;
            results.replaceChildren();
            problem.replaceChildren(failed(error, search));
        }
    }

    async function readMine() {
        const { Items } = await server.own('Requests/Mine', { params: { limit: MOST_MINE } });
        const titles = Items.map(item => item.Request).filter(Boolean);
        if (titles.length) {
            mine.replaceChildren(h('div', { className: 'shelf' }, finds && h('div', { className: 'head' }, h('h2', {}, t('MyRequests'))), h('div', { className: 'asked' }, titles.map(request => {
                const title = { ...request, RequestId: request.Id, RequestStatus: request.Status, CanCancel: request.Status === 'Pending' };
                return h('button', { type: 'button', onclick: () => open(title) }, titleArt(title),
                    h('div', { className: 'text' }, h('b', {}, title.Title), h('span', { className: 'quiet small' }, [title.Year, stateText({ ...title, RequestStatus: request.Status === 'Available' ? null : request.Status, LibraryItemId: request.Status === 'Available' || title.LibraryItemId })].filter(Boolean).join(' · ')),
                        request.Progress > 0 && request.Status !== 'Available' && progress(request.Progress)));
            }))));
        } else mine.replaceChildren(...finds ? [] : [blank('list', t('NoRequests'))]);
    }

    async function refresh() {
        try {
            const me = await server.own('Requests/Me');
            const may = me.RequestsEnabled && me.CanRequest;
            element.hidden = !may && !PREVIEW;
            // The preview says why there is nothing to request.
            made.state = may || PREVIEW ? 'shown' : 'empty';
            if (!may) {
                problem.replaceChildren(blank('nothing', t('RequestsOff')));
                return;
            }
            const first = suggested === null;
            const [shelves] = await Promise.all([finds && first ? server.own('Requests/Discover').catch(() => []) : suggested, lists && readMine()]);
            suggested = shelves || [];
            if (finds) await search();
            else problem.replaceChildren();
            if (first) appear(element);
        } catch (error) {
            if (!session) return;
            // The account is not let in to requests at all.
            if (error instanceof HttpError && (error.status === 403 || error.status === 404)) {
                made.state = PREVIEW ? 'shown' : 'empty';
                element.hidden = !PREVIEW;
                problem.replaceChildren(blank('nothing', t('RequestsOff')));
                return;
            }
            if (!(error instanceof HttpError)) setOffline(true);
            if (suggested) return;
            element.hidden = false;
            made.state = 'failed';
            made.error = error;
            problem.replaceChildren(failed(error, refresh));
        }
    }
    return made;
}

// progress
// How far a request's download is, from 0 to 100.
function progress(percent) {
    const fill = h('i');
    fill.style.width = Math.min(Math.max(percent, 0), 100) + '%';
    return h('div', { className: 'bar' }, fill);
}

