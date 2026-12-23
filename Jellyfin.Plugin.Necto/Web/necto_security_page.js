// necto_security_page.js
// The script of the security page at /security, in the web client's signed in shell. It lists the sign-ins that wait
// with Approve, Deny, and Ignore, lets a device in by its Quick Connect code, and lists the viewer's own devices. An
// administrator sees every sign-in that waits. The page asks again every few seconds while it shows.

import { startWebClientShell, loadTranslations, createTranslations, webConfirm, webEmptyState, h, browserNotificationsItem, relativeText } from './configurationpage?name=necto_shared.js';
import { followSignInFrame } from './configurationpage?name=necto_invites_member.js';

// REFRESH_MS
// How often the page asks for new sign-ins while it shows. An app waits 15 seconds by default.
export var REFRESH_MS = 4000;

// DECISIONS
// Each decision on a request: its route, its button's words and web client button color, and what the toast says.
export var DECISIONS = [
    { action: 'Approve', button: 'ButtonApprove', type: 'submit', toast: 'SecurityActivityApproved' },
    { action: 'Deny', button: 'ButtonDeny', type: 'delete', toast: 'SecurityEventDenied' },
    { action: 'Ignore', button: 'ButtonIgnore', type: 'cancel', toast: 'SecurityToastIgnored' }
];

// ago
// Writes how long ago a moment was, such as 2 minutes ago.
//
// Inputs
// value [string]: The moment, as the server gives it.
// now [number]: The time now, in milliseconds.
//
// Output
// [string]: The words, or empty for no moment.
export function ago(value, now) {
    var at = Date.parse(value || '');
    return isNaN(at) ? '' : relativeText(Math.min(0, at - now)).text;
}

// deviceName
// Names a device, or says it has no name.
//
// Inputs
// device [object]: A device or a request, with its name as Name or Device.
// t [object]: The page's translations.
//
// Output
// [string]: The name.
export function deviceName(device, t) {
    return device.Name || device.Device || t.tr('SecurityUnnamedDevice');
}

// requestLine
// Writes the second line of a request's row: who signs in for an administrator, the app, the address, and when.
//
// Inputs
// request [object]: The request, as Security/Mine gives it.
// showUser [boolean]: Whether to name the account.
// now [number]: The time now, in milliseconds.
//
// Output
// [string]: The line.
export function requestLine(request, showUser, now) {
    return [showUser ? request.UserName : '', request.App, request.Address, ago(request.CreatedUtc, now)].filter(Boolean).join(' · ');
}

// deviceLine
// Writes the second line of a device's row: its app, and when it was approved or that the viewer is on it.
//
// Inputs
// device [object]: The device, as Security/Mine gives it.
// t [object]: The page's translations.
// now [number]: The time now, in milliseconds.
//
// Output
// [string]: The line.
export function deviceLine(device, t, now) {
    return [device.App, device.IsCurrent ? t.tr('SecurityLabelThisDevice') : ago(device.DecidedUtc, now)].filter(Boolean).join(' · ');
}

// leadOf
// Picks what the page says over the requests.
//
// Inputs
// mine [object]: What Security/Mine answered.
//
// Output
// [string]: The string's key.
export function leadOf(mine) {
    var waits = (mine.Requests || []).length > 0;
    if (!waits) return mine.IsCovered || mine.IsAdministrator ? 'SecurityEmptyWaiting' : 'SecurityMessageNotCovered';
    return mine.IsAdministrator ? 'SecurityHelpWaitingAdmin' : 'SecurityHelpWaiting';
}

// start
// Runs the page once the viewer is signed in.
//
// Inputs
// doc [Document]: The page.
//
// Output
// [Promise]: Resolves once the page is drawn, with a stop function that ends its refresh.
export async function start(doc) {
    // The shell starts before anything waits, so it takes this page's menu entry ahead of the template's own start. The
    // entry reads its words when the shell draws the menu, after the plugin's strings are in.
    var t = createTranslations({});
    var words = { tr: function (key) { return t.tr(key); } };
    var session = null;
    var started = startWebClientShell({
        translations: 'Necto/Translations',
        get signInMessage() { return t.tr('SecurityMessageSignIn'); },
        menuItems: browserNotificationsItem(words, function (path, init) { return session.request(path, init); }, 'security/sw.js')
    });
    followSignInFrame(doc);
    t = await loadTranslations('Necto/Translations').catch(function () { return createTranslations({}); });
    t.apply(doc.body);
    session = await started;
    if (!session) return null;
    var byId = function (id) { return doc.getElementById(id); };
    var toast = function (key) { session.toast.show(t.tr(key)); };
    var drawn = '';
    var timer = null;
    var busy = false;

    // post
    // Sends to a route as the viewer, with a body when there is one.
    var post = function (path, body) {
        return session.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    };

    // row
    // Builds a row of the web client's paper list, with an icon, a name over its line, and what it ends with.
    var row = function (icon, name, line, end, attributes) {
        return h('div', Object.assign({ class: 'listItem listItem-border' }, attributes), [
            h('span', { class: 'material-icons listItemIcon listItemIcon-transparent', 'aria-hidden': 'true', text: icon }),
            h('div', { class: 'listItemBody two-line' }, [
                h('h3', { class: 'listItemBodyText', text: name }),
                h('div', { class: 'listItemBodyText secondary', text: line })
            ])
        ].concat(end || []));
    };

    // decide
    // Sends a decision, after Deny asks first, and draws the page again.
    var decide = function (request, decision) {
        var asked = decision.action !== 'Deny' ? Promise.resolve(true) : webConfirm(t.tr('SecurityConfirmDeny'), {
            title: t.format('SecurityTitleDeny', deviceName(request, t)), confirmText: t.tr('ButtonDeny'), cancelText: t.tr('ButtonCancel'), destructive: true
        });
        return asked.then(function (yes) {
            if (!yes) return null;
            return post('Security/Requests/' + request.Id + '/' + decision.action).then(function (r) {
                toast(r.ok ? decision.toast : 'SecurityErrorDecide');
            }, function () { toast('SecurityErrorDecide'); }).then(load);
        });
    };

    // remove
    // Removes one of the viewer's devices once they agree.
    var remove = function (device) {
        return webConfirm(t.tr('SecurityConfirmRemove'), {
            title: t.format('TitleRemoveName', deviceName(device, t)), confirmText: t.tr('ButtonRemove'), cancelText: t.tr('ButtonCancel'), destructive: true
        }).then(function (yes) {
            if (!yes) return null;
            return post('Security/Mine/Devices/Remove', { DeviceId: device.Id }).then(function (r) {
                toast(r.ok ? 'SecurityToastRemoved' : 'SecurityErrorRemove');
            }, function () { toast('SecurityErrorRemove'); }).then(load);
        });
    };

    // drawRequests
    // Draws each request with its decisions, or that an administrator decides it.
    var drawRequests = function (mine, now) {
        var list = byId('requestList');
        var requests = mine.Requests || [];
        list.textContent = '';
        requests.forEach(function (request) {
            list.appendChild(row(request.IsQuickConnect ? 'pin' : 'login', deviceName(request, t), requestLine(request, mine.IsAdministrator, now), null, { 'data-request': request.Id }));
            list.appendChild(request.MayDecide
                ? h('div', { class: 'flex flex-wrap-wrap', 'data-role': 'decisions' }, DECISIONS.map(function (decision) {
                    var button = h('button', { type: 'button', is: 'emby-button', class: 'raised button-' + decision.type + ' emby-button', 'data-action': decision.action }, [h('span', { text: t.tr(decision.button) })]);
                    button.addEventListener('click', function () { decide(request, decision); });
                    return button;
                }))
                : h('div', { class: 'fieldDescription', text: t.tr('SecurityWaitingForAdministrator') }));
        });
        byId('securityLead').textContent = t.tr(leadOf(mine));
        list.hidden = !requests.length;
        byId('securityRequests').hidden = false;
    };

    // drawDevices
    // Draws the viewer's own devices, while their new devices need approval.
    var drawDevices = function (mine, now) {
        var list = byId('deviceList');
        var devices = mine.Devices || [];
        list.textContent = '';
        devices.forEach(function (device) {
            var end = [];
            if (!device.IsCurrent) {
                var label = t.format('TitleRemoveName', deviceName(device, t));
                var button = h('button', { type: 'button', is: 'paper-icon-button-light', class: 'listItemButton paper-icon-button-light', title: t.tr('ButtonRemove'), 'aria-label': label, 'data-action': 'remove' }, [
                    h('span', { class: 'material-icons', 'aria-hidden': 'true', text: 'delete' })
                ]);
                button.addEventListener('click', function () { remove(device); });
                end.push(button);
            }
            list.appendChild(row('devices', deviceName(device, t), deviceLine(device, t, now), end));
        });
        byId('deviceEmpty').innerHTML = webEmptyState(t.tr('SecurityEmptyDevices'), '');
        byId('deviceEmpty').hidden = devices.length > 0;
        list.hidden = !devices.length;
        byId('securityDevices').hidden = !mine.IsCovered;
    };

    // load
    // Reads what the page shows and draws it when it changed, so a button never moves under the pointer for nothing.
    var load = function () {
        if (busy) return Promise.resolve();
        busy = true;
        return session.request('Security/Mine').then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (mine) {
            var now = Date.now();
            // The words change as well as the answer, such as 2 minutes ago.
            var shows = JSON.stringify([mine, (mine.Requests || []).map(function (x) { return requestLine(x, true, now); })]);
            byId('securityFailed').hidden = true;
            if (shows === drawn) return;
            drawn = shows;
            drawRequests(mine, now);
            drawDevices(mine, now);
            byId('codeForm').hidden = !mine.CanEnterCode;
        }).catch(function () {
            // What is on the page stays. Only a page that never loaded says so.
            if (drawn) return;
            byId('securityFailed').innerHTML = webEmptyState(t.tr('SecurityErrorLoad'), '');
            byId('securityFailed').hidden = false;
        }).then(function () { busy = false; });
    };

    // letIn
    // Lets the device behind a code in once the viewer has seen which one it is.
    var letIn = function (code, device) {
        var name = deviceName(device, t);
        return webConfirm(t.format('SecurityConfirmCode', [name, device.App, device.Address].filter(Boolean).join(' · ')), {
            title: t.format('TitleApproveName', name), confirmText: t.tr('ButtonApprove'), cancelText: t.tr('ButtonCancel')
        }).then(function (yes) {
            if (!yes) return null;
            if (device.NeedsAdministrator) toast('SecurityToastAdministrator');
            return post('Security/QuickConnect/Approve', { Code: code }).then(function (r) {
                if (r.status === 204) toast('SecurityActivityApproved');
                else if (r.status === 403) toast('SecurityErrorBlocked');
                else if (!r.ok) toast('SecurityErrorCode');
                byId('deviceCode').value = '';
                return load();
            });
        });
    };

    byId('codeForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var code = byId('deviceCode').value.replace(/\s+/g, '');
        if (!code) return;
        byId('findDevice').disabled = true;
        post('Security/QuickConnect/Find', { Code: code }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }).then(function (device) { return letIn(code, device); }).catch(function () {
            toast('SecurityErrorCode');
        }).then(function () { byId('findDevice').disabled = false; });
    });

    // The worker keeps the page's copy for the installed app.
    if (globalThis.isSecureContext && navigator.serviceWorker) navigator.serviceWorker.register(new URL('security/sw.js', doc.baseURI).href).catch(function () { /* the page works without it */ });

    timer = setInterval(function () { if (!doc.hidden) load(); }, REFRESH_MS);
    doc.addEventListener('visibilitychange', function () { if (!doc.hidden) load(); });
    await load();
    return function () { clearInterval(timer); };
}

if (typeof document !== 'undefined' && document.getElementById('securityRequests')) {
    start(document);
}
