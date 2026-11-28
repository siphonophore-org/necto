// necto_issues.js
// The Issues tool. It counts the issues by state, lists them with search, state, type, and reporter filters, acts on
// the rows picked, and opens each in a sidecar where it is confirmed, resolved, declined, or reopened. While issues are
// off it says so.

import * as nectoModule from './configurationpage?name=necto_shared.js';

var h = nectoModule.h;

// The rows a page of the list holds, and the most reporters the filter lists.
export var PAGE_SIZE = 50;
var REPORTERS_LIMIT = 200;

// FILTERS_KEY
// Where the state, type, and reporter filters are kept for the next visit.
export var FILTERS_KEY = 'necto-issues-filters';

// ISSUE_STATES
// Each issue state by the name the server sends, with its string key and badge color.
export var ISSUE_STATES = {
    Reported: { key: 'StateReported', color: 'orange' },
    Confirmed: { key: 'StateConfirmed', color: 'red' },
    Resolved: { key: 'StateResolved', color: 'green' },
    Declined: { key: 'StateDeclined', color: 'gray' },
    Rescinded: { key: 'StateRescinded', color: 'blue' }
};

// The verbs an administrator decides an issue with, each with its button, its prompt's title, and its result.
var VERBS = {
    Confirm: { button: 'IssuesButtonConfirm', title: 'IssuesTitleConfirm', toast: 'IssuesToastConfirmed' },
    Resolve: { button: 'IssuesButtonResolve', title: 'IssuesTitleResolve', toast: 'IssuesToastResolved' },
    Decline: { button: 'ButtonDecline', title: 'IssuesTitleDecline', toast: 'IssuesToastDeclined' },
    Reopen: { button: 'IssuesButtonReopen', title: 'IssuesTitleReopen', toast: 'IssuesToastReopened' }
};

// issueTypes
// Lists what a reporter can say is wrong, in the order the issue page offers them.
//
// Inputs
// t [object]: The strings.
//
// Output
// [object[]]: Each type's value and label.
export function issueTypes(t) {
    return [
        { value: 'Video', label: t.tr('Video') }, { value: 'Audio', label: t.tr('Audio') }, { value: 'Subtitles', label: t.tr('Subtitles') },
        { value: 'Metadata', label: t.tr('LabelMetadata') }, { value: 'WontPlay', label: t.tr('IssuesTypeWontPlayShort') }, { value: 'Other', label: t.tr('Other') }
    ];
}

// typeName
// Names an issue type in the viewer's language.
//
// Inputs
// value [string]: The type, such as Audio.
// t [object]: The strings.
//
// Output
// [string]: The name, or the type itself when the page does not know it.
export function typeName(value, t) {
    return (issueTypes(t).filter(function (x) { return x.value === value; })[0] || { label: String(value || '') }).label;
}

// stateOf
// Gives an issue state's name and badge color.
//
// Inputs
// state [string]: The state.
// t [object]: The strings.
//
// Output
// [object]: label and color.
export function stateOf(state, t) {
    return ISSUE_STATES[state] ? { label: t.tr(ISSUE_STATES[state].key), color: ISSUE_STATES[state].color } : { label: String(state || ''), color: 'gray' };
}

// isOpen
// Tells whether an issue still waits on an administrator.
//
// Inputs
// issue [object]: The issue.
//
// Output
// [boolean]: True while it is reported or confirmed.
export function isOpen(issue) {
    return issue.State === 'Reported' || issue.State === 'Confirmed';
}

// stateFilters
// Lists the state filter's choices, Open first, then each state.
//
// Inputs
// t [object]: The strings.
//
// Output
// [object[]]: Each choice's value and label.
export function stateFilters(t) {
    return [{ value: 'Open', label: t.tr('StateOpen') }].concat(Object.keys(ISSUE_STATES).map(function (k) {
        return { value: k, label: t.tr(ISSUE_STATES[k].key) };
    }));
}

// statCards
// Turns the Stats answer into the count cards, one per state in its color.
//
// Inputs
// by [object]: The Issues/Stats answer, a count by state.
// t [object]: The strings.
//
// Output
// [object[]]: The cards, each a label, a count, and a color.
export function statCards(by, t) {
    by = by || {};
    return Object.keys(ISSUE_STATES).map(function (k) {
        var s = stateOf(k, t);
        return { label: s.label, count: by[k] || 0, color: s.color };
    });
}

// totalOf
// Adds up the issues in every state.
//
// Inputs
// by [object]: The Issues/Stats answer, a count by state.
//
// Output
// [number]: How many issues there are.
export function totalOf(by) {
    return Object.keys(by || {}).reduce(function (n, k) { return n + (Number(by[k]) || 0); }, 0);
}

// reporterOptions
// Turns the reporters into the reporter filter's choices, each with how many issues they reported.
//
// Inputs
// reporters [object[]]: The Issues/Reporters items.
//
// Output
// [object[]]: Each choice's value and label.
export function reporterOptions(reporters) {
    return (reporters || []).map(function (r) { return { value: r.UserId, label: r.UserName + ' (' + r.Count + ')' }; });
}

// BULK_VERBS
// The decisions the bulk bar offers, each with its button's string key and class.
export var BULK_VERBS = [['Resolve', 'IssuesButtonResolve', 'stolon-primary'], ['Confirm', 'IssuesButtonConfirm', 'stolon-secondary'], ['Decline', 'ButtonDecline', 'stolon-destructive']];

// canDecide
// Tells whether a decision applies to an issue in its state, so the bulk bar skips the rest.
//
// Inputs
// issue [object]: The issue.
// verb [string]: Confirm, Resolve, Decline, or Reopen.
//
// Output
// [boolean]: Whether the issue takes it.
export function canDecide(issue, verb) {
    return issueActions(issue).indexOf(verb) >= 0;
}

// issueActions
// Lists the decisions an issue's sidecar offers, in shelf order.
//
// Inputs
// issue [object]: The issue.
//
// Output
// [string[]]: Decline, Confirm, and Resolve for an open issue, Reopen for a closed one.
export function issueActions(issue) {
    if (!isOpen(issue)) return ['Reopen'];
    return issue.State === 'Reported' ? ['Decline', 'Confirm', 'Resolve'] : ['Decline', 'Resolve'];
}

// readFilters
// Reads the state, type, and reporter filters kept from the last visit.
//
// Inputs
// storage [object]: The browser storage, or null.
//
// Output
// [object]: state, Open unless kept, type, empty for every type, and reporter, empty for everyone.
export function readFilters(storage) {
    var kept = null;
    try { kept = JSON.parse((storage && storage.getItem(FILTERS_KEY)) || 'null'); } catch (e) { kept = null; }
    kept = kept || {};
    return {
        state: typeof kept.state === 'string' && kept.state ? kept.state : 'Open',
        type: typeof kept.type === 'string' ? kept.type : '',
        reporter: typeof kept.reporter === 'string' ? kept.reporter : ''
    };
}

// keepFilters
// Keeps the state, type, and reporter filters for the next visit.
//
// Inputs
// storage [object]: The browser storage, or null.
// filters [object]: state, type, and reporter.
export function keepFilters(storage, filters) {
    try { if (storage) storage.setItem(FILTERS_KEY, JSON.stringify({ state: filters.state || 'Open', type: filters.type || '', reporter: filters.reporter || '' })); } catch (e) { /* kept for this visit only */ }
}

// titleOf
// Says what an issue is about, as the server does: the show with S1E2 for an episode, the name and year for a movie.
//
// Inputs
// issue [object]: The issue.
// t [object]: The strings.
//
// Output
// [string]: The title.
export function titleOf(issue, t) {
    if (issue.ItemType === 'Episode' && issue.SeriesName && issue.SeasonNumber != null && issue.EpisodeNumber != null) {
        return t.format('IssuesEpisodeTitleFormat', issue.SeriesName, issue.SeasonNumber, issue.EpisodeNumber);
    }
    var title = String(issue.Title || '');
    var suffix = issue.Year ? ' (' + issue.Year + ')' : '';
    return title + (suffix && (issue.ItemType === 'Movie' || issue.ItemType === 'MusicVideo') && title.slice(-suffix.length) !== suffix ? suffix : '');
}

// typesOf
// Lists what the reporters say is wrong, each type once.
//
// Inputs
// issue [object]: The issue.
// t [object]: The strings.
//
// Output
// [string]: The types, joined.
export function typesOf(issue, t) {
    return (issue.Reporters || []).map(function (r) { return r.Type; }).filter(function (x, i, all) { return all.indexOf(x) === i; })
        .map(function (x) { return typeName(x, t); }).join(', ');
}

// reportersLine
// Writes who reported an issue and when it last changed.
//
// Inputs
// issue [object]: The issue.
// t [object]: The strings.
//
// Output
// [string]: The line.
export function reportersLine(issue, t) {
    var names = (issue.Reporters || []).map(function (r) { return r.UserName; }).join(', ');
    return [names, t.format('IssuesValueUpdatedOn', when(issue.UpdatedUtc))].filter(Boolean).join(' · ');
}

// subline
// Writes the line under an issue's title, an episode's own name and the reporters' types.
//
// Inputs
// issue [object]: The issue.
// t [object]: The strings.
//
// Output
// [string]: The line.
export function subline(issue, t) {
    return [issue.ItemType === 'Episode' ? issue.Title : '', typesOf(issue, t)].filter(Boolean).join(' · ');
}

// when
// Writes a moment as a date and a time of day.
//
// Inputs
// iso [string]: The moment.
//
// Output
// [string]: The date and time, or empty when it does not read.
function when(iso) {
    var d = new Date(iso);
    return !iso || isNaN(d) ? '' : d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

// DECISIONS
// How each decision reads in an issue's notes, as a request's approval does: its words, its icon, and its color.
var DECISIONS = {
    Confirm: { key: 'IssuesNoteConfirmed', icon: 'report', status: 'red' },
    Resolve: { key: 'IssuesNoteResolved', icon: 'check', status: 'green' },
    Decline: { key: 'IssuesNoteDeclined', icon: 'block', status: 'gray' },
    Reopen: { key: 'IssuesNoteReopened', icon: 'replay', status: 'orange' }
};
var ACTION_NAMES = ['Confirm', 'Resolve', 'Decline', 'Reopen'];

// noteItems
// Turns an issue's notes into timeline entries in the order they were written, each with its writer and time, and the
// writer's picture in its marker, or a person for a writer without one. A note that came with a decision reads as
// the decision, such as JPKribs confirmed the issue, with the note's words under it.
//
// Inputs
// notes [object[]]: The notes, as UserId, User, Text, Time, and Action.
// tags [object]: Each user's picture tag by compact id, or null while they are not read. [optional]
// t [object]: The strings, for the decisions. [optional]
//
// Output
// [object[]]: The entries.
export function noteItems(notes, tags, t) {
    return (notes || []).map(function (n) {
        var action = typeof n.Action === 'number' ? ACTION_NAMES[n.Action] : n.Action;
        var decision = t && action ? DECISIONS[action] : null;
        if (decision) {
            return { title: t.format(decision.key, n.User || ''), time: when(n.Time), datetime: n.Time || undefined, body: n.Text || '', icon: decision.icon, status: decision.status };
        }
        return nectoModule.withAvatar({ title: n.User || '', time: when(n.Time), datetime: n.Time || undefined, body: n.Text || '' }, n.UserId, n.User, tags);
    });
}

// reportItems
// Turns an issue's reporters and notes into one timeline, in the order things happened. Each reporter shows once, with
// their picture, when they reported and what they said is wrong, and their own note as its body. The managers'
// notes and decisions follow as noteItems words them.
//
// Inputs
// issue [object]: The issue, with its Reporters and Notes.
// tags [object]: Each user's picture tag by compact id, or null while they are not read. [optional]
// t [object]: The strings.
//
// Output
// [object[]]: The entries.
export function reportItems(issue, tags, t) {
    var notes = issue.Notes || [];
    var own = function (n, r) {
        if (n.Admin || n.Action != null) return false;
        var id = function (x) { return String(x).replace(/-/g, '').toLowerCase(); };
        return n.UserId && r.UserId ? id(n.UserId) === id(r.UserId) : n.User === r.UserName;
    };
    var used = [];
    var entries = (issue.Reporters || []).map(function (r) {
        var time = r.ReportedUtc || issue.CreatedUtc;
        var note = notes.filter(function (n) { return own(n, r); })[0];
        if (note) used.push(note);
        var item = nectoModule.withAvatar({ title: r.UserName || '', time: t.format('IssuesValueReportedOn', when(time), typeName(r.Type, t)), datetime: time || undefined, body: note ? note.Text || '' : '' }, r.UserId, r.UserName, tags);
        return { at: time, item: item };
    });
    var rest = notes.filter(function (n) { return used.indexOf(n) < 0; });
    noteItems(rest, tags, t).forEach(function (item, i) { entries.push({ at: rest[i].Time, item: item }); });
    var stamp = function (iso) { var d = new Date(iso); return isNaN(d) ? 0 : d.getTime(); };
    return entries.map(function (e, i) { return { e: e, i: i }; })
        .sort(function (a, b) { return (stamp(a.e.at) - stamp(b.e.at)) || (a.i - b.i); })
        .map(function (x) { return x.e.item; });
}

// detailItems
// Lists an issue's details for its sidecar: its file. Who reported it and who decided it are in its Reported by
// section.
//
// Inputs
// issue [object]: The issue.
// t [object]: The strings.
//
// Output
// [object[]]: The label and value pairs.
export function detailItems(issue, t) {
    return [
        issue.Path ? { label: t.tr('File'), value: { text: issue.Path, mono: true } } : null
    ].filter(Boolean);
}

// bulkResultText
// Words what a bulk decision did, a sentence for each outcome.
//
// Inputs
// done [number]: How many it decided.
// failed [number]: How many the server refused.
// skipped [number]: How many did not take the decision in their state.
// t [object]: The strings.
//
// Output
// [object]: text, the sentences, and isError, true when some failed.
export function bulkResultText(done, failed, skipped, t) {
    var text = [t.plural(done, 'IssuesBulkDoneOne', 'IssuesBulkDoneMany')];
    if (failed) text.push(t.plural(failed, 'IssuesBulkFailedOne', 'IssuesBulkFailedMany'));
    if (skipped) text.push(t.plural(skipped, 'IssuesBulkSkippedOne', 'IssuesBulkSkippedMany'));
    return { text: text.join(' '), isError: !!failed };
}

export default function (view) {
    'use strict';

    var shared = null;
    var page = null;
    var table = null;
    // Whether no one has reported an issue at all, so the table says No issues yet whatever its filter.
    var none = false;
    var filters = { state: 'Open', type: '', reporter: '' };
    var reporters = [];
    var tableReporters = null;
    var imageTags = null;

    // storage
    // Gives the browser storage, or null where the browser refuses it.
    function storage() {
        try { return globalThis.localStorage || null; } catch (e) { return null; }
    }

    // posterOf
    // Gives the address of an issue's poster: an episode's show's, else its own.
    function posterOf(issue) {
        return ApiClient.getUrl('Items/' + (issue.SeriesId || issue.ItemId) + '/Images/Primary', { fillHeight: 240, quality: 90 });
    }

    // stateBadges
    // Gives a row's state badge.
    function stateBadges(issue) {
        var s = stateOf(issue.State, shared.t);
        return { label: s.label, color: s.color };
    }

    // report
    // Shows a result on the page's status line.
    function report(message, isError) {
        shared.setStatus('issuesStatus', message, !!isError, isError ? { timeout: 0 } : undefined);
    }

    // loadStats
    // Reads the counts and draws the cards.
    function loadStats() {
        return shared.request('Issues/Stats').then(function (by) {
            shared.renderCards('issueStats', statCards(by, shared.t));
            none = !totalOf(by);
            if (table) table.setNone(none);
        }).catch(function () { /* the counts are a nicety */ });
    }

    // loadReporters
    // Reads everyone who reported issues, for the reporter filter, and drops a kept reporter who has none left.
    function loadReporters() {
        return shared.request('Issues/Reporters?limit=' + REPORTERS_LIMIT).then(function (answer) {
            reporters = (answer && answer.Items) || [];
            var kept = filters.reporter && reporters.some(function (r) { return r.UserId === filters.reporter; }) ? filters.reporter : '';
            if (kept !== filters.reporter) { filters.reporter = kept; keepFilters(storage(), filters); }
        }).catch(function () { /* the filter keeps its last list */ });
    }

    // createTable
    // Builds the list with its search, its state, type, and reporter filters, and its bulk actions.
    function createTable() {
        var t = shared.t;
        tableReporters = JSON.stringify(reporterOptions(reporters));
        table = nectoModule.createToolTable(view, shared, {
            containerId: 'issuesTable',
            endpoint: 'Issues/All',
            search: t.tr('IssuesSearchPlaceholder'),
            filters: [
                { label: t.tr('HeaderStatus'), options: stateFilters(t), initialValue: filters.state, onChange: function (value) { filters.state = value; keepFilters(storage(), filters); } },
                { name: 'type', label: t.tr('IssuesLabelType'), options: issueTypes(t), initialValue: filters.type, onChange: function (value) { filters.type = value; keepFilters(storage(), filters); } },
                { name: 'user', label: t.tr('IssuesLabelReporter'), options: reporterOptions(reporters), initialValue: filters.reporter, onChange: function (value) { filters.reporter = value; keepFilters(storage(), filters); } }
            ],
            pageSize: PAGE_SIZE,
            empty: { message: t.tr('IssuesEmpty'), filteredMessage: t.tr('IssuesEmptyMatch') },
            image: posterOf,
            imageShape: 'portrait',
            title: function (issue) { return titleOf(issue, t); },
            lines: function (issue) { return [subline(issue, t), reportersLine(issue, t), issue.FileChanged ? t.tr('IssuesLabelFileChanged') : '']; },
            status: stateBadges,
            bulk: BULK_VERBS.map(function (b) { return { verb: b[0], text: t.tr(b[1]), variant: b[2].replace('stolon-', '') }; }),
            onBulk: function (verb) { bulk(verb); },
            onRowClick: function (issue) { showIssue(issue); }
        });
    }

    // destroyTable
    // Takes the list down when the page hides.
    function destroyTable() {
        if (table) { table.destroy(); table = null; }
    }

    // reload
    // Reads the counts, the reporters, and the list again from the top, building the list the first time.
    function reload() {
        nectoModule.usersImageTags().then(function (tags) { imageTags = tags; });
        loadStats();
        return loadReporters().then(function () {
            if (!table) { createTable(); table.setNone(none); return table.load(); }
            var key = JSON.stringify(reporterOptions(reporters));
            if (key !== tableReporters) { tableReporters = key; table.setFilterOptions(reporterOptions(reporters), 'user'); }
            return table.reload();
        });
    }

    // askNote
    // Asks for the note the reporters see with a decision, which may be left blank.
    function askNote(title, verb) {
        var t = shared.t;
        return nectoModule.promptSidecar([{ name: 'Note', label: t.tr('IssuesLabelNoteShown'), type: 'textarea' }], { title: title, submitText: t.tr(VERBS[verb].button) });
    }

    // act
    // Confirms, resolves, declines, or reopens an issue, asking first for the note its reporters see.
    //
    // Inputs
    // issue [object]: The issue.
    // verb [string]: Confirm, Resolve, Decline, or Reopen.
    // close [function]: Closes the issue's sidecar once done.
    // status [HTMLElement]: Where the sidecar says what went wrong.
    function act(issue, verb, close, status) {
        var t = shared.t;
        return askNote(t.format(VERBS[verb].title, titleOf(issue, t)), verb).then(function (values) {
            if (!values) return null;
            return shared.request('Issues/' + issue.Id + '/' + verb, 'POST', { Note: values.Note || '' }).then(function () {
                close();
                report(t.tr(VERBS[verb].toast), false);
                reload();
            });
        }).catch(function (err) {
            return shared.errorText(err, t.tr('IssuesErrorUpdate')).then(function (text) { shared.setStatus(status, text, true, { timeout: 0 }); });
        });
    }

    // bulk
    // Confirms, resolves, or declines every row picked that takes it, with one note, and says how many it decided.
    function bulk(verb) {
        var t = shared.t;
        var picked = table ? table.getSelectedItems() : [];
        if (!picked.length) return Promise.resolve();
        var fits = picked.filter(function (issue) { return canDecide(issue, verb); });
        var title = t.plural(picked.length, 'IssuesHeaderBulkOne', 'IssuesHeaderBulkMany', t.tr(VERBS[verb].button));
        return askNote(title, verb).then(function (values) {
            if (!values) return null;
            report(t.tr('TextWorking'), false);
            var done = 0;
            var failedCount = 0;
            return fits.reduce(function (chain, issue) {
                return chain.then(function () {
                    return shared.request('Issues/' + issue.Id + '/' + verb, 'POST', { Note: values.Note || '' })
                        .then(function () { done += 1; }, function () { failedCount += 1; });
                });
            }, Promise.resolve()).then(function () {
                var said = bulkResultText(done, failedCount, picked.length - fits.length, t);
                report(said.text, said.isError);
                return reload();
            });
        });
    }

    // showIssue
    // Opens an issue in a sidecar: its poster and title, a notice when its file changed, its Details section, and its
    // Reported by section with each reporter once and the notes and decisions. Radarr's or Sonarr's page for it is linked once found.
    function showIssue(issue) {
        var t = shared.t;
        var s = stateOf(issue.State, t);
        var card = nectoModule.createMediaCard({
            layout: 'row',
            shape: 'portrait',
            image: posterOf(issue),
            title: titleOf(issue, t),
            subtitle: subline(issue, t),
            badges: issue.FileChanged ? [{ label: t.tr('IssuesLabelFileChanged'), color: 'orange' }] : []
        });
        var items = detailItems(issue, t);
        var details = nectoModule.createDefinitionList({ items: items });
        // The file and the Arr link sit in Details, led by its tile, and the section shows once it has anything.
        var detailPart = nectoModule.createCollapsibleSection({
            title: t.tr('LabelDetails'), icon: 'info', collapsible: false,
            content: h('div', { class: 'stolon-stack', 'data-role': 'details' }, [details.element])
        });
        detailPart.element.classList.toggle('stolon-hidden', !items.length);
        // Each reporter once, with their own note, then the managers' notes and decisions, in the order they happened.
        var notes = nectoModule.createTimeline({ items: reportItems(issue, imageTags, t) });
        var reporters = nectoModule.createCollapsibleSection({
            title: t.tr('IssuesLabelReportedBy'), icon: 'person', collapsible: false,
            content: h('div', { class: 'stolon-stack', 'data-role': 'reporters' }, [notes.element])
        });
        var status = h('div', { class: 'stolon-status-text', role: 'alert', 'data-role': 'status' });
        var body = h('div', { class: 'stolon-stack', 'data-role': 'issue-detail' }, [
            card.element,
            issue.FileChanged ? h('div', { class: 'stolon-warn', text: t.tr('IssuesHelpFileChanged') }) : null,
            detailPart.element,
            reporters.element,
            status
        ]);
        var buttons = [];
        if (issue.ItemId) buttons.push({ text: t.tr('ButtonOpenInLibrary'), className: 'stolon-button stolon-secondary', action: function (close) { close(); Dashboard.navigate('details?id=' + issue.ItemId); } });
        issueActions(issue).forEach(function (verb) {
            var kind = verb === 'Decline' ? 'stolon-destructive' : verb === 'Confirm' ? 'stolon-secondary' : 'stolon-primary';
            var button = { text: t.tr(VERBS[verb].button), className: 'stolon-button ' + kind, action: function (close) { act(issue, verb, close, status); } };
            if (verb === 'Decline') buttons.unshift(button);
            else buttons.push(button);
        });
        var sidecar = nectoModule.openSidecar({
            page: page,
            size: 'large',
            title: titleOf(issue, t),
            badge: { label: s.label, color: s.color },
            body: body,
            buttons: buttons,
            onClose: function () { card.destroy(); details.destroy(); notes.destroy(); }
        });

        shared.request('Issues/' + issue.Id + '/ArrLink').then(function (link) {
            if (!link || !link.Url || !sidecar.isOpen()) return;
            details.setItems(items.concat([{ label: link.Server, value: { text: t.format('ButtonOpenIn', link.Server), link: link.Url } }]));
            detailPart.element.classList.remove('stolon-hidden');
        }).catch(function () { /* no link, then */ });
        return sidecar;
    }

    // showOff
    // Shows the feature off state while issues are off, and the counts and list while they are on.
    function showOff(off) {
        view.querySelector('#issuesOff').classList.toggle('stolon-hidden', !off);
        view.querySelector('#issueStats').classList.toggle('stolon-hidden', off);
        view.querySelector('#issuesTable').classList.toggle('stolon-hidden', off);
    }

    // loadPage
    // Reads whether issues are on, then the counts and the list on the kept filters.
    function loadPage() {
        filters = readFilters(storage());
        page.addCleanup(destroyTable);
        view.querySelector('#issuesOff').innerHTML = shared.emptySection(shared.t.tr('IssuesMessageOff'));

        return shared.getConfig().then(function (config) {
            var on = !!(config && config.Issues && config.Issues.Enabled);
            showOff(!on);
            if (on) return reload();
            return null;
        }).catch(function () {
            report(shared.t.tr('IssuesErrorLoad'), true);
        });
    }

    var made = nectoModule.createNectoPage(view, { page: 'necto_issues', load: loadPage });
    shared = made.shared;
    page = made.page;

    return { reload: function () { return reload(); }, showIssue: function (issue) { return showIssue(issue); }, bulk: function (verb) { return bulk(verb); } };
}
