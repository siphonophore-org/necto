// necto_notifications.test.mjs
// Tests for Notifications: the Settings section with a test for each channel, which saves through its own route, the
// Troubleshooting section with its send counts, repairs, send log, and browsers, and the browser notification helper
// for user pages.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPage, loadScript, pageView, settle, routeApi, texts, clickButton, clickDialogButton, statusText, rowHtml } from './support.mjs';

globalThis.setTimeout = function () { return 1; };
globalThis.clearTimeout = function () {};
globalThis.setInterval = function () { return 1; };
globalThis.clearInterval = function () {};

var KEPT = '__JPK_SECRET_KEPT__';

// channels
// The channels Notifications/Channels answers with.
function channels() {
    return [
        { Id: 'browsers', Kind: 'Browsers', Name: '', Enabled: true, Ready: true, AllEvents: false, EventCount: 0 },
        { Id: 'apps', Kind: 'Apps', Name: '', Enabled: false, Ready: true, AllEvents: false, EventCount: 0 },
        { Id: 'administrators', Kind: 'Administrators', Name: '', Enabled: true, Ready: true, AllEvents: true, EventCount: 0 },
        { Id: 'hook', Kind: 'Webhook', Name: 'Home Assistant', Enabled: true, Ready: false, AllEvents: false, EventCount: 2 }
    ];
}

// settings
// The settings Notifications/Settings answers with, every secret hidden.
function settings() {
    return {
        BrowserNotifications: true, JellyfinMessages: true, ServerUrl: 'https://media.example.com', PushContact: '',
        Smtp: { Host: 'smtp.example.com', Port: 587, UseTls: true, Username: 'jellyfin', Password: KEPT, FromAddress: 'jellyfin@example.com', FromName: '' },
        Channels: [
            { Id: 'administrators', Kind: 3, Enabled: true, AllEvents: true, EventKeys: [] },
            { Id: 'activity-log', Kind: 4, Enabled: true, AllEvents: false, EventKeys: [] },
            { Id: 'hook', Kind: 1, Name: 'Home Assistant', Enabled: true, AllEvents: false, EventKeys: ['invites.used'], Url: KEPT, Headers: '' }
        ]
    };
}

// openTool
// Shows Settings or Troubleshooting with the Notifications routes answered.
async function openTool(name, answers) {
    var page = installPage({ config: {} });
    var dom = page.dom;
    var container = name === 'settings' ? 'settingsSections' : 'troubleshootingSections';
    var view = pageView(dom, [dom.el('div', { id: 'settingsStatus' }), dom.el('div', { id: container })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, Object.assign({
        'GET Notifications/Settings': settings(),
        'GET Notifications/Events': [{ Key: 'invites.used', Name: 'Invite used', ForUsers: true }],
        'GET Notifications/Log': [{ Time: '2026-11-26T12:00:00Z', EventKey: 'invites.used', Title: 'Invite used', Channel: 'Home Assistant', Ok: false, Status: 'Failed', Message: 'Could not send.', Test: false }],
        'GET Notifications/Push': { HasKeys: true, Browsers: [{ UserName: 'viewer', Label: 'Safari · iPhone', CreatedUtc: '2026-11-26T12:00:00Z' }], Held: 2 },
        'GET Groups/ResetCodes': { Enabled: false }
    }, answers || {}));
    var mod = await loadScript('necto_' + name + '.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle(80);
    return { page: page, view: view, dom: dom, section: view.querySelector('[data-tool="notifications"]') };
}

test('the Settings section tests the user channels and each administrators channel', async function () {
    var opened = await openTool('settings', {
        'GET Notifications/Channels': channels(),
        'POST Notifications/Channels/hook/Test': { Ok: false, Message: 'Add an address to the channel first.' },
        'POST Notifications/Channels/browsers/Test': { Ok: true, Message: 'Sent to 1 browser.' }
    });
    var section = opened.section;

    assert.deepEqual(texts(section.querySelector('[data-role="user-tests"]'), 'button'), ['Test browser notifications', 'Test Jellyfin messages']);

    section.querySelector('[data-role="user-tests"] [data-action="test"]').click();
    await settle(50);
    assert.ok(opened.page.requests.some(function (r) { return r.type === 'POST' && r.url === 'Notifications/Channels/browsers/Test'; }));

    var rows = section.querySelectorAll('[data-role="channels"] .stolon-table-row');
    assert.equal(rows.length, 3);
    assert.ok(Array.prototype.every.call(rows, function (row) { return /data-row-action="test"/.test(rowHtml(row)); }));
    // The test DOM keeps a row's cells as markup, so the row's Test is put in as the state cell draws it.
    var test2 = opened.dom.el('button', { 'data-row-action': 'test', 'data-id': '2' });
    rows[2].appendChild(test2);
    test2.click();
    await settle(50);
    assert.ok(opened.page.requests.some(function (r) { return r.type === 'POST' && r.url === 'Notifications/Channels/hook/Test'; }));
    assert.match(section.textContent, /Home Assistant: Add an address to the channel first\./);
});

test('sendCards shows dashes until the log is read, then the sends by status', async function () {
    installPage({});
    var mod = await loadScript('necto_notifications_sections.js');
    var t = { tr: function (k) { return k; } };

    assert.deepEqual(mod.sendCards(null, t).map(function (c) { return c.count; }), ['–', '–', '–', '–']);
    assert.deepEqual(mod.sendCards([{ Status: 'Sent' }, { Status: 'Waiting' }, { Status: 'Failed' }, { Status: 'Sent' }], t).map(function (c) { return c.count; }), [2, 0, 1, 1]);
});

test('the Settings section fills from its route and saves back through it, keeping hidden secrets as kept', async function () {
    var opened = await openTool('settings', { 'PUT Notifications/Settings': function (o) { return JSON.parse(o.data); } });
    var section = opened.section;

    assert.deepEqual(texts(section, '[data-part] .stolon-collapsible-title'), ['User channels', 'Links', 'Email server', 'Admin channels', 'Send log']);
    assert.equal(section.querySelector('[data-field="ServerUrl"]').value, 'https://media.example.com');
    assert.equal(section.querySelector('[data-field="Smtp.Host"]').value, 'smtp.example.com');
    assert.equal(section.querySelectorAll('[data-role="channels"] .stolon-table-row').length, 3);

    section.querySelector('[data-field="ServerUrl"]').value = 'https://jellyfin.example.com';
    assert.equal(clickButton(section, 'Save'), true);
    await settle(80);

    var put = opened.page.requests.find(function (r) { return r.type === 'PUT' && r.url === 'Notifications/Settings'; });
    var body = JSON.parse(put.data);
    assert.equal(body.ServerUrl, 'https://jellyfin.example.com');
    assert.equal(body.Smtp.Password, KEPT);
    assert.equal(body.Channels[2].Url, KEPT);
    assert.ok(!opened.page.requests.some(function (r) { return r.type === 'POST' && /Plugins/.test(r.url || ''); }));
});

test('Add channel asks for the kind, then opens its editor, and Done adds the channel to the list', async function () {
    var opened = await openTool('settings');
    var section = opened.section;
    section.querySelector('#btnAddChannel').click();
    await settle(50);
    var picker = opened.dom.document.querySelector('.stolon-sidecar');
    assert.deepEqual(texts(picker, '.stolon-choice-name'), ['Discord', 'Webhook', 'Email']);
    var webhook = picker.querySelector('input[value="Webhook"]');
    webhook.checked = true;
    webhook.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    clickButton(picker.querySelector('.stolon-sidecar-shelf'), 'Next');
    await settle(50);
    var sidecars = opened.dom.document.querySelectorAll('.stolon-sidecar');
    var sidecar = sidecars[sidecars.length - 1];

    assert.ok(sidecar.querySelector('[data-field="Url"]'));
    assert.ok(sidecar.querySelector('[data-field="Headers"]'));
    sidecar.querySelector('[data-field="Name"]').value = 'Alerts';
    clickButton(sidecar.querySelector('.stolon-sidecar-shelf'), 'Done');
    await settle(50);

    assert.match(section.querySelector('[data-role="channels"]').textContent, /4 items/);
});

test('the channel editor refuses a channel with no name', async function () {
    installPage({});
    var mod = await loadScript('necto_notifications_sections.js');
    var shared = { t: { tr: function (k) { return k; }, format: function (k) { return k; }, plural: function (n, one, many) { return n === 1 ? one : many; } }, setStatus: function () {} };
    var editor = mod.createChannelEditor(mod.newChannel('Email', ''), { shared: shared, events: [], smtpSet: true });

    assert.equal(editor.validate(), 'NotificationsErrorChannelName');
    assert.equal(mod.kindName(2), 'Email');
    assert.equal(mod.isBuiltIn({ Kind: 4 }), true);
});

test('the channel editor offers what posts carry, the requester off on a new channel, and saves each switch', async function () {
    installPage({});
    var mod = await loadScript('necto_notifications_sections.js');
    var shared = { t: { tr: function (k) { return k; }, format: function (k) { return k; }, plural: function (n, one, many) { return n === 1 ? one : many; } }, setStatus: function () {} };
    var hook = mod.newChannel('Webhook', 'Hook');
    var editor = mod.createChannelEditor(hook, { shared: shared, events: [], smtpSet: true });

    assert.equal(hook.ShowRequester, false);
    assert.equal(hook.ShowPoster, true);
    assert.equal(editor.element.querySelector('[data-field="ShowRequester"]').checked, false);
    assert.ok(editor.element.querySelector('[data-field="ShowRecord"]'));
    editor.element.querySelector('[data-field="ShowRequester"]').checked = true;
    editor.element.querySelector('[data-field="ShowSeasons"]').checked = false;
    var saved = editor.getValue();
    assert.equal(saved.ShowRequester, true);
    assert.equal(saved.ShowSeasons, false);
    assert.equal(saved.ShowNote, true);

    assert.deepEqual(mod.postFields('Discord').map(function (f) { return f.key; }), ['ShowPoster', 'ShowOverview', 'ShowRequester', 'ShowJoined', 'ShowSeasons', 'ShowNote', 'ShowTime']);
    assert.deepEqual(mod.postFields('Email').map(function (f) { return f.key; }), ['ShowRequester']);
    assert.deepEqual(mod.postFields('Administrators'), []);
});

test('Troubleshooting holds the send counts, the repairs, the send log, and the browsers, and Settings holds none of them', async function () {
    var settings = await openTool('settings');
    ['send-cards', 'log', 'browsers', 'held'].forEach(function (role) { assert.equal(settings.section.querySelector('[data-role="' + role + '"]'), null); });
    assert.ok(settings.section.querySelector('[data-field="LogDays"]'));
    assert.ok(!settings.page.requests.some(function (r) { return r.url === 'Notifications/Log'; }));

    var log = ['Sent', 'Failed', 'Sent', 'Skipped', 'Waiting'].map(function (s) { return { Time: '2026-11-26T12:00:00Z', EventKey: 'invites.used', Title: 'Invite used', Channel: 'Home Assistant', Status: s, Message: 'Said so.' }; });
    var opened = await openTool('troubleshooting', { 'POST Notifications/Push/Keys': { Count: 1 }, 'GET Notifications/Log': log });
    var section = opened.section;
    var cells = function (role) {
        return Array.prototype.map.call(section.querySelectorAll('[data-role="' + role + '"] .stolon-table-cell'), function (c) { return c.innerHTML; }).join(' ');
    };
    var cards = section.querySelector('[data-role="send-cards"]').textContent;
    [/2\s*Sent/, /1\s*Skipped/, /1\s*Waiting/, /1\s*Failed/].forEach(function (card) { assert.match(cards, card); });
    assert.match(cells('log'), /Invite used[\s\S]*Said so\.[\s\S]*Failed/);
    assert.match(cells('log'), /Waiting/);
    assert.match(cells('browsers'), /viewer[\s\S]*Safari/);
    assert.deepEqual(texts(section, '[data-part] .stolon-collapsible-title'), ['Send log', 'Browsers']);
    // The tests live beside their channels in Settings.
    assert.equal(section.querySelector('[data-action="test-me"]'), null);
    assert.deepEqual(texts(section, '.stolon-subsection-title'), ['Repairs']);
    assert.deepEqual(['clear-log', 'clear-held', 'reset-keys'].filter(function (a) { return section.querySelector('[data-action="' + a + '"]'); }), ['clear-log', 'clear-held', 'reset-keys']);

    section.querySelector('[data-action="reset-keys"]').click();
    await settle(50);
    clickDialogButton(opened.dom, 'Replace');
    await settle(50);
    assert.ok(opened.page.requests.some(function (r) { return r.type === 'POST' && r.url === 'Notifications/Push/Keys'; }));
});

test('the Troubleshooting section reads the waiting messages again each time it opens', async function () {
    var opened = await openTool('troubleshooting', {});
    var fold = opened.view.querySelector('[data-tool="notifications"]');
    var header = fold.querySelector('.stolon-collapsible-header');
    var count = function () { return opened.page.requests.filter(function (r) { return r.url === 'Notifications/Push'; }).length; };
    if (header.getAttribute('aria-expanded') === 'true') header.click();
    await settle(50);
    var before = count();
    header.click();
    await settle(50);
    assert.equal(count(), before + 1);
    header.click();
    await settle(50);
    assert.equal(count(), before + 1);
});

test('a custom body lists every placeholder the server fills', async function () {
    installPage({});
    var mod = await loadScript('necto_notifications_sections.js');

    assert.deepEqual(mod.bodyPlaceholders({ tr: function (k) { return k; } }).map(function (p) { return p[0]; }),
        ['title', 'body', 'event', 'eventName', 'level', 'link', 'time', 'color', 'serverURL', 'userId']);
});

test('the Settings section hides browser notifications and their test on a page that is not HTTPS', async function () {
    globalThis.isSecureContext = false;
    try {
        var opened = await openTool('settings', { 'GET Notifications/Channels': channels() });
        var section = opened.section;

        assert.equal(section.querySelector('[data-field="BrowserNotifications"]').closest('.stolon-hidden') !== null, true);
        assert.deepEqual(texts(section.querySelector('[data-role="user-tests"]'), 'button'), ['Test Jellyfin messages']);
    } finally {
        delete globalThis.isSecureContext;
    }
});

test('logItems gives each send its status badge, gray when skipped and orange while waiting', async function () {
    installPage({});
    var mod = await loadScript('necto_notifications_sections.js');
    var shared = { t: { tr: function (k) { return k; } } };
    var rows = mod.logItems(['Sent', 'Skipped', 'Waiting', 'Failed'].map(function (s) { return { Title: 'A', Status: s }; }), shared);

    assert.deepEqual(rows.map(function (r) { return [r.state, r.tags[0].label, r.tags[0].color]; }), [
        ['Sent', 'StateSent', 'green'],
        ['Skipped', 'StateSkipped', 'gray'],
        ['Waiting', 'StateWaiting', 'orange'],
        ['Failed', 'LabelFailed', 'red']
    ]);
});
