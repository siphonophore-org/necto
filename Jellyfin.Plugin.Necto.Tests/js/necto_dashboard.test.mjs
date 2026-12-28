// necto_dashboard.test.mjs
// Tests for the Dashboard: the status card of each tool that is on, the world map's layers and counts for the proxy
// and WireGuard, the country table, Necto's recent activity, and the page drawing them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installPage, loadScript, pageView, settle, routeApi, texts, strings, allToolsOn } from './support.mjs';

globalThis.setTimeout = function () { return 1; };
globalThis.clearTimeout = function () {};
globalThis.setInterval = function () { return 1; };
globalThis.clearInterval = function () {};

// t
// Reads the plugin's US English strings as a page does.
var t = {
    tr: function (key) { return strings[key] === undefined ? key : strings[key]; },
    format: function (key) {
        var args = Array.prototype.slice.call(arguments, 1);
        return t.tr(key).replace(/\{(\d+)\}/g, function (m, i) { return String(args[i]); });
    },
    plural: function (count, one, many) {
        return t.format.apply(null, [count === 1 ? one : many, count].concat(Array.prototype.slice.call(arguments, 3)));
    }
};

// shared
// The helpers the pure functions read.
var shared = { formatRelativeTime: function (value) { return 'on ' + value.toISOString().slice(0, 10); } };

var NOW = new Date('2026-11-26T12:00:00Z');

// days
// A date a number of days from NOW, as the server writes it.
function days(n) {
    return new Date(NOW.getTime() + n * 86400000).toISOString();
}

test('a card is drawn for each tool that is on, in sidebar order, and the map shows while the proxy or WireGuard is on', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    assert.deepEqual(dashboard.toolsOn({}), ['groups', 'notifications']);
    assert.deepEqual(dashboard.toolsOn({ Issues: { Enabled: true }, Proxy: { Enabled: true }, WireGuard: { Enabled: true } }),
        ['groups', 'issues', 'proxy', 'wireguard', 'notifications']);
    assert.deepEqual(dashboard.toolsOn(allToolsOn()),
        ['groups', 'requests', 'issues', 'invites', 'security', 'proxy', 'ddns', 'wireguard', 'scripts', 'pages', 'apps', 'storage', 'notifications']);
    assert.equal(dashboard.showsMap({}), false);
    assert.equal(dashboard.showsMap({ Proxy: { Enabled: true } }), true);
    assert.equal(dashboard.showsMap({ WireGuard: { Enabled: true } }), true);
});

test('the map\'s help names only what the tools that are on show: visitors from the proxy and tunnels from WireGuard', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    assert.equal(dashboard.mapHelpKey({ Proxy: { Enabled: true } }), 'DashboardMapHelpVisitors');
    assert.equal(dashboard.mapHelpKey({ WireGuard: { Enabled: true } }), 'DashboardMapHelpTunnels');
    assert.equal(dashboard.mapHelpKey({ Proxy: { Enabled: true }, WireGuard: { Enabled: true } }), 'DashboardMapHelp');
});

// parts
// Reads a card's bar as label and value pairs, for short asserts.
function parts(card) {
    return card.segments.map(function (s) { return s.label + ' ' + s.value; });
}

// shown
// Names the parts of a card's bar as its legend shows them, and checks the legend is on.
function shown(card) {
    assert.equal(card.legend, true);
    return card.segments.map(function (s) { return s.label + ' ' + s.value; }).join(', ');
}

test('a card keeps only the parts that hold anything, and always lists them under its bar', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    assert.deepEqual(dashboard.barParts([{ label: 'Pending', value: 1 }, { label: 'Failed', value: 0 }, { label: 'Approved', value: 2 }]),
        [{ label: 'Pending', value: 1 }, { label: 'Approved', value: 2 }]);
    assert.deepEqual(dashboard.barParts([{ label: 'Pending', value: 0 }]), []);
    assert.equal(dashboard.showsLegend([], 'pending'), false);
    assert.equal(dashboard.showsLegend([{ label: 'Published', value: 2 }], 'published'), true);
    assert.equal(dashboard.showsLegend([{ label: 'Full', value: 1 }], 'in use'), true);
    assert.equal(dashboard.showsLegend([{ label: 'Published', value: 2 }, { label: 'Unpublished', value: 1 }], 'published'), true);

    var none = dashboard.issuesCard(t, {});
    assert.deepEqual([none.segments, none.legend, none.detail], [null, false, 'No issues yet']);
    var one = dashboard.pagesCard(t, { CustomPages: { Pages: [{ Enabled: true }] } });
    assert.deepEqual([one.value, one.legend, one.detail, parts(one)], [1, true, '', ['Published 1']]);
});

test('the Apps card counts the apps, with the screens and blocks they are built from', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    var card = dashboard.appsCard(t, [{ Screens: [{ Blocks: [{}, {}] }, { Blocks: [] }] }, { Screens: [{ Blocks: [{}] }] }]);
    assert.deepEqual([card.value, card.status, parts(card)], [2, 'Active', ['Screens 3', 'Blocks 3']]);
    var none = dashboard.appsCard(t, []);
    assert.deepEqual([none.value, none.status, none.segments, none.detail], [0, 'Idle', null, 'No apps yet']);
    assert.equal(dashboard.appsCard(t, null).status, 'Error');
});

test('every card states its pill in a Stolon badge word and color, and its line says when its bar is empty', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    assert.deepEqual(dashboard.setState({}, t, 'pending'), { status: 'Pending', statusColor: 'purple' });
    assert.deepEqual(dashboard.setState({}, t, 'attention'), { status: 'Warning', statusColor: 'orange' });
    assert.deepEqual(dashboard.setState({}, t, 'offline'), { status: 'Offline', statusColor: 'red' });
    assert.deepEqual(dashboard.setState({}, t, 'idle'), { status: 'Idle', statusColor: 'gray' });
    assert.equal(dashboard.emptyLine(t, [{ label: 'Pending', value: 1 }, { label: 'Approved', value: 0 }], 'DashboardEmptyRequests'), '');
    assert.equal(dashboard.emptyLine(t, [{ label: 'Pending', value: 0 }], 'DashboardEmptyRequests'), 'No requests yet');
    assert.deepEqual(dashboard.tally([{ label: 'A', color: 'green' }, { label: 'B' }, { label: 'A', color: 'red' }]),
        [{ label: 'A', value: 2, color: 'green' }, { label: 'B', value: 1, color: 'gray' }]);
});

test('the Requests card counts those waiting for approval with a column per day of the last 14', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    var card = dashboard.requestsCard(t, { ByStatus: { Pending: 3, Approved: 2, Available: 5, Failed: 1 }, Days: { Days: ['2026-11-26', '2026-11-27'], Made: [4, 2] } });
    assert.equal(card.value, 3);
    assert.equal(card.status, 'Failed');
    assert.equal(card.statusColor, 'red');
    assert.equal(card.tool, 'requests');
    assert.deepEqual([card.detail, card.segments, card.bars.length], [t.format('ScheduledTaskFailedWithName', 1), null, 14]);
    assert.deepEqual(card.bars.slice(-2).map(function (b) { return [b.value, b.color]; }), [[4, 'green'], [2, 'green']]);
    assert.equal(card.bars[13].label, '2026-11-27: 2 requests');
    var pending = dashboard.requestsCard(t, { ByStatus: { Pending: 1 } });
    assert.deepEqual([pending.status, pending.statusColor, pending.detail, pending.bars], ['Pending', 'purple', '', null], 'no chart while no request was made in the last 14 days');
    assert.equal(dashboard.requestsCard(t, { ByStatus: { Approved: 1 } }).status, 'Active');
    var none = dashboard.requestsCard(t, { ByStatus: {} });
    assert.deepEqual([none.status, none.detail], ['Idle', 'No requests yet']);
});

test('a card whose route could not be read says so and still opens its tool', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    ['groups', 'requests', 'issues', 'invites', 'security', 'proxy', 'ddns', 'wireguard', 'scripts', 'storage', 'notifications'].forEach(function (key) {
        var card = dashboard.cardFor(key, t, shared, {}, null, null, NOW);
        assert.equal(card.status, 'Error', key);
        assert.equal(card.statusColor, 'red', key);
        assert.equal(card.value, '—', key);
        assert.deepEqual([card.segments, card.legend], [null, false], key);
        assert.equal(card.tool, key, key);
    });
    assert.equal(dashboard.cardFor('invites', t, shared, {}, {}, null, NOW).status, 'Error');
    assert.equal(dashboard.cardFor('requests', t, shared, {}, { ByStatus: null }, null, NOW).status, 'Idle');
});

test('the Issues card counts the open reports with the first open state as its pill, and the Invites card puts a used up invite in gray, not as active', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    var issues = dashboard.issuesCard(t, { Reported: 2, Confirmed: 1, Resolved: 4, Declined: 1, Rescinded: 1 });
    assert.equal(issues.value, 3);
    assert.deepEqual([issues.status, issues.statusColor], ['Reported', 'orange']);
    assert.deepEqual([dashboard.issuesCard(t, { Confirmed: 2 }).status, dashboard.issuesCard(t, { Confirmed: 2 }).statusColor], ['Confirmed', 'red']);
    assert.deepEqual(parts(issues), ['Reported 2', 'Confirmed 1', 'Resolved 4', 'Declined 1', 'Rescinded 1']);
    assert.deepEqual(parts(dashboard.issuesCard(t, { Reported: 1, Resolved: 2 })), ['Reported 1', 'Resolved 2']);
    assert.equal(dashboard.issuesCard(t, { Resolved: 4 }).status, 'Idle');

    var invites = dashboard.invitesCard(t, [{ State: 'Active' }, { State: 'Active' }, { State: 'Expired' }, { State: 'Expired' }, { State: 'UsedUp' }]);
    assert.equal(invites.value, 2);
    assert.equal(invites.status, 'Active');
    assert.deepEqual([invites.detail, shown(invites)], ['', 'Active 2, Expired 2, Used up 1']);
    var usedUp = dashboard.invitesCard(t, [{ State: 'UsedUp' }]);
    assert.equal(usedUp.value, 0);
    assert.deepEqual([usedUp.detail, shown(usedUp)], ['', 'Used up 1']);
    assert.equal(usedUp.segments[0].color, 'gray');
    assert.equal(usedUp.status, 'Idle');
    assert.equal(dashboard.invitesCard(t, []).detail, 'No invites yet');
});

test('the Groups card counts the groups, and the users as members, in no group, and administrators', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');
    var config = { Groups: [{ Id: '5a1f0c7e-0000-4000-8000-000000000001' }, { Id: 'family' }], CustomPages: { Pages: [{ Enabled: true }, { Enabled: false }, {}] } };
    var users = [
        { IsAdministrator: true, GroupIds: [] },
        { GroupIds: ['family'] },
        { GroupIds: ['5a1f0c7e000040008000000000000001'] }
    ];

    var groups = dashboard.groupsCard(t, config, users);
    assert.equal(groups.value, 1);
    assert.deepEqual([groups.detail, shown(groups)], ['', 'Members 1, No group 1, Admins 1']);
    assert.equal(groups.status, 'Active');
    assert.deepEqual(parts(dashboard.groupsCard(t, config, [{ GroupIds: ['family'] }])), ['Members 1']);
    assert.equal(dashboard.groupsCard(t, config, []).detail, 'No users yet');
    var pages = dashboard.pagesCard(t, config);
    assert.equal(pages.value, 2);
    assert.deepEqual([pages.detail, shown(pages)], ['', 'Published 2, Unpublished 1']);
    assert.equal(dashboard.pagesCard(t, { CustomPages: { Pages: [{ Enabled: false }] } }).status, 'Off');
});

test('the Proxy card counts its routes by the Proxy page states and asks for attention as its first certificate nears expiry', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');
    var route = function (host, active, notAfter, error) {
        return { Host: host, Active: active, Certificate: { Loaded: !!notAfter, NotAfterUtc: notAfter, Error: error || '' } };
    };

    var both = dashboard.proxyAnswer([{ Running: true, Routes: [route('a.example.com', true, days(60)), route('b.example.com', false, days(30))] }, { Items: [{ State: 'Https' }, { State: 'Off' }] }]);
    var card = dashboard.proxyCard(t, shared, both, NOW);
    assert.equal(card.value, 1);
    assert.equal(card.status, 'Active');
    assert.deepEqual([card.detail, shown(card)], ['', 'HTTPS 1, Off 1']);
    assert.equal(card.valueLabel, 'HTTPS');
    var half = dashboard.proxyCard(t, shared, dashboard.proxyAnswer([{ Running: true, Routes: [] }, { Items: [{ State: 'Untrusted' }] }]), NOW);
    assert.deepEqual([half.status, shown(half)], ['Warning', 'Untrusted 1']);

    var soon = dashboard.proxyCard(t, shared, { Running: true, Routes: [route('a.example.com', true, days(5))] }, NOW);
    assert.deepEqual([soon.status, soon.statusColor], ['Warning', 'orange']);
    assert.equal(soon.detail, 'Next certificate expires ' + new Date(days(5)).toLocaleDateString());
    var expired = dashboard.proxyCard(t, shared, { Running: true, Routes: [route('a.example.com', true, days(-1))] }, NOW);
    assert.equal(expired.status, 'Failed');
    assert.match(expired.detail, /^A certificate expired/);
    var stopped = dashboard.proxyCard(t, shared, { Running: false, Routes: [] }, NOW);
    assert.deepEqual([stopped.status, stopped.statusColor, stopped.detail], ['Offline', 'red', 'No routes yet']);
    var failed = dashboard.proxyCard(t, shared, dashboard.proxyAnswer([{ Running: false, Error: 'Port 443 is in use.', Routes: [route('a.example.com', true, null, 'Bad key')] }, { Items: [{ State: 'Incomplete' }] }]), NOW);
    assert.equal(failed.status, 'Failed');
    assert.equal(failed.detail, 'Port 443 is in use.');
    assert.deepEqual(parts(failed), ['Incomplete 1']);
});

test('the DDNS card counts the records up to date, with a part per last result and the records that are off', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');
    var answer = {
        Records: [
            { Record: { Name: 'Home', Hostname: 'home.example.com', LastAction: 'Updated', LastCheckedUtc: days(0) }, Followed: [] },
            { Record: { Name: 'Proxy', FollowProxyHosts: true }, Followed: [
                { Hostname: 'a.example.com', LastAction: 'Failed', LastCheckedUtc: days(0) },
                { Hostname: 'b.example.com', LastAction: 'Updated', LastCheckedUtc: days(0) }
            ] },
            { Record: { Name: 'Off', Hostname: 'off.example.com', Enabled: false }, Followed: [] }
        ]
    };

    var card = dashboard.ddnsCard(t, answer);
    assert.deepEqual([card.value, card.valueLabel], [2, 'up to date']);
    assert.deepEqual(card.segments.map(function (s) { return s.color; }), ['green', 'red', 'gray']);
    assert.equal(card.segments[2].label, 'Off');
    assert.deepEqual([card.detail, shown(card)], ['', 'Up to date 2, Failed 1, Off 1']);
    assert.equal(card.status, 'Failed');

    var onlyOff = dashboard.ddnsCard(t, { Records: [{ Record: { Hostname: 'demo.example.com', Enabled: false, LastAction: '' }, Followed: [] }] });
    assert.equal(onlyOff.value, 0);
    assert.deepEqual([onlyOff.detail, shown(onlyOff)], ['', 'Off 1']);
    assert.equal(onlyOff.status, 'Off');
    var empty = dashboard.ddnsCard(t, { Records: [] });
    assert.deepEqual([empty.value, empty.detail, empty.status], [0, 'No records yet', 'Idle']);
});

test('the WireGuard card counts the rows as the VPN tool does, the host among them, and names the first state that holds any', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');
    var map = { Tunnels: [
        { Kind: 'Host', Name: 'Host', State: 'Running', Connected: true },
        { Kind: 'Peer', Name: 'Phone', State: 'Connected', Connected: true },
        { Kind: 'Peer', Name: 'Laptop', State: 'NotAllowed', Connected: false },
        { Kind: 'Connection', Name: 'Office', State: 'Offline', Connected: false }
    ] };

    var card = dashboard.wireGuardCard(t, map);
    assert.equal(card.value, 2);
    assert.deepEqual([card.status, card.statusColor], ['Connected', 'green']);
    assert.deepEqual(card.segments.map(function (s) { return [s.value, s.color]; }), [[2, 'green'], [1, 'gray'], [1, 'orange']]);
    map.Tunnels[3].State = 'Failed';
    assert.equal(dashboard.wireGuardCard(t, map).status, 'Failed');
    var hostFailed = dashboard.wireGuardCard(t, { Tunnels: [{ Kind: 'Host', State: 'Failed', Error: 'Port 51820 is in use' }] });
    assert.deepEqual([hostFailed.detail, hostFailed.status], ['Port 51820 is in use', 'Failed']);
    var quiet = dashboard.wireGuardCard(t, { Tunnels: [{ Kind: 'Host', State: 'Stopped' }, { Kind: 'Peer', State: 'Offline' }, { Kind: 'Peer', State: 'Offline' }, { Kind: 'Peer', State: 'Offline' }, { Kind: 'Connection', State: 'Offline' }] });
    assert.deepEqual([quiet.status, quiet.statusColor, quiet.value], ['Offline', 'gray', 0]);
    assert.deepEqual(quiet.segments.map(function (s) { return s.value; }), [5]);
    var none = dashboard.wireGuardCard(t, { Tunnels: [] });
    assert.deepEqual([none.status, none.detail], ['Idle', 'No tunnels yet']);
});

test('the Scripts, Storage, and Notifications cards show failures first', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    var scripts = dashboard.scriptsCard(t, { Days: ['2026-11-26', '2026-11-27'], Succeeded: [3, 1], Failed: [0, 2] });
    assert.deepEqual([scripts.value, scripts.valueLabel, scripts.detail, scripts.segments], [6, 'runs', t.format('ScheduledTaskFailedWithName', 2), null]);
    assert.equal(scripts.bars.length, 14);
    assert.deepEqual(scripts.bars.slice(-2).map(function (b) { return [b.value, b.color]; }), [[3, 'green'], [3, 'red']]);
    assert.equal(scripts.bars[13].label, '2026-11-27: 3 runs, 2 failed');
    assert.equal(scripts.status, 'Failed');
    var quiet = dashboard.scriptsCard(t, { Succeeded: [1], Failed: [0] });
    assert.deepEqual([quiet.status, quiet.detail], ['Active', '']);
    var idle = dashboard.scriptsCard(t, { Succeeded: [], Failed: [] });
    assert.deepEqual([idle.detail, idle.value, idle.bars], ['No runs in 14 days', 0, null], 'no chart while nothing ran');
    assert.deepEqual([idle.status, idle.statusColor], ['Not run', 'gray']);

    var storage = dashboard.storageCard(t, [
        { Name: 'media', State: 'Available', InUse: true, Health: 'Good', Level: 'None' },
        { Name: 'backup', State: 'Missing', InUse: true },
        { Name: 'spare', State: 'Available', InUse: false, Level: 'None' }
    ]);
    assert.equal(storage.value, 2);
    assert.deepEqual(storage.segments.map(function (s) { return s.color; }), ['green', 'purple']);
    assert.deepEqual([storage.status, storage.statusColor], ['Warning', 'orange']);
    assert.equal(dashboard.storageCard(t, [{ Name: 'media', State: 'Available', InUse: true }]).status, 'Active');
    assert.equal(dashboard.storageCard(t, [{ Name: 'spare', State: 'Available', InUse: false }]).detail, 'No disks in use');

    var sends = dashboard.notificationsCard(t, ['Sent', 'Failed', 'Skipped', 'Waiting', 'Sent', 'Sent'].map(function (status) { return { Status: status }; }));
    assert.deepEqual([sends.value, sends.valueLabel, sends.bars, sends.legend], [3, 'sent', undefined, true]);
    assert.deepEqual(sends.segments.map(function (p) { return [p.label, p.value, p.color]; }), [['Sent', 3, 'green'], ['Skipped', 1, 'gray'], ['Waiting', 1, 'orange'], ['Failed', 1, 'red']]);
    assert.equal(sends.statusColor, 'orange');
    assert.equal(dashboard.notificationsCard(t, [{ Status: 'Failed' }]).status, 'Failed');
    assert.deepEqual([sends.tool, sends.open, sends.icon], ['notifications', ['troubleshooting', 'notifications'], 'notifications']);
    assert.deepEqual(dashboard.cardFor('proxy', t, shared, {}, null, null, NOW).open, ['proxy']);
    assert.equal(dashboard.notificationsCard(t, []).detail, 'No sends yet');
});

test('the map keeps only the layers of the tools that are on, and counts the server as one', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');
    var map = {
        Proxy: true,
        WireGuard: false,
        Countries: [
            { CountryCode: 'US', Country: 'United States', Visitors: 4, Failed: 1, Blocked: 0, Peers: 0, Connections: 0, Server: true },
            { CountryCode: 'DE', Country: '', Visitors: 0, Failed: 0, Blocked: 7, Peers: 0, Connections: 0, Server: false }
        ]
    };

    var layers = dashboard.mapLayers(t, map);
    assert.deepEqual(layers.map(function (l) { return l.key; }), ['visitors', 'failed', 'blocked', 'server']);
    assert.deepEqual(layers.map(function (l) { return l.label; }), ['Visitors', 'Failed', 'Refused', 'This server']);
    assert.deepEqual(dashboard.mapCounts(map, layers), { US: { visitors: 4, failed: 1, server: 1 }, DE: { blocked: 7 } });
    assert.deepEqual(dashboard.mapLayers(t, { WireGuard: true }).map(function (l) { return l.key; }), ['peers', 'connections', 'server']);
    assert.deepEqual(dashboard.mapLayers(t, { Proxy: { Enabled: false }, WireGuard: { Enabled: true } }).map(function (l) { return l.key; }), ['peers', 'connections', 'server']);
    assert.equal(dashboard.mapLayers(t, { WireGuard: true }).filter(function (l) { return l.key === 'server'; })[0].outline, true, 'this server is outlined, not filled');
    assert.deepEqual(dashboard.placeholderRow(dashboard.mapLayers(t, { WireGuard: true })), { code: '', name: '–', peers: '–', connections: '–' });

    var rows = dashboard.countryRows(map, layers, ['visitors', 'blocked'], function (code) { return code === 'DE' ? 'Germany' : ''; });
    assert.deepEqual(rows.map(function (r) { return [r.code, r.name, r.total]; }), [['DE', 'Germany', 7], ['US', 'United States', 4]]);
    assert.equal(dashboard.hasProxy(layers), true, 'the proxy layers give the table its Last seen column');
    assert.equal(dashboard.hasProxy(dashboard.mapLayers(t, { WireGuard: true })), false);
    assert.equal(dashboard.placeholderRow(layers).last, '–');
    assert.equal(dashboard.countryRows({ Countries: [{ CountryCode: 'US', Country: 'United States', Visitors: 1, LastUtc: '2026-11-27T10:00:00Z' }] }, layers, ['visitors'], function () { return ''; })[0].last, '2026-11-27T10:00:00Z');
    assert.deepEqual(dashboard.countryRows(map, layers, ['failed'], function () { return ''; }).map(function (r) { return r.code; }), ['US']);

    // Until the location database is loaded the table keeps its dashes rather than saying it has no locations.
    var loading = { LocationLoaded: false, Countries: [] };
    assert.deepEqual(dashboard.tableRows(loading, layers, ['visitors'], function () { return ''; }), [dashboard.placeholderRow(layers)]);
    assert.deepEqual(dashboard.tableRows({ LocationLoaded: true, Countries: [] }, layers, ['visitors'], function () { return ''; }), []);
    assert.equal(dashboard.tableRows(Object.assign({ LocationLoaded: false }, map), layers, ['visitors'], function () { return ''; }).length, 1);
    assert.equal(dashboard.tableRows(Object.assign({ LocationLoaded: false }, map), layers, ['visitors'], function () { return ''; })[0].code, 'US');
});

test('recent activity names each entry by its tool and marks errors and warnings', async function () {
    installPage({});
    var dashboard = await loadScript('necto_dashboard.js');

    assert.equal(dashboard.toolOfType('Necto.Proxy.AddressBlocked'), 'proxy');
    assert.equal(dashboard.toolOfType('Necto.proxy.banned'), 'proxy');
    assert.equal(dashboard.toolOfType('Requests.Approved'), 'requests');
    assert.equal(dashboard.toolOfType('Requests.IssueReported'), 'issues');
    assert.equal(dashboard.toolOfType('WireGuard'), 'wireguard');
    assert.equal(dashboard.toolOfType('Storage.DiskMissing'), 'storage');
    assert.equal(dashboard.toolOfType('Scripts.Script'), 'scripts');
    assert.equal(dashboard.toolOfType('Necto.GroupCreated'), 'groups');
    assert.equal(dashboard.toolOfType('SessionStarted'), null);

    var items = dashboard.activityItems([
        { Date: days(0), Name: 'Disk missing', Overview: 'media is missing', Type: 'Storage.DiskMissing', Severity: 'Error' },
        { Date: days(-1), Name: 'Something', Type: 'Other', Severity: 'Information' }
    ], shared);
    assert.deepEqual(items[0], { time: 'on ' + days(0).slice(0, 10), datetime: days(0), title: 'Disk missing', body: 'media is missing', status: 'red', icon: 'storage' });
    assert.equal(items[1].status, undefined);
    assert.equal(items[1].icon, undefined);
    assert.equal(items[1].body, undefined);
});

// openDashboard
// Shows the Dashboard over a view with its markup's holders and the routes answered.
async function openDashboard(config, answers) {
    var page = installPage({ config: config });
    var dom = page.dom;
    globalThis.getComputedStyle = function () { return { getPropertyValue: function () { return '#888888'; } }; };
    var ids = ['dashboardStatus', 'dashboardCards', 'dashboardMap', 'dashboardShare', 'dashboardActivity'];
    var view = pageView(dom, ids.map(function (id) { return dom.el('div', { id: id, class: id === 'dashboardMap' || id === 'dashboardShare' ? 'stolon-hidden' : '' }); }));
    dom.document.documentElement.appendChild(view);
    routeApi(page, answers || {});
    var mod = await loadScript('necto_dashboard.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    return { page: page, view: view };
}

test('the page draws a card per tool that is on and hides the map and share card while the proxy and WireGuard are off', async function () {
    var config = Object.assign(allToolsOn(), { Groups: [], Issues: { Enabled: false }, Proxy: { Enabled: false }, WireGuard: { Enabled: false } });
    var opened = await openDashboard(config, {
        'GET Dashboard/Activity': [{ Date: days(0), Name: 'Group created', Type: 'Necto.GroupCreated', Severity: 'Information' }]
    });

    var titles = texts(opened.view, '#dashboardCards .stolon-status-card-title');
    assert.deepEqual(titles, ['Groups', 'Requests', 'Invites', 'Security', 'DDNS', 'Scripts', 'Pages', 'Apps', 'Storage', 'Notifications']);
    assert.ok(opened.view.querySelector('#dashboardMap').classList.contains('stolon-hidden'));
    assert.ok(opened.view.querySelector('#dashboardShare').classList.contains('stolon-hidden'));
    var urls = opened.page.requests.map(function (r) { return r.url; });
    assert.equal(urls.indexOf('Dashboard/Map'), -1);
    assert.equal(urls.indexOf('Proxy/PublicAddress'), -1);
    assert.match(opened.view.querySelector('#dashboardActivity').textContent, /Group created/);
});

test('with the proxy on the page shows the map, the country table, and the share card with its address', async function () {
    var opened = await openDashboard({ Proxy: { Enabled: true } }, {
        'GET Dashboard/Map': { Proxy: true, WireGuard: false, LocationLoaded: true, Attribution: 'IP geolocation by DB-IP', Countries: [
            { CountryCode: 'US', Country: 'United States', Visitors: 4, Failed: 0, Blocked: 0, Peers: 0, Connections: 0, Server: true }
        ], Tunnels: [] },
        'GET Proxy/PublicAddress': { Url: 'https://media.example.com', HomeOnly: false },
        'GET Proxy/Status': { Running: true, Routes: [] }
    });

    var mapHost = opened.view.querySelector('#dashboardMap');
    assert.equal(mapHost.classList.contains('stolon-hidden'), false);
    var layerButtons = mapHost.querySelectorAll('.stolon-world-layer');
    assert.deepEqual(Array.prototype.map.call(layerButtons, function (b) { return b.getAttribute('data-value'); }), ['visitors', 'failed', 'blocked', 'server']);
    var headings = texts(mapHost, '.stolon-data-heading').join('|');
    ['Country', 'Visitors', 'Failed', 'Refused'].forEach(function (label) { assert.ok(headings.indexOf(label) >= 0, label); });
    assert.equal(headings.indexOf('This server'), -1);
    assert.equal(headings.indexOf('Peers'), -1);
    assert.match(mapHost.textContent, /United States/);
    assert.match(mapHost.textContent, /IP geolocation by DB-IP/);
    var shareHost = opened.view.querySelector('#dashboardShare');
    assert.equal(shareHost.classList.contains('stolon-hidden'), false);
    assert.match(shareHost.textContent, /Public/);
    assert.ok(texts(opened.view, '#dashboardCards .stolon-status-card-title').indexOf('Proxy') >= 0);
});

test('the share card sits above the cards, with the map and the activity under them', function () {
    var html = readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_dashboard.html', import.meta.url), 'utf8');

    assert.deepEqual(html.match(/id="dashboard\w+"/g).map(function (id) { return id.slice(4, -1); }), ['dashboardStatus', 'dashboardShare', 'dashboardCards', 'dashboardMap', 'dashboardActivity']);
});
