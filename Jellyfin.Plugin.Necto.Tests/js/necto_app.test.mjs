// necto_app.test.mjs
// Tests for the Necto page: the tools its sidebar lists, in order, with the dashboard first.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPage, loadScript, pageView, settle, sidebar } from './support.mjs';

globalThis.setTimeout = function () { return 1; };
globalThis.clearTimeout = function () {};

var KEYS = ['dashboard', 'groups', 'requests', 'issues', 'invites', 'security', 'proxy', 'ddns', 'wireguard', 'scripts', 'pages', 'apps', 'storage', 'settings', 'troubleshooting'];
var NAMES = ['Dashboard', 'Groups', 'Requests', 'Issues', 'Invites', 'Security', 'Proxy', 'DDNS', 'VPN', 'Scripts', 'Pages', 'Apps', 'Storage', 'Settings', 'Troubleshooting'];
var ICONS = ['dashboard', 'groups', 'movie_filter', 'report_problem', 'mail', 'lock', 'security', 'dns', 'vpn_lock', 'code', 'web', 'apps', 'storage', 'settings', 'bug_report'];

// The config sections of the tools with a switch, as the plugin's ToolSwitches lists them.
var SECTIONS = { requests: 'Requests', issues: 'Issues', invites: 'InviteSettings', security: 'Security', proxy: 'Proxy', ddns: 'Ddns', wireguard: 'WireGuard', scripts: 'Scripts', pages: 'CustomPages', apps: 'Apps', storage: 'Storage' };

// allOn
// Gives a config with every tool turned on, but the ones named off.
function allOn(off) {
    var config = {};
    Object.keys(SECTIONS).forEach(function (key) { config[SECTIONS[key]] = { Enabled: (off || []).indexOf(key) < 0 }; });
    return config;
}

// openApp
// Builds the Necto page over a fresh view and returns the view.
async function openApp(config) {
    var page = installPage({ config: config || allOn() });
    var view = pageView(page.dom, []);
    page.dom.document.documentElement.appendChild(view);
    var shared = await loadScript('necto_shared.js');
    shared.createNectoApp(view);
    return view;
}

test('nectoTools lists the 15 tools in sidebar order, each with its icon and its own page', async function () {
    installPage({});
    var shared = await loadScript('necto_shared.js');
    var tools = shared.nectoTools();
    assert.equal(tools.length, 15);
    assert.deepEqual(tools.map(function (tool) { return tool.key; }), KEYS);
    assert.deepEqual(tools.map(function (tool) { return tool.name; }), NAMES);
    assert.deepEqual(tools.map(function (tool) { return tool.icon; }), ICONS);
    assert.deepEqual(tools.map(function (tool) { return tool.page; }), KEYS.map(function (key) { return 'necto_' + key; }));
});

test('the sidebar lists the dashboard first, then every tool', async function () {
    var view = await openApp();
    await settle();
    assert.deepEqual(sidebar(view).names, NAMES);
});

test('the sidebar leaves Issues out while Enable issues is off', async function () {
    var view = await openApp(allOn(['issues']));
    await settle();
    assert.deepEqual(sidebar(view).names, NAMES.filter(function (n) { return n !== 'Issues'; }));
});

test('the sidebar leaves out Proxy and WireGuard while each is off', async function () {
    var view = await openApp(allOn(['proxy', 'wireguard']));
    await settle();
    assert.deepEqual(sidebar(view).names, NAMES.filter(function (n) { return n !== 'Proxy' && n !== 'VPN'; }));
});

test('toolIsOn reads the switch of each tool from its config section, and the always on tools have none', async function () {
    installPage({});
    var shared = await loadScript('necto_shared.js');
    Object.keys(SECTIONS).forEach(function (key) {
        var on = {};
        on[SECTIONS[key]] = { Enabled: true };
        assert.equal(shared.toolIsOn({}, key), false, key);
        assert.equal(shared.toolIsOn(on, key), true, key);
    });
    assert.deepEqual(shared.nectoTools().filter(function (tool) { return tool.visibleWhen; }).map(function (tool) { return tool.key; }), Object.keys(SECTIONS));
    ['dashboard', 'groups', 'settings', 'troubleshooting'].forEach(function (key) {
        assert.equal(shared.toolIsOn({}, key), true);
    });
});

test('the sidebar drops every optional tool while all are off, keeping the always on ones', async function () {
    var view = await openApp({});
    await settle();
    assert.deepEqual(sidebar(view).names, ['Dashboard', 'Groups', 'Settings', 'Troubleshooting']);
});

test('userImage asks for a picture only for a user who has one, and usersImageTags reads them from the users', async function () {
    installPage({});
    var shared = await loadScript('necto_shared.js');
    globalThis.ApiClient.getUrl = function (path, query) { return path + '?tag=' + query.tag; };
    globalThis.ApiClient.getUsers = function () { return Promise.resolve([{ Id: 'AAAA-1', PrimaryImageTag: 'p1' }, { Id: 'bbbb2' }]); };

    var tags = await shared.usersImageTags();

    assert.deepEqual(tags, { aaaa1: 'p1' });
    assert.equal(shared.userImage('AAAA-1', tags), 'Users/AAAA-1/Images/Primary?tag=p1');
    assert.equal(shared.userImage('bbbb2', tags), '');
    assert.equal(shared.userImage('bbbb2', null), '');
});

test('kept filters are read back under their key, each falling back to its default, and a full storage is ignored', async function () {
    installPage({});
    var shared = await loadScript('necto_shared.js');
    var store = {};
    var storage = { getItem: function (k) { return store[k] || null; }, setItem: function (k, v) { store[k] = v; } };
    var kept = shared.keptFilters('test-filters', { status: 'Open', user: '' });

    assert.deepEqual(kept.read(storage), { status: 'Open', user: '' });
    kept.keep(storage, { status: 'Failed', user: 'u1', other: 'x' });
    assert.deepEqual(JSON.parse(store['test-filters']), { status: 'Failed', user: 'u1' });
    assert.deepEqual(kept.read(storage), { status: 'Failed', user: 'u1' });
    kept.keep(storage, { status: '', user: '' });
    assert.deepEqual(kept.read(storage), { status: 'Open', user: '' });
    store['test-filters'] = '{not json';
    assert.deepEqual(kept.read(storage), { status: 'Open', user: '' });
    store['test-filters'] = JSON.stringify({ status: 3, user: null });
    assert.deepEqual(kept.read(storage), { status: 'Open', user: '' });
    assert.deepEqual(kept.read(null), { status: 'Open', user: '' });
    assert.doesNotThrow(function () { kept.keep({ setItem: function () { throw new Error('full'); } }, { status: 'All' }); });
});

test('the user filter lists each user with a count, and a kept user with none left falls back to everyone', async function () {
    installPage({});
    var shared = await loadScript('necto_shared.js');
    var list = [{ UserId: 'u1', UserName: 'viewer', Count: 3 }];

    assert.deepEqual(shared.userFilterOptions(list), [{ value: 'u1', label: 'viewer (3)' }]);
    assert.deepEqual(shared.userFilterOptions(null), []);
    assert.equal(shared.keptUser('u1', list), 'u1');
    assert.equal(shared.keptUser('gone', list), '');
    assert.equal(shared.keptUser('', list), '');
    assert.equal(shared.keptUser('u1', null), '');
});

test('the sidebar has its fold button', async function () {
    var view = await openApp();
    assert.ok(view.querySelector('.stolon-tool-shell-fold'));
});

