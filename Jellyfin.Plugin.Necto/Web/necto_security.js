// necto_security.js
// The Security tool. It counts the devices by state, lists the sign-ins that wait with Approve, Deny, and Ignore, and
// lists every user's devices with search and a state filter, where a blocked device is unblocked and an approved one
// removed. While Security is off it says so.

import * as nectoModule from './configurationpage?name=necto_shared.js';

var h = nectoModule.h;

// REFRESH_MS
// How often the tool asks for sign-ins that wait while it shows.
export var REFRESH_MS = 5000;

// DEVICE_STATES
// Each state the counts and the table show, by the name the server sends, with its string key and badge color.
export var DEVICE_STATES = {
    Waiting: { key: 'StateWaiting', color: 'orange' },
    Approved: { key: 'StateApproved', color: 'green' },
    Denied: { key: 'StateDenied', color: 'red' },
    Ignored: { key: 'StateIgnored', color: 'gray' }
};

// VERBS
// The decisions on a request, each with its button, what is asked first, and what the status line says.
var VERBS = [
    { action: 'Ignore', button: 'ButtonIgnore', kind: 'stolon-secondary', title: 'SecurityTitleIgnore', ask: 'SecurityConfirmIgnore', done: 'SecurityToastIgnored' },
    { action: 'Deny', button: 'ButtonDeny', kind: 'stolon-destructive', title: 'SecurityTitleDeny', ask: 'SecurityConfirmDenyAdmin', done: 'SecurityEventDenied' },
    { action: 'Approve', button: 'ButtonApprove', kind: 'stolon-primary', title: 'TitleApproveName', ask: 'SecurityConfirmApproveAdmin', done: 'SecurityActivityApproved' }
];

// statCards
// Turns the Stats answer into the count cards, one per state in its color.
//
// Inputs
// by [object]: The Security/Stats answer, a count by state.
// t [object]: The strings.
//
// Output
// [object[]]: The cards, each a label, a count, and a color.
export function statCards(by, t) {
    return Object.keys(DEVICE_STATES).map(function (k) {
        return { label: t.tr(DEVICE_STATES[k].key), count: (by || {})[k] || 0, color: DEVICE_STATES[k].color };
    });
}

// stateFilters
// Lists the state filter's choices, each state a device can be in.
//
// Inputs
// t [object]: The strings.
//
// Output
// [object[]]: Each choice's value and label.
export function stateFilters(t) {
    return ['Approved', 'Denied', 'Ignored'].map(function (k) { return { value: k, label: t.tr(DEVICE_STATES[k].key) }; });
}

// deviceLines
// Lists the parts of a device's second line: its user, its app, and when it was decided, or until when it is ignored.
//
// Inputs
// device [object]: The device, as Security/Devices gives it.
// t [object]: The strings.
// formatDate [function]: Writes a moment as a date and time, such as shared.formatDate.
//
// Output
// [string[]]: The parts.
export function deviceLines(device, t, formatDate) {
    var when = device.State === 'Ignored' && device.UntilUtc ? t.format('SecurityValueUntil', formatDate(device.UntilUtc)) : formatDate(device.DecidedUtc);
    return [device.UserName, device.App, when];
}

// deviceButtons
// Gives a device's one button: Unblock for a denied or ignored one, and Remove for an approved one.
//
// Inputs
// device [object]: The device.
// t [object]: The strings.
//
// Output
// [object[]]: The button.
export function deviceButtons(device, t) {
    return device.State === 'Approved'
        ? [{ action: 'remove', icon: 'delete', label: t.tr('ButtonRemove'), destructive: true }]
        : [{ action: 'unblock', icon: 'lock_open', label: t.tr('ButtonUnblock') }];
}

// default
// Wires the Security tool: the count cards, the sign-ins that wait, and the table of devices.
//
// Inputs
// view [HTMLElement]: The tool's page.
export default function (view) {
    'use strict';

    var shared = null;
    var page = null;
    var table = null;
    var waiting = '';

    // report
    // Shows a result on the page's status line.
    function report(message, isError) {
        shared.setStatus('securityStatus', message, !!isError, isError ? { timeout: 0 } : undefined);
    }

    // nameOf
    // Names a device or a request's device, or says it has no name.
    function nameOf(name) { return name || shared.t.tr('SecurityUnnamedDevice'); }

    // loadStats
    // Reads the counts and draws the cards.
    function loadStats() {
        return shared.request('Security/Stats').then(function (by) {
            shared.renderCards('securityStats', statCards(by, shared.t));
            if (table) table.setNone(!stateFilters(shared.t).some(function (s) { return by[s.value] > 0; }));
        }).catch(function () { /* the counts are a nicety */ });
    }

    // loadWaiting
    // Reads the sign-ins that wait, and draws them and the counts when they changed.
    function loadWaiting() {
        return shared.request('Security/Requests').then(function (requests) {
            var now = JSON.stringify(requests || []);
            if (now === waiting) return null;
            var first = waiting === '';
            waiting = now;
            drawWaiting(requests || []);
            return first ? null : Promise.all([loadStats(), table ? table.reload() : null]);
        });
    }

    // drawWaiting
    // Draws the sign-ins that wait in one section, each with its decisions.
    function drawWaiting(requests) {
        var t = shared.t;
        var host = view.querySelector('#securityWaiting');
        host.textContent = '';
        host.classList.toggle('stolon-hidden', !requests.length);
        if (!requests.length) return;
        var list = nectoModule.createRecordList({
            label: t.tr('SecurityTitleWaiting'),
            items: requests.map(function (request) {
                return {
                    id: request.Id,
                    title: nameOf(request.Device),
                    secondary: nectoModule.tableLine([request.UserName, request.App, request.Address, shared.formatDate(request.CreatedUtc)]),
                    aside: h('div', { class: 'stolon-button-row', 'data-request': request.Id }, VERBS.map(function (verb) {
                        var button = h('button', { type: 'button', is: 'emby-button', class: 'stolon-button ' + verb.kind, 'data-action': verb.action, text: t.tr(verb.button) });
                        button.addEventListener('click', function () { decide(request, verb); });
                        return button;
                    }))
                };
            })
        });
        host.appendChild(nectoModule.createCollapsibleSection({ title: t.tr('SecurityTitleWaiting'), icon: 'lock_clock', collapsible: false, content: list.element }).element);
    }

    // decide
    // Asks first, then approves, denies, or ignores a sign-in.
    function decide(request, verb) {
        var t = shared.t;
        return nectoModule.confirmDialog(t.format(verb.ask, request.UserName), {
            title: t.format(verb.title, nameOf(request.Device)), confirmText: t.tr(verb.button), destructive: verb.action === 'Deny'
        }).then(function (yes) {
            if (!yes) return null;
            return shared.request('Security/Requests/' + request.Id + '/' + verb.action, 'POST').then(function () {
                report(t.tr(verb.done), false);
                return loadWaiting();
            }).catch(function () { report(t.tr('SecurityErrorDecide'), true); });
        });
    }

    // forget
    // Unblocks a device, or removes an approved one after asking.
    function forget(action, device) {
        var t = shared.t;
        var asked = action !== 'remove' ? Promise.resolve(true) : nectoModule.confirmDialog(t.tr('SecurityConfirmRemove'), {
            title: t.format('TitleRemoveName', nameOf(device.Name)), confirmText: t.tr('ButtonRemove'), destructive: true
        });
        return asked.then(function (yes) {
            if (!yes) return null;
            return shared.request('Security/Devices/Forget', 'POST', { UserId: device.UserId, DeviceId: device.Id }).then(function () {
                report(t.tr(action === 'remove' ? 'SecurityToastRemoved' : 'SecurityToastUnblocked'), false);
                return Promise.all([loadStats(), table.reload()]);
            }).catch(function () { report(t.tr('SecurityErrorUpdate'), true); });
        });
    }

    // createTable
    // Builds the list of devices with its search and its state filter.
    function createTable() {
        var t = shared.t;
        table = nectoModule.createToolTable(view, shared, {
            containerId: 'securityTable',
            endpoint: 'Security/Devices',
            idKey: function (device) { return device.UserId + '/' + device.Id; },
            search: t.tr('SecuritySearchPlaceholder'),
            filters: [{ label: t.tr('HeaderStatus'), options: stateFilters(t) }],
            empty: { message: t.tr('SecurityEmpty'), filteredMessage: t.tr('SecurityEmptyMatch') },
            icon: function () { return 'devices'; },
            title: function (device) { return nameOf(device.Name); },
            lines: function (device) { return deviceLines(device, t, shared.formatDate); },
            status: function (device) { var s = DEVICE_STATES[device.State]; return { label: t.tr(s.key), color: s.color }; },
            buttons: function (device) { return deviceButtons(device, t); },
            onButton: function (action, device) { forget(action, device); },
            onReload: function () { loadStats(); }
        });
    }

    // showOff
    // Shows the feature off state while Security is off, and the counts and lists while it is on.
    function showOff(off) {
        view.querySelector('#securityOff').classList.toggle('stolon-hidden', !off);
        ['#securityStats', '#securityTable'].forEach(function (part) { view.querySelector(part).classList.toggle('stolon-hidden', off); });
        if (off) view.querySelector('#securityWaiting').classList.add('stolon-hidden');
    }

    // loadPage
    // Reads whether Security is on, then the counts, the sign-ins that wait, and the devices.
    function loadPage() {
        var timer = null;
        waiting = '';
        page.addCleanup(function () {
            clearInterval(timer);
            if (table) { table.destroy(); table = null; }
        });
        view.querySelector('#securityOff').innerHTML = shared.emptySection(shared.t.tr('SecurityMessageOff'));

        return shared.getConfig().then(function (config) {
            var on = !!(config && config.Security && config.Security.Enabled);
            showOff(!on);
            if (!on) return null;
            createTable();
            timer = setInterval(function () { if (!document.hidden) loadWaiting().catch(function () { /* the next one asks again */ }); }, REFRESH_MS);
            return Promise.all([loadWaiting(), loadStats(), table.load()]);
        }).catch(function () {
            report(shared.t.tr('SecurityErrorLoadTool'), true);
        });
    }

    var made = nectoModule.createNectoPage(view, { page: 'necto_security', load: loadPage });
    shared = made.shared;
    page = made.page;

    return { decide: decide, forget: forget, loadWaiting: loadWaiting };
}
