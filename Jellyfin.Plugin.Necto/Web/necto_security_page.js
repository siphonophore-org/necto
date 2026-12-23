// necto_security_page.js
// The script of the security page at /security, in the web client's signed in shell. It lets a member's
// device in by its Quick Connect code, lists the sign-ins the member may decide with Approve, Deny, and Ignore, then their
// approved and their blocked devices. An administrator sees every user's sign-ins and nothing else. The page asks again every few seconds while it shows.

import { startWebClientShell, loadTranslations, createTranslations, webConfirm, openWebDialog, webEmptyState, h, browserNotificationsItem, relativeText } from './configurationpage?name=necto_shared.js';
import { followSignInFrame } from './configurationpage?name=necto_invites_member.js';

// REFRESH_MS
// How often the page asks for new sign-ins while it shows. An app waits 15 seconds by default.
export var REFRESH_MS = 4000;

// DECISIONS
// Each decision on a request: its route, its icon and words, what is asked first of a member and of an administrator,
// and what the toast says.
export var DECISIONS = {
    Approve: { action: 'Approve', icon: 'check', label: 'ButtonApprove', title: 'TitleApproveName', ask: 'SecurityConfirmApprove', askAdmin: 'SecurityConfirmApproveAdmin', toast: 'SecurityActivityApproved' },
    Deny: { action: 'Deny', icon: 'close', label: 'ButtonDeny', title: 'SecurityTitleDeny', ask: 'SecurityConfirmDeny', askAdmin: 'SecurityConfirmDenyAdmin', toast: 'SecurityEventDenied' },
    Ignore: { action: 'Ignore', icon: 'schedule', label: 'ButtonIgnore', title: 'SecurityTitleIgnore', ask: 'SecurityConfirmIgnore', askAdmin: 'SecurityConfirmIgnore', toast: 'SecurityToastIgnored' }
};

// SECTIONS
// The element of each part sectionsOf names.
var SECTIONS = { code: 'codeForm', requests: 'securityRequests', devices: 'securityDevices', blocked: 'securityBlocked', notCovered: 'securityNotCovered' };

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

// sectionsOf
// Works out which sections a viewer sees.
//
// Inputs
// mine [object]: What Security/Mine answered.
//
// Output
// [object]: code, requests, devices, blocked, and notCovered, each whether that part shows.
export function sectionsOf(mine) {
    var waits = (mine.Requests || []).length > 0;
    var member = !mine.IsAdministrator && !!mine.IsCovered;
    return {
        code: member && !!mine.CanEnterCode,
        requests: waits || !!mine.IsAdministrator,
        devices: member,
        blocked: member && (mine.Blocked || []).length > 0,
        notCovered: !waits && !member && !mine.IsAdministrator
    };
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
    // Asks first, then sends a decision and draws the page again.
    var decide = function (request, decision, isAdministrator) {
        return webConfirm(t.format(isAdministrator ? decision.askAdmin : decision.ask, request.UserName), {
            title: t.format(decision.title, deviceName(request, t)), confirmText: t.tr(decision.label), cancelText: t.tr('ButtonCancel'), destructive: decision.action === 'Deny'
        }).then(function (yes) {
            if (!yes) return null;
            return post('Security/Requests/' + request.Id + '/' + decision.action).then(function (r) {
                toast(r.ok ? decision.toast : 'SecurityErrorDecide');
            }, function () { toast('SecurityErrorDecide'); }).then(load);
        });
    };

    // changeDevice
    // Sends a change to one of the viewer's own devices, and draws the page again.
    var changeDevice = function (device, route, done, failed) {
        return post('Security/Mine/Devices/' + route, { DeviceId: device.Id }).then(function (r) {
            toast(r.ok ? done : failed);
        }, function () { toast(failed); }).then(load);
    };

    // remove
    // Removes one of the viewer's devices once they agree.
    var remove = function (device) {
        return webConfirm(t.tr('SecurityConfirmRemove'), {
            title: t.format('TitleRemoveName', deviceName(device, t)), confirmText: t.tr('ButtonRemove'), cancelText: t.tr('ButtonCancel'), destructive: true
        }).then(function (yes) { return yes ? changeDevice(device, 'Remove', 'SecurityToastRemoved', 'SecurityErrorRemove') : null; });
    };

    // iconButton
    // Builds one of the web client's icon buttons at the end of a row. The name says what it acts on.
    var iconButton = function (icon, title, name, action, onClick) {
        var button = h('button', { type: 'button', is: 'paper-icon-button-light', class: 'listItemButton paper-icon-button-light', title: title, 'aria-label': title + ' ' + name, 'data-action': action }, [
            h('span', { class: 'material-icons', 'aria-hidden': 'true', text: icon })
        ]);
        button.addEventListener('click', onClick);
        return button;
    };

    // openMore
    // Opens the web client's action sheet for a request, which holds Ignore.
    var openMore = function (request, isAdministrator) {
        var ignore = h('button', { type: 'button', is: 'emby-button', autofocus: 'autofocus', class: 'listItem listItem-button actionSheetMenuItem emby-button', 'data-action': 'Ignore' }, [
            h('span', { class: 'actionsheetMenuItemIcon listItemIcon listItemIcon-transparent material-icons', 'aria-hidden': 'true', text: DECISIONS.Ignore.icon }),
            h('div', { class: 'listItemBody actionsheetListItemBody' }, [h('div', { class: 'listItemBodyText actionSheetItemText', text: t.tr(DECISIONS.Ignore.label) })])
        ]);
        var sheet = openWebDialog({ look: 'message', title: deviceName(request, t), content: h('div', { class: 'actionSheetScroller' }, [ignore]) });
        sheet.element.classList.remove('dialog-fullscreen-lowres');
        sheet.element.classList.add('actionsheet-not-fullscreen', 'actionSheet');
        // The dialog's title leaves room for a Back button, which a sheet has none of.
        var title = sheet.element.querySelector('.formDialogHeaderTitle');
        if (title) title.classList.remove('formDialogHeaderTitle');
        ignore.addEventListener('click', function () { sheet.close('Ignore'); });
        return sheet.closed.then(function (id) { return id ? decide(request, DECISIONS.Ignore, isAdministrator) : null; });
    };

    // drawRequests
    // Draws each request with Approve, Deny, and more at the end of its row.
    var drawRequests = function (mine, now) {
        var list = byId('requestList');
        var requests = mine.Requests || [];
        list.textContent = '';
        requests.forEach(function (request) {
            var name = deviceName(request, t);
            var end = [DECISIONS.Approve, DECISIONS.Deny].map(function (d) {
                return iconButton(d.icon, t.tr(d.label), name, d.action, function () { decide(request, d, mine.IsAdministrator); });
            });
            end.push(iconButton('more_vert', t.tr('ButtonMore'), name, 'More', function () { openMore(request, mine.IsAdministrator); }));
            list.appendChild(row(request.IsQuickConnect ? 'pin' : 'login', name, requestLine(request, mine.IsAdministrator, now), end, { 'data-request': request.Id }));
        });
        byId('securityLead').textContent = t.tr(mine.IsAdministrator ? 'SecurityHelpWaitingAdmin' : 'SecurityHelpWaiting');
        byId('securityLead').hidden = !requests.length;
        list.hidden = !requests.length;
        byId('requestEmpty').innerHTML = webEmptyState(t.tr('SecurityEmptyWaiting'), '');
        byId('requestEmpty').hidden = requests.length > 0;
    };

    // drawDevices
    // Draws the viewer's own approved devices, and their blocked ones under them.
    var drawDevices = function (mine, now) {
        var devices = mine.Devices || [];
        byId('deviceList').textContent = '';
        devices.forEach(function (device) {
            var end = device.IsCurrent ? [] : [iconButton('delete', t.tr('ButtonRemove'), deviceName(device, t), 'remove', function () { remove(device); })];
            byId('deviceList').appendChild(row('devices', deviceName(device, t), deviceLine(device, t, now), end));
        });
        byId('deviceEmpty').innerHTML = webEmptyState(t.tr('SecurityEmptyDevices'), '');
        byId('deviceEmpty').hidden = devices.length > 0;
        byId('deviceList').hidden = !devices.length;
        byId('blockedList').textContent = '';
        (mine.Blocked || []).forEach(function (device) {
            var end = mine.CanUnblock ? [iconButton('lock_open', t.tr('ButtonUnblock'), deviceName(device, t), 'unblock', function () {
                changeDevice(device, 'Unblock', 'SecurityToastUnblocked', 'SecurityErrorUpdate');
            })] : [];
            byId('blockedList').appendChild(row('block', deviceName(device, t), deviceLine(device, t, now), end));
        });
        byId('blockedLead').textContent = t.tr(mine.CanUnblock ? 'SecurityHelpBlocked' : 'SecurityHelpBlockedAdmin');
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
            byId('securityNotCovered').textContent = t.tr('SecurityMessageNotCovered');
            var shown = sectionsOf(mine);
            Object.keys(SECTIONS).forEach(function (key) { byId(SECTIONS[key]).hidden = !shown[key]; });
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
