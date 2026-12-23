// necto_security.test.mjs
// Tests for Security: the tool with its counts, waiting sign-ins, and devices, its settings and dashboard card, the
// group's approval choices, and the page at /security where users decide.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installPage, loadScript, pageView, settle, texts, clickButton, clickDialogButton, dialogText, statusText } from './support.mjs';

globalThis.setTimeout = function () { return 1; };
globalThis.clearTimeout = function () {};
globalThis.setInterval = function () { return 1; };
globalThis.clearInterval = function () {};

var NOW = Date.parse('2026-12-23T10:00:00Z');
var REQUEST = { Id: 'r1', UserId: 'u1', UserName: 'kid', Device: 'Pixel', App: 'Jellyfin Android', Address: '10.0.0.5', IsQuickConnect: false, MayDecide: true, CreatedUtc: '2026-12-23T09:58:00Z', ExpiresUtc: '2026-12-23T10:08:00Z' };
var DEVICES = [
    { Id: 'tv/1', UserId: 'u1', UserName: 'kid', Name: 'TV', App: 'Android TV', State: 'Approved', DecidedUtc: '2026-12-20T09:00:00Z', UntilUtc: null, IsCurrent: false },
    { Id: 'x', UserId: 'u1', UserName: 'kid', Name: '', App: '', State: 'Denied', DecidedUtc: '2026-12-21T09:00:00Z', UntilUtc: null, IsCurrent: false }
];

// strings
// Builds the helper bag's strings for a test that calls the module's helpers directly.
async function strings() {
    var page = installPage({});
    var shared = await loadScript('necto_shared.js');
    return shared.createNectoShared(page.dom.el('div', {})).translations;
}

// openTool
// Shows the Security tool over a view with its markup, answering each route by its path whatever its query.
async function openTool(config, requests) {
    var page = installPage({ config: config || { Security: { Enabled: true } } });
    var dom = page.dom;
    var view = pageView(dom, ['securityOff', 'securityStats', 'securityStatus', 'securityWaiting', 'securityTable'].map(function (id) { return dom.el('div', { id: id }); }));
    dom.document.documentElement.appendChild(view);
    var routes = {
        'GET Security/Stats': { Waiting: (requests || []).length, Approved: 1, Denied: 1 },
        'GET Security/Requests': requests || [],
        'GET Security/Devices': { Items: DEVICES, TotalCount: 2 }
    };
    globalThis.ApiClient.fetch = function (options) {
        page.requests.push(options);
        var answer = routes[(options.type || 'GET') + ' ' + String(options.url).split('?')[0]];
        return Promise.resolve(answer === undefined ? {} : answer);
    };
    var mod = await loadScript('necto_security.js');
    var handle = mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle(50);
    return { page: page, view: view, dom: dom, handle: handle };
}

// sent
// Lists the requests that change something, each as its path and body.
function sent(opened) {
    return opened.page.requests.filter(function (r) { return r.type === 'POST'; }).map(function (r) { return [r.url, r.data ? JSON.parse(r.data) : null]; });
}

test('while Security is off the tool says so and reads nothing', async function () {
    var opened = await openTool({});

    assert.match(opened.view.querySelector('#securityOff').innerHTML, /Security is off/);
    assert.ok(opened.view.querySelector('#securityTable').classList.contains('stolon-hidden'));
    assert.ok(!opened.page.requests.some(function (r) { return /^Security/.test(r.url); }));
});

test('a waiting sign-in shows its user, app, and address, and Approve sends the decision', async function () {
    var opened = await openTool(null, [REQUEST]);
    var waiting = opened.view.querySelector('#securityWaiting');

    assert.match(waiting.textContent, /Pixel/);
    assert.match(waiting.textContent, /kid · Jellyfin Android · 10\.0\.0\.5/);
    clickButton(waiting, 'Approve');
    await settle(20);

    assert.deepEqual(sent(opened), [['Security/Requests/r1/Approve', null]]);
    assert.equal(statusText(opened.view.querySelector('#securityStatus')), 'Device approved');
});

test('Deny asks first and sends nothing on Cancel', async function () {
    var opened = await openTool(null, [REQUEST]);
    clickButton(opened.view.querySelector('#securityWaiting'), 'Deny');
    await settle(20);

    assert.equal(dialogText(opened.dom).title, 'Deny Pixel');
    clickDialogButton(opened.dom, 'Cancel');
    await settle(20);
    assert.deepEqual(sent(opened), []);

    clickButton(opened.view.querySelector('#securityWaiting'), 'Deny');
    await settle(20);
    clickDialogButton(opened.dom, 'Deny');
    await settle(20);
    assert.deepEqual(sent(opened), [['Security/Requests/r1/Deny', null]]);
});

test('with no sign-in waiting the section is hidden', async function () {
    var opened = await openTool();

    assert.ok(opened.view.querySelector('#securityWaiting').classList.contains('stolon-hidden'));
});

test('a blocked device is unblocked at once, with its id in the body and never in the address', async function () {
    var opened = await openTool();
    await opened.handle.forget('unblock', DEVICES[1]);

    assert.deepEqual(sent(opened), [['Security/Devices/Forget', { UserId: 'u1', DeviceId: 'x' }]]);
});

test('an approved device has Remove, and a denied or ignored one Unblock', async function () {
    var t = await strings();
    var mod = await loadScript('necto_security.js');

    assert.deepEqual(['Approved', 'Denied', 'Ignored'].map(function (s) { return mod.deviceButtons({ State: s }, t)[0].label; }), ['Remove', 'Unblock', 'Unblock']);
    assert.deepEqual(mod.deviceLines({ UserName: 'kid', App: 'Web', State: 'Ignored', UntilUtc: 'U', DecidedUtc: 'D' }, t, function (d) { return d; }), ['kid', 'Web', 'until U']);
    assert.deepEqual(mod.statCards({ Denied: 2 }, t).map(function (c) { return c.label + ' ' + c.count; }), ['Waiting 0', 'Approved 0', 'Denied 2', 'Ignored 0']);
});

test('the settings keep each number within its limits', async function () {
    installPage({});
    var mod = await loadScript('necto_security_sections.js');

    assert.deepEqual(mod.LIMITS.map(function (l) { return [mod.readLimit('', l), mod.readLimit('0', l), mod.readLimit('99999', l)]; }), [[15, 5, 60], [10, 1, 60], [24, 1, 720]]);
});

test('the dashboard card counts approved devices and says when a sign-in waits', async function () {
    var t = await strings();
    var dashboard = await loadScript('necto_dashboard.js');

    var card = dashboard.securityCard(t, { Approved: 3, Denied: 1, Waiting: 1 });
    assert.equal(card.value, 3);
    assert.equal(card.status, 'Pending');
    assert.deepEqual(card.segments.map(function (s) { return s.label + ' ' + s.value; }), ['Waiting 1', 'Approved 3', 'Denied 1']);
    assert.equal(dashboard.securityCard(t, {}).detail, 'No devices yet');
    assert.equal(dashboard.securityCard(t, null).status, 'Error');
});

test('a group asks for the user by default, and None gives nothing', async function () {
    installPage({});
    var groups = await loadScript('necto_groups.js');

    assert.deepEqual(groups.newGroup().Permissions.Security, { SignIn: 'User', QuickConnect: 'None' });
    assert.equal(groups.grantsAny({ Security: { SignIn: 'None' } }, ['Security.SignIn']), false);
    assert.equal(groups.grantsAny({ Security: { SignIn: 'Admin' } }, ['Security.SignIn']), true);
    var spec = groups.sectionSpecs().filter(function (s) { return s.key === 'security'; })[0];
    assert.equal(spec.fields[0].reveals[0].path, 'Security.QuickConnect');
});

test('the group editor has no device access and no word on where it went', async function () {
    installPage({});
    var templates = await loadScript('necto_groups_templates.js');
    var keys = templates.accessSpecs({ tr: function (k) { return k; } }).map(function (s) { return s.key; });

    assert.equal(keys.indexOf('device'), -1);
});

test('a request names its user only for an administrator, and says how long ago it came', async function () {
    installPage({});
    var mod = await loadScript('necto_security_page.js');

    assert.equal(mod.requestLine(REQUEST, false, NOW), 'Jellyfin Android · 10.0.0.5 · 2 minutes ago');
    assert.equal(mod.requestLine(REQUEST, true, NOW), 'kid · Jellyfin Android · 10.0.0.5 · 2 minutes ago');
    assert.equal(mod.ago('2026-12-23T10:05:00Z', NOW), 'just now');
    assert.equal(mod.leadOf({ IsAdministrator: true, Requests: [REQUEST] }), 'SecurityHelpWaitingAdmin');
    assert.equal(mod.leadOf({ IsCovered: true, Requests: [REQUEST] }), 'SecurityHelpWaiting');
    assert.equal(mod.leadOf({ IsCovered: true, Requests: [] }), 'SecurityEmptyWaiting');
    assert.equal(mod.leadOf({}), 'SecurityMessageNotCovered');
});

test('the security page is drawn with the web client\'s own markup and none of Stolon\'s', function () {
    var web = new URL('../../Jellyfin.Plugin.Necto/Web/', import.meta.url);
    var html = fs.readFileSync(new URL('necto_security_page.html', web), 'utf8');
    var script = fs.readFileSync(new URL('necto_security_page.js', web), 'utf8');

    assert.doesNotMatch(html, /class="[^"]*stolon-/);
    assert.doesNotMatch(script, /class: '[^']*stolon-/);
    ['verticalSection', 'sectionTitle', 'paperList', 'inputContainer', 'button-submit'].forEach(function (c) { assert.ok(html.indexOf(c) > 0, c); });
    assert.ok(script.indexOf('startWebClientShell({') < script.indexOf('await '), 'the shell starts before anything waits');
});
