// necto_proxy.test.mjs
// Tests for the Proxy tool: the route rows and their states, the route editor, the status cards and notices, the
// activity row actions, the page, and the Proxy sections of Settings and Troubleshooting.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPage, loadScript, pageView, settle, routeApi, routeApiByPath, rowHtml, pickRows, texts, clickButton, clickDialogButton, dialogText } from './support.mjs';

globalThis.setTimeout = function () { return 1; };
globalThis.clearTimeout = function () {};
globalThis.setInterval = function () { return 1; };
globalThis.clearInterval = function () {};

// strings
// Loads the shared module and its strings, as a page has them.
async function strings() {
    var page = installPage({});
    var shared = await loadScript('necto_shared.js');
    var bag = shared.createNectoShared(pageView(page.dom, []), null);
    return bag.translations.then(function () { return bag; });
}

var ROUTES = [
    { Id: 'a', Enabled: true, Host: 'media.example.com', Upstream: '', LocalOnly: false, Certificate: { Mode: 'Automatic', Challenge: 'Auto' } },
    { Id: 'b', Enabled: false, Host: 'home.example.com', Upstream: 'http://192.168.1.20:8096', LocalOnly: true, Certificate: { Mode: 'None' } }
];

// PROFILE_VALUES
// What each Jellyfin preset forwards with, as Proxy/Defaults answers.
var PROFILE_VALUES = {
    Recommended: { MaxBodyMb: null, TimeoutSeconds: null, MediaTimeoutMinutes: 360, BackendConnections: 256 },
    LowMemory: { MaxBodyMb: 20, TimeoutSeconds: 120, MediaTimeoutMinutes: 60, BackendConnections: 32 },
    HighBandwidth: { MaxBodyMb: 2048, TimeoutSeconds: 900, MediaTimeoutMinutes: 720, BackendConnections: 512 },
    Custom: { MaxBodyMb: null, TimeoutSeconds: null, MediaTimeoutMinutes: 360, BackendConnections: 256 }
};

// routeRows
// The rows Proxy/Routes/All answers with for the routes.
function routeRows() {
    return [{ Route: ROUTES[0], Status: null, State: 'Https', Detail: 'ExpiresSoon' }, { Route: ROUTES[1], Status: null, State: 'Off', Detail: '' }];
}

test('a route row ends with its one state badge, and its line says where it forwards', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var rows = routeRows();

    assert.deepEqual(proxy.routeBadge(rows[0], bag.t), { label: 'HTTPS', color: 'green' });
    assert.deepEqual(proxy.routeBadge(rows[1], bag.t), { label: 'Off', color: 'gray' });
    assert.deepEqual(proxy.routeLine(rows[0], bag.t).filter(Boolean), ['Jellyfin', 'Expires soon']);
    assert.deepEqual(proxy.routeLine(rows[1], bag.t).filter(Boolean), ['http://192.168.1.20:8096', 'Local only']);
    var host = rows[0].Route.Host;
    assert.deepEqual(proxy.routeLine(rows[0], bag.t, { Hostname: host.toUpperCase(), Error: 'x', Addresses: [] }).filter(Boolean), ['Jellyfin', 'Expires soon', 'DNS not found']);
    assert.equal(proxy.dnsText(rows[0].Route, { Hostname: host, Error: 'x', Addresses: ['198.51.100.9'] }, bag.t), 'DNS points elsewhere');
    assert.equal(proxy.dnsText(rows[0].Route, { Hostname: host, Error: '', Addresses: [] }, bag.t), '');
    assert.equal(proxy.dnsText(rows[0].Route, { Hostname: 'other.example.com', Error: 'x', Addresses: [] }, bag.t), '');
    assert.deepEqual(proxy.routeFilters(bag.t).map(function (f) { return f.label; }), ['Untrusted', 'HTTP', 'Incomplete', 'HTTPS', 'Off']);
    var cards = proxy.routeCards(rows.concat([{ Route: ROUTES[0], State: 'Untrusted' }]), bag.t);
    assert.deepEqual(cards.map(function (c) { return [c.label, c.count, c.color]; }), [['Untrusted', 1, 'orange'], ['HTTP', 0, 'gray'], ['Incomplete', 0, 'gray'], ['HTTPS', 1, 'green'], ['Off', 1, 'gray']]);
});

test('the route editor reads an upstream only for another service and shows what each source uses', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var editor = proxy.createRouteEditor(ROUTES[1], { shared: bag, status: null, records: [{ Id: 'r1', Name: 'Cloudflare' }], hostnames: [] });
    var field = function (name) { return editor.element.querySelector('[data-field="' + name + '"]'); };
    var hidden = function (name) { return field(name).closest('.inputContainer, .checkboxContainer, .selectContainer').classList.contains('stolon-hidden'); };

    assert.equal(editor.getValue().Upstream, 'http://192.168.1.20:8096');
    assert.equal(hidden('Certificate.Challenge'), true);
    field('Certificate.Mode').value = 'Automatic';
    field('Certificate.Mode').dispatchEvent(new globalThis.Event('change'));
    assert.equal(hidden('Certificate.Challenge'), false);
    field('Certificate.Challenge').value = 'Http';
    field('Certificate.Challenge').dispatchEvent(new globalThis.Event('change'));
    assert.equal(editor.validate(), 'ProxyErrorHttpChallengeNeedsInternet');

    field('Target').value = 'jellyfin';
    field('Target').dispatchEvent(new globalThis.Event('change'));
    assert.equal(editor.getValue().Upstream, '');
    field('Host').value = '';
    assert.equal(editor.validate(), 'ErrorEnterHostName');
});

test('a route to Jellyfin picks a preset, Custom opens its fields from the last preset, and one to another service shows every setting', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var editor = proxy.createRouteEditor(ROUTES[0], { shared: bag, status: null, records: [], hostnames: [], profiles: PROFILE_VALUES });
    var field = function (name) { return editor.element.querySelector('[data-field="' + name + '"]'); };
    var hidden = function (node) { return node.closest('.stolon-hidden') !== null; };
    var summary = editor.element.querySelector('[data-role="profile-summary"]');
    var radios = function () { return Array.prototype.slice.call(field('Options.Profile').querySelectorAll('input[type="radio"]')); };
    var pick = function (name) {
        radios().forEach(function (r) { r.checked = r.value === name; });
        radios().find(function (r) { return r.value === name; }).dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    };

    assert.deepEqual(radios().map(function (r) { return r.value; }), ['Recommended', 'LowMemory', 'HighBandwidth', 'Custom']);
    assert.equal(radios().find(function (r) { return r.checked; }).value, 'Recommended');
    assert.match(field('Options.Profile').textContent, /Low memory[\s\S]*Holds fewer connections/);
    assert.deepEqual([hidden(summary), hidden(field('Options.Jellyfin.MaxBodyMb')), hidden(field('Options.WebSockets'))], [false, true, true]);
    assert.match(summary.textContent, /Same as Settings/);
    assert.match(summary.textContent, /360 minutes/);

    pick('LowMemory');
    assert.match(summary.textContent, /20 MB/);
    var low = editor.getValue().Options;
    assert.deepEqual([low.Profile, low.MaxBodyMb, low.TimeoutSeconds, low.MediaTimeoutMinutes, low.BackendConnections, low.WebSockets, low.Buffering, low.PreserveHost],
        ['LowMemory', 20, 120, 60, 32, true, false, true]);

    pick('Custom');
    assert.deepEqual([hidden(summary), hidden(field('Options.Jellyfin.MaxBodyMb'))], [true, false]);
    assert.equal(field('Options.Jellyfin.BackendConnections').value, '32');
    field('Options.Jellyfin.MediaTimeoutMinutes').value = '90';
    assert.deepEqual([editor.getValue().Options.Profile, editor.getValue().Options.MediaTimeoutMinutes, editor.getValue().Options.MaxBodyMb], ['Custom', 90, 20]);

    field('Target').value = 'other';
    field('Target').dispatchEvent(new globalThis.Event('change'));
    field('Upstream').value = 'http://192.168.1.20:8080';
    assert.deepEqual([hidden(field('Options.Profile')), hidden(field('Options.WebSockets')), hidden(field('Options.PathPrefix'))], [true, false, false]);
    field('Options.PathPrefix').value = '/qb';
    field('Options.TimeoutSeconds').value = '90';
    field('Options.PreserveHost').checked = false;
    var value = editor.getValue().Options;
    assert.deepEqual([value.PathPrefix, value.TimeoutSeconds, value.PreserveHost, value.WebSockets, value.MaxBodyMb], ['/qb', 90, false, true, null]);
    assert.equal(editor.validate(), null);
    var icons = Array.prototype.map.call(editor.element.querySelectorAll('.stolon-collapsible-tile'), function (n) { return n.textContent; });
    assert.equal(new Set(icons).size, icons.length);
    assert.equal(proxy.profileName(2), 'HighBandwidth');
    assert.equal(proxy.profileName('Seerr'), 'Recommended');
});

test('a DDNS name locks the host, and a wildcard takes a subdomain in front of its base', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var names = [{ Hostname: 'home.example.com' }, { Hostname: '*.example.com' }];
    var editor = proxy.createRouteEditor(Object.assign({}, ROUTES[0], { Host: 'media.example.com', DdnsHostname: '*.example.com' }), { shared: bag, status: null, records: [], hostnames: names });
    var field = function (name) { return editor.element.querySelector('[data-field="' + name + '"]'); };
    var hidden = function (name) { return field(name).closest('.inputContainer, .selectContainer').classList.contains('stolon-hidden'); };
    var order = Array.prototype.map.call(editor.element.querySelectorAll('[data-field="DdnsHostname"], [data-field="Subdomain"], [data-field="Host"]'), function (n) { return n.getAttribute('data-field'); });

    assert.deepEqual(order, ['DdnsHostname', 'Subdomain', 'Host']);
    assert.equal(field('Subdomain').value, 'media');
    assert.equal(hidden('Subdomain'), false);
    assert.equal(hidden('Host'), true);
    assert.equal(field('Host').readOnly, true);
    field('Subdomain').value = '*';
    field('Subdomain').dispatchEvent(new globalThis.Event('input'));
    assert.deepEqual([editor.getValue().Host, editor.getValue().DdnsHostname, editor.validate()], ['*.example.com', '*.example.com', null]);
    field('Subdomain').value = 'a.b';
    assert.equal(editor.validate(), 'ProxyErrorEnterSubdomain');

    field('DdnsHostname').value = 'home.example.com';
    field('DdnsHostname').dispatchEvent(new globalThis.Event('change'));
    assert.deepEqual([hidden('Subdomain'), hidden('Host'), field('Host').value, field('Host').readOnly, editor.getValue().Host], [true, false, 'home.example.com', true, 'home.example.com']);
    field('DdnsHostname').value = '';
    field('DdnsHostname').dispatchEvent(new globalThis.Event('change'));
    field('Host').value = 'free.example.org';
    assert.deepEqual([field('Host').readOnly, editor.getValue().Host, editor.getValue().DdnsHostname], [false, 'free.example.org', '']);
    assert.equal(proxy.fitsDdnsName('x.example.com', '*.example.com'), true);
    assert.equal(proxy.hostFor('*.example.com', ''), '');
});

test('notices say how the proxy stands, leaving the DNS record to the route line', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var status = { Enabled: true, Running: false, Error: 'Port 443 is in use.', TakeoverPhase: 'Managed', Routes: [{ Id: 'a', Active: true }], Name: { Hostname: 'media.example.com', Resolves: false, Error: 'It points elsewhere.' }, EveryoneLooksLocal: true };
    var list = proxy.notices(status, bag.t).map(function (n) { return n.text; });
    assert.ok(list.indexOf('Port 443 is in use.') >= 0);
    assert.equal(list.indexOf('It points elsewhere.'), -1);
    assert.deepEqual(proxy.notices({ Enabled: false, CountryRule: 'Only visitors from United States can connect.' }, bag.t), []);
});

test('the looks-local notice can be dismissed and stays away once it is', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var local = proxy.notices({ Enabled: true, EveryoneLooksLocal: true, SuspectedRelay: '10.192.0.1' }, bag.t);
    assert.equal(local.length, 1);
    assert.equal(local[0].text, bag.t.tr('ProxyEveryoneLocalNotice'));
    assert.equal(local[0].dismiss, 'Proxy/LocalNotice/Dismiss');
    assert.deepEqual(proxy.notices({ Enabled: true, EveryoneLooksLocal: true, SuspectedRelay: '10.192.0.1', LocalNoticeDismissed: true }, bag.t), []);
    assert.equal(proxy.notices({ Enabled: true, Error: 'Port 443 is in use.' }, bag.t)[0].dismiss, undefined);
});

test('rowAction unbans a ban, never blocks your network, and lets a country through', async function () {
    var proxy = await loadScript('necto_proxy.js');
    assert.deepEqual(proxy.rowAction({ Banned: true, Ip: '203.0.113.5' }), { action: 'unban', value: '203.0.113.5' });
    assert.deepEqual(proxy.rowAction({ Exempt: true, Ip: '192.168.1.2' }), { action: 'block', value: '192.168.1.2', disabled: true, reason: 'ProxyTextNeverBlocked' });
    assert.deepEqual(proxy.rowAction({ Listed: true, Ip: '203.0.113.6' }), { action: 'unblock', value: '203.0.113.6' });
    assert.deepEqual(proxy.rowAction({ Covered: true, Ip: '203.0.113.7' }), { action: 'unblock', value: '203.0.113.7', disabled: true, reason: 'ProxyBlockedByRange' });
    var country = proxy.rowAction({ CountryBlocked: true, CountryCode: 'FR', Country: 'France' });
    assert.equal(country.action, 'unblock-country');
    assert.equal(country.country, 'France');
    assert.equal(country.reason, 'ProxyAllowCountry');
    assert.equal(proxy.rowAction({ Ip: '198.51.100.9' }).action, 'block');
});

test('locationText says how the location database stands, and showsCity whether visits carry a city', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var sections = await loadScript('necto_proxy_sections.js');

    assert.equal(sections.locationText({ Detail: 'Off', Loaded: false }, bag), 'Off');
    assert.equal(sections.locationText({ Detail: 2 }, bag), 'Off');
    assert.equal(sections.locationText({ Detail: 'Country', Loaded: true, BuiltUtc: '2026-10-31T12:00:00Z' }, bag), new Date('2026-10-31T12:00:00Z').toLocaleDateString());
    assert.equal(sections.locationText({ Detail: 'Country', Loaded: false }, bag), 'Not loaded');
    assert.equal(sections.locationText({ Detail: 'Country', Downloading: true }, bag), 'Downloading');
    assert.equal(proxy.showsCity({ Settings: { Location: 'City' } }), true);
    assert.equal(proxy.showsCity({ Settings: { Location: 'Country' } }), false);
});

test('certificateItems adds the self-signed root expiry and fingerprint', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var items = proxy.certificateItems({ Certificate: { Loaded: true, Names: ['media.example.com'], Issuer: 'Necto' }, Acme: {} }, bag, { NotAfterUtc: '2036-01-01T00:00:00Z', Fingerprint: 'AB:CD' });
    var labels = items.map(function (i) { return i.label; });

    assert.ok(labels.indexOf('Root expires') >= 0);
    assert.equal(items.find(function (i) { return i.label === 'Root SHA-256'; }).value, 'AB:CD');
    assert.equal(proxy.certificateItems({ Certificate: { Loaded: true, Names: [] }, Acme: {} }, bag, null).some(function (i) { return i.label === 'Root SHA-256'; }), false);
});

test('the route editor hides a route from search engines unless it is turned off', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var ctx = { shared: bag, status: null, records: [], hostnames: [] };
    var editor = proxy.createRouteEditor(ROUTES[0], ctx);
    var box = editor.element.querySelector('[data-field="HideFromSearch"]');
    assert.equal(box.checked, true);
    assert.equal(editor.getValue().HideFromSearch, true);
    box.checked = false;
    assert.equal(editor.getValue().HideFromSearch, false);
    assert.equal(proxy.createRouteEditor(Object.assign({}, ROUTES[0], { HideFromSearch: false }), ctx).getValue().HideFromSearch, false);
    assert.equal(proxy.newRoute().HideFromSearch, true);
});

test('the route editor turns Request certificate off until the proxy can order one', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var editor = proxy.createRouteEditor(ROUTES[0], { shared: bag, status: null, records: [], hostnames: [], requestable: false });
    var request = editor.element.querySelector('[data-action="request"]');

    assert.equal(request.disabled, true);
    assert.equal(request.getAttribute('title'), 'Turn on the proxy and accept the Let\'s Encrypt terms in Settings first.');
    editor.setRequestable(true);
    assert.equal(request.disabled, false);
});

test('while the proxy is off the page shows its one off line and nothing else', async function () {
    var page = installPage({});
    var dom = page.dom;
    var view = pageView(dom, ['proxyOff', 'proxyNotices', 'proxyCards', 'proxyStatus', 'proxyTabs', 'proxyRoutes'].map(function (id) { return dom.el('div', { id: id }); }));
    dom.document.documentElement.appendChild(view);
    routeApiByPath(page, {
        'GET Proxy/Routes': { Routes: ROUTES, Status: [] },
        'GET Proxy/Routes/All': { Items: routeRows(), TotalCount: 2 },
        'GET Proxy/Status': { Enabled: false, Routes: [] },
        'GET Proxy/Visitors': { Recording: false, Activity: [], Banned: [], PeopleByCountry: [] }
    });
    var titles = [];
    view.addEventListener('stolontooltitle', function (e) { titles.push(e.detail); });
    var mod = await loadScript('necto_proxy.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();

    assert.equal(titles[titles.length - 1], 'Proxy');
    assert.match(view.querySelector('#proxyOff').innerHTML, /The proxy is off\. Turn it on in Settings to forward its routes\./);
    assert.equal(view.querySelector('#proxyOff').classList.contains('stolon-hidden'), false);
    assert.equal(view.querySelector('#proxyNotices').classList.contains('stolon-hidden'), true);
    ['proxyCards', 'proxyStatus'].forEach(function (id) {
        assert.equal(view.querySelector('#' + id).classList.contains('stolon-hidden'), true, id);
    });
    assert.equal(view.querySelector('#proxyTabs .stolon-subtabs, #proxyTabs > *').classList.contains('stolon-hidden'), true);
});

test('the Proxy Settings section saves a value equal to its default as unset', async function () {
    var proxy = await loadScript('necto_proxy_sections.js');
    var inputs = {};
    proxy.advancedSpecs().forEach(function (sub) {
        sub.fields.forEach(function (spec) {
            inputs[spec.key] = { input: { value: '', checked: false } };
        });
    });
    inputs.HttpsPort.input.value = '443';
    inputs.KeepAliveSeconds.input.value = '30';
    inputs.TrustedNetworks.input.value = '10.0.0.0/8\n\n';
    inputs.CountryMode.input.value = 'Block';
    var out = proxy.readAdvanced(inputs, { Values: { HttpsPort: 443, KeepAliveSeconds: 120, CountryMode: 'ServerCountry' } }, { getValue: function () { return ['FR']; } });

    assert.equal(out.HttpsPort, null);
    assert.equal(out.KeepAliveSeconds, 30);
    assert.deepEqual(out.TrustedNetworks, ['10.0.0.0/8']);
    assert.equal(out.CountryMode, 'Block');
    assert.deepEqual(out.Countries, ['FR']);
    // An empty LAN address goes as an empty text, since the server refuses null for it.
    assert.equal(out.LanAddress, '');
    assert.equal(proxy.isAuto({ Standard: { MaxConnections: 4000 }, LowMemory: { MaxConnections: 500 } }, 'MaxConnections'), true);
});

test('Settings and Troubleshooting draw the Proxy and DDNS sections, filled from their routes', async function () {
    var page = installPage({ config: {} });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'settingsStatus' }), dom.el('div', { id: 'settingsSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Settings': { Enabled: true, AcceptTerms: false, Advanced: { HttpsPort: 8443 }, Visitors: { Enabled: true, HistoryDays: 30, Location: 'City' } },
        'GET Proxy/Defaults': { Values: { HttpPort: 80, HttpsPort: 443 } },
        'GET Ddns/Settings': { ForceUpdateHours: 0, BackoffAfterFailures: 3, BackoffHours: 24, RequestTimeoutSeconds: 15 }
    });
    var mod = await loadScript('necto_settings.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();

    var section = view.querySelector('[data-tool="proxy"]');
    assert.equal(section.querySelector('[data-field="Enabled"]').checked, true);
    assert.equal(section.querySelector('[data-field="HttpsPort"]').value, '8443');
    assert.equal(section.querySelector('[data-field="HttpPort"]').value, '80');
    assert.equal(section.querySelector('[data-field="Visitors.Location"]').value, 'City');
    section.querySelector('[data-field="AcceptTerms"]').checked = true;
    section.querySelector('[data-field="AcceptTerms"]').dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    assert.equal(clickButton(section, 'Save'), true);
    await settle(50);

    var post = page.requests.find(function (r) { return r.type === 'POST' && r.url === 'Proxy/Settings'; });
    assert.ok(post);
    var body = JSON.parse(post.data);
    assert.equal(body.AcceptTerms, true);
    assert.equal(body.Advanced.HttpsPort, 8443);
    assert.equal(body.Advanced.HttpPort, null);
    assert.equal(body.Visitors.Location, 'City');
    assert.equal(page.requests.filter(function (r) { return r.url === 'Proxy/Visitors/Settings'; }).length, 0);
});

test('Troubleshooting loads only the tools that are on, and draws its sections again after each hide', async function () {
    var page = installPage({ config: { Proxy: { Enabled: true }, Ddns: { Enabled: false } } });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'troubleshootingSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Status': { Running: true, Addresses: [], DisableFlagPath: '/config/DISABLE', Reachability: {} },
        'GET Ddns/Records': { Records: [] }
    });
    var count = function (url) { return page.requests.filter(function (r) { return r.url === url; }).length; };
    var mod = await loadScript('necto_troubleshooting.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();

    assert.ok(count('Proxy/Status') > 0);
    assert.equal(count('Ddns/Records'), 0);
    var first = view.querySelector('[data-tool="proxy"]');

    view.dispatchEvent(new globalThis.CustomEvent('viewhide'));
    var status = count('Proxy/Status');
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();

    assert.notEqual(view.querySelector('[data-tool="proxy"]'), first);
    assert.equal(view.querySelectorAll('[data-tool="proxy"]').length, 1);
    assert.ok(count('Proxy/Status') > status);
});

test('Troubleshooting holds only the Proxy and DDNS rows, one Reset per DDNS record', async function () {
    var page = installPage({ config: { Proxy: { Enabled: true }, Ddns: { Enabled: true } } });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'troubleshootingSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Status': { Running: true, Addresses: ['http://[::]:80'], Backend: 'http://127.0.0.1:8096/', DisableFlagPath: '/config/Jellyfin.Plugin.Necto.Proxy/DISABLE', Reachability: {} },
        'GET Ddns/Records': { Records: [{ Record: { Id: 'r1', Name: 'home.example.com' } }, { Record: { Id: 'r2', Hostname: 'media.example.com' } }] }
    });
    var mod = await loadScript('necto_troubleshooting.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();

    var section = view.querySelector('[data-tool="proxy"]');
    // What the proxy runs with shows in Checks on the Proxy page, and Trust and Undo there too. The file that turns
    // the proxy off without the dashboard is a repair here.
    assert.equal(section.textContent.indexOf('http://[::]:80'), -1);
    assert.equal(section.querySelector('[data-role="recovery-path"]').textContent, '/config/Jellyfin.Plugin.Necto.Proxy/DISABLE');
    assert.equal(section.querySelector('.stolon-definition-list, pre'), null);
    assert.equal(section.querySelector('[data-action="undo"]'), null);
    assert.deepEqual(Array.prototype.map.call(section.querySelectorAll('[data-action]'), function (b) { return b.getAttribute('data-action'); }),
        ['task-external', 'task-certificates', 'task-locations', 'reach', 'add-relay', 'restart', 'reset', 'clear', 'copy-recovery']);
    assert.deepEqual(texts(section, '.stolon-subsection-title'), ['Scheduled tasks', 'Repairs']);
    assert.equal(section.querySelector('[data-action="reset"]').closest('.stolon-reset-row').querySelector('.stolon-reset-info > div').textContent, 'Reset the proxy settings');
    assert.deepEqual(texts(view.querySelector('[data-tool="ddns"]'), '.stolon-subsection-title'), ['Scheduled tasks', 'Repairs']);
    var ddns = view.querySelector('[data-tool="ddns"]');
    // Update now and why the public IP was not found live on the DDNS page.
    assert.equal(ddns.querySelector('[data-action="update-now"]'), null);
    assert.equal(ddns.querySelector('select'), null);
    assert.deepEqual(texts(ddns, '[data-record] .stolon-reset-info > div:first-child'), ['home.example.com', 'media.example.com']);
});

// openTroubleshooting
// Shows Troubleshooting with the Proxy on, over a status and settings, and gives its Proxy section.
//
// Inputs
// status [object]: The answer from Proxy/Status.
// settings [object]: The answer from Proxy/Settings.
//
// Output
// [object]: page, dom, and section.
async function openTroubleshooting(status, settings) {
    var page = installPage({ config: { Proxy: { Enabled: true } } });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'troubleshootingSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Status': Object.assign({ Running: true, Reachability: {} }, status),
        'GET Proxy/Settings': settings || { Enabled: true, Advanced: {} },
        'GET Ddns/Records': { Records: [] }
    });
    var mod = await loadScript('necto_troubleshooting.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    return { page: page, dom: dom, section: view.querySelector('[data-tool="proxy"]') };
}

test('Troubleshooting offers a relay address only while most visitors look local, filled with the address they arrive from', async function () {
    var quiet = await openTroubleshooting({ EveryoneLooksLocal: false });
    assert.ok(quiet.section.querySelector('[data-role="relay-row"]').classList.contains('stolon-hidden'));

    var hidden = await openTroubleshooting({ EveryoneLooksLocal: true, SuspectedRelay: '10.192.1.1' });
    var row = hidden.section.querySelector('[data-role="relay-row"]');
    assert.ok(!row.classList.contains('stolon-hidden'));
    assert.equal(row.querySelector('input').value, '10.192.1.1');
    assert.match(row.querySelector('.fieldDescription').textContent, /Most visitors arrive from 10\.192\.1\.1\./);
});

test('Add relay address asks first, then adds the address to the relay addresses and keeps the lists', async function () {
    var opened = await openTroubleshooting(
        { EveryoneLooksLocal: true, SuspectedRelay: '127.0.0.1' },
        { Enabled: true, Advanced: { RelayAddresses: ['10.0.0.9'], BlockedAddresses: ['203.0.113.0/24'], Countries: ['CN'] } });
    opened.section.querySelector('[data-action="add-relay"]').click();
    await settle(50);

    var dialog = dialogText(opened.dom);
    assert.equal(dialog.title, 'Add 127.0.0.1 as a relay address');
    assert.match(dialog.body, /Country rules and the block list skip them/);
    clickDialogButton(opened.dom, 'Add');
    await settle(50);
    var body = JSON.parse(posts(opened, 'Proxy/Settings')[0].data);
    assert.deepEqual(body.Advanced.RelayAddresses, ['10.0.0.9', '127.0.0.1']);
    assert.deepEqual([body.LoadedBlockedAddresses, body.LoadedCountries], [['203.0.113.0/24'], ['CN']]);
    assert.deepEqual(body.Routes, []);
});

test('addRelay adds a new address once and leaves the rest of the settings alone', async function () {
    var sections = await loadScript('necto_proxy_sections.js');
    assert.deepEqual(sections.addRelay({ KeepAliveSeconds: 30 }, ' 172.17.0.1 '), { KeepAliveSeconds: 30, RelayAddresses: ['172.17.0.1'] });
    assert.equal(sections.addRelay({ RelayAddresses: ['172.17.0.1'] }, '172.17.0.1'), null);
    assert.equal(sections.addRelay({}, ''), null);
});

test('the Checks tab names the relay addresses and what skips them, and nothing without one', async function () {
    var bag = await strings();
    var sections = await loadScript('necto_proxy_sections.js');
    assert.deepEqual(sections.relayItems(['172.17.0.1', 'fd00::/8'], bag.t), [
        { label: 'Relay addresses', value: '172.17.0.1, fd00::/8' },
        { label: 'Skipped for relays', value: 'Country rules and the block list' }
    ]);
    assert.deepEqual(sections.relayItems([], bag.t), []);
    assert.deepEqual(sections.relayItems(null, bag.t), []);
});

test('the Proxy settings hold Relay addresses beside Trusted networks, and a notice says while Jellyfin setup is unfinished', async function () {
    var bag = await strings();
    var sections = await loadScript('necto_proxy_sections.js');
    var jellyfin = sections.advancedSpecs().find(function (s) { return s.title === 'LabelJellyfin'; });
    assert.deepEqual(jellyfin.fields.map(function (f) { return f.key; }), ['JellyfinLoopbackOnly', 'TrustedNetworks', 'RelayAddresses']);

    var proxy = await loadScript('necto_proxy.js');
    var texts = proxy.notices({ Enabled: true, SetupComplete: false }, bag.t).map(function (n) { return n.text; });
    assert.ok(texts.some(function (text) { return /setup is not finished/.test(text); }));
    assert.deepEqual(proxy.notices({ Enabled: true, SetupComplete: true }, bag.t), []);
});

test('the Checks tab of the Proxy page lists what the proxy runs with in a table with no search', async function () {
    var page = installPage({});
    routeApi(page, {
        'GET Proxy/Status': { Addresses: ['http://[::]:80'], Backend: 'http://127.0.0.1:8096/', DisableFlagPath: '/config/Jellyfin.Plugin.Necto.Proxy/DISABLE', Reachability: { CheckedUtc: '2026-11-26T12:00:00Z', Reachable: true, Nodes: [] },
            Limits: { MaxConnections: 2000, MaxConnectionsPerIp: 64, MaxRequestBodyMbWan: 100, MaxRequestBodyMbLan: 0, MaxRequestHeadersKb: 32, KeepAliveSeconds: 130, RequestHeadersTimeoutSeconds: 15, MinResponseBytesPerSecond: 240, BackendActivityTimeoutSeconds: 300 } },
        'GET Proxy/Defaults': { IsLowMemory: false, MemoryMb: 8192 },
        'GET Proxy/Visitors': { Location: { Detail: 'Country', Loaded: false, Downloading: true } }
    });
    var bag = (await loadScript('necto_shared.js')).createNectoShared(pageView(page.dom, []));
    await bag.translations;
    var sections = await loadScript('necto_proxy_sections.js');
    var details = sections.createProxyDetails(bag);
    page.dom.document.documentElement.appendChild(details.element);
    await details.load();
    await settle(50);

    var cells = Array.prototype.map.call(details.element.querySelectorAll('.stolon-table-cell'), function (c) { return c.innerHTML; }).join(' ');
    assert.equal(details.element.getAttribute('data-role'), 'proxy-details');
    assert.match(cells, /Listening on[\s\S]*http:\/\/\[::\]:80/);
    assert.match(cells, /Location database[\s\S]*Downloading/);
    assert.match(cells, /Reachable[\s\S]*Yes/);
    assert.match(cells, /Memory[\s\S]*8 GB/);
    assert.doesNotMatch(cells, /Startup address/);
    var withOverride = sections.detailRows({ StartupAddress: 'https://kelp.family' }, {}, null, bag).map(function (r) { return r.label + ' ' + r.value; });
    assert.ok(withOverride.indexOf('Startup address https://kelp.family') >= 0);
    assert.match(cells, /Most connections per address[\s\S]*64[\s\S]*Most connections<[\s\S]*2,000/);
    assert.match(cells, /Largest local upload \(MB\)[\s\S]*No limit/);
    assert.match(cells, /Service timeout \(seconds\)[\s\S]*300/);
    assert.doesNotMatch(cells, /MB, so|Recommended/);
    assert.equal(details.element.querySelector('[data-role="recovery-path"]'), null);
    assert.equal(details.element.querySelector('.stolon-table-controls input'), null);
});

// openProxyPage
// Shows the Proxy page over answers for its routes, recording each timer the page starts.
//
// Inputs
// answers [object]: Extra or changed answers by 'METHOD path'.
//
// Output
// [object]: page, dom, view, and timers, each { fn, ms } the page scheduled.
async function openProxyPage(answers) {
    var page = installPage({});
    var dom = page.dom;
    var timers = [];
    globalThis.setTimeout = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; };
    globalThis.setInterval = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length; };
    var view = pageView(dom, ['proxyOff', 'proxyNotices', 'proxyCards', 'proxyStatus', 'proxyTabs', 'proxyRoutes'].map(function (id) { return dom.el('div', { id: id }); }));
    dom.document.documentElement.appendChild(view);
    routeApiByPath(page, Object.assign({
        'GET Proxy/Routes': { Routes: ROUTES, Status: [] },
        'GET Proxy/Routes/All': { Items: routeRows(), TotalCount: 2 },
        'GET Proxy/Status': { Enabled: true, Running: true, Routes: [], TakeoverPhase: 'Unmanaged' },
        'GET Proxy/Settings': { AcceptTerms: true },
        'GET Proxy/Defaults': { Profiles: PROFILE_VALUES },
        'GET Proxy/Visitors': { Recording: true, Activity: [], Banned: [], PeopleByCountry: [], Settings: { Location: 'Country' } }
    }, answers || {}));
    var mod = await loadScript('necto_proxy.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    return { page: page, dom: dom, view: view, timers: timers };
}

// posts
// Lists the POSTs a page sent to a route.
function posts(opened, url) {
    return opened.page.requests.filter(function (r) { return r.type === 'POST' && r.url === url; });
}

// openTrust
// Opens the route to Jellyfin and gives its sidecar's Trust section.
async function openTrust(opened) {
    opened.view.querySelectorAll('#proxyRoutes .stolon-table-row')[0].click();
    await settle(50);
    return opened.dom.document.querySelector('.stolon-sidecar [data-role="trust"]');
}

test('Trust the proxy lives in the route to Jellyfin, asks first, and Cancel sends nothing', async function () {
    var opened = await openProxyPage();
    var trust = await openTrust(opened);
    trust.querySelector('[data-action="trust"]').click();
    await settle(50);

    var dialog = dialogText(opened.dom);
    assert.equal(dialog.title, 'Trust the proxy');
    assert.match(dialog.body, /restarts once/);
    clickDialogButton(opened.dom, 'Cancel');
    await settle(50);
    assert.equal(posts(opened, 'Proxy/Trust').length, 0);

    trust.querySelector('[data-action="trust"]').click();
    await settle(50);
    clickDialogButton(opened.dom, 'Trust');
    await settle(50);
    assert.equal(posts(opened, 'Proxy/Trust').length, 1);
});

test('the page reads the status every 10 seconds and the visitors every 30', async function () {
    var opened = await openProxyPage();
    var count = function (url) { return opened.page.requests.filter(function (r) { return r.url === url; }).length; };
    var tick = function (ms) { return opened.timers.filter(function (x) { return x.ms === ms; }).pop(); };
    var before = count('Proxy/Status');
    clickButton(opened.view, 'Visitors');
    await settle(50);

    assert.ok(tick(10000), 'a 10 second poller');
    assert.ok(tick(30000), 'a 30 second poller');
    tick(10000).fn();
    await settle(50);
    assert.equal(count('Proxy/Status'), before + 1);
    var seen = count('Proxy/Visitors');
    tick(30000).fn();
    await settle(50);
    assert.equal(count('Proxy/Visitors'), seen + 1);
});

test('the page reads nothing on its own while every route is off or there are none', async function () {
    var off = ROUTES.map(function (route) { return Object.assign({}, route, { Enabled: false }); });
    for (var routes of [off, []]) {
        var opened = await openProxyPage({ 'GET Proxy/Routes': { Routes: routes, Status: [] } });
        var count = function (url) { return opened.page.requests.filter(function (r) { return r.url === url; }).length; };
        var tick = function (ms) { return opened.timers.filter(function (x) { return x.ms === ms; }).pop(); };
        clickButton(opened.view, 'Visitors');
        await settle(50);
        var status = count('Proxy/Status');
        var seen = count('Proxy/Visitors');
        tick(10000).fn();
        tick(30000).fn();
        await settle(50);
        assert.equal(count('Proxy/Status'), status);
        assert.equal(count('Proxy/Visitors'), seen);
    }
});

// clickRowAction
// Puts a row button, as the status cell draws it, into a table row and clicks it.
function clickRowAction(opened, row, action, id) {
    var btn = opened.dom.el('button', { 'data-row-action': action, 'data-id': id });
    row.appendChild(btn);
    btn.click();
}

test('the visitor tables show the city, when each ban began, and why a row cannot act', async function () {
    var opened = await openProxyPage({
        'GET Proxy/Visitors': {
            Recording: true,
            Settings: { Location: 'City' },
            Banned: [{ Ip: '203.0.113.9', Country: 'France', Failures: 5, BannedUtc: '2026-11-20T10:00:00Z' }],
            Activity: [
                { Type: 'Seen', Ip: '192.168.1.2', IsLocal: true, Exempt: true, LastUtc: '2026-11-20T10:00:00Z' },
                { Type: 'Blocked', Ip: '203.0.113.7', Country: 'France', CountryCode: 'FR', City: 'Paris', Covered: true, LastUtc: '2026-11-20T10:00:00Z' }
            ],
            PeopleByCountry: [{ CountryCode: 'FR', Country: 'France', Count: 1, LastUtc: '2026-11-20T10:00:00Z' }]
        }
    });
    clickButton(opened.view, 'Visitors');
    await settle(50);
    var view = opened.view;
    var ban = rowHtml(view.querySelector('#proxyBanned .stolon-table-row'));
    var activity = Array.prototype.map.call(view.querySelectorAll('#proxyActivity .stolon-table-row'), rowHtml);

    assert.match(ban, /203\.0\.113\.9[\s\S]*France · 5 failures[\s\S]*Banned /);
    assert.match(activity[1], /France, Paris/);
    assert.match(activity[0], /title="Your network and trusted networks are never blocked\."[^>]*disabled/);
    assert.match(activity[1], /title="Blocked by a range in the block list in Settings\."[^>]*disabled/);
    assert.deepEqual(texts(view.querySelector('#proxyBanned .stolon-table-bulk-actions'), '[data-bulk]'), ['Unban']);
    assert.equal(view.querySelector('#proxyCountries'), null, 'the countries show on the Dashboard only');
});

test('unblocking a country asks first and names it', async function () {
    var opened = await openProxyPage({
        'GET Proxy/Visitors': {
            Recording: true,
            Settings: { Location: 'Country' },
            Banned: [],
            Activity: [{ Type: 'Blocked', Ip: '203.0.113.8', Country: 'France', CountryCode: 'FR', CountryBlocked: true, LastUtc: '2026-11-20T10:00:00Z' }]
        }
    });
    clickButton(opened.view, 'Visitors');
    await settle(50);
    var row = opened.view.querySelector('#proxyActivity .stolon-table-row');
    assert.match(rowHtml(row), /data-row-action="unblock-country"[^>]*title="Allow connections from France"/);
    clickRowAction(opened, row, 'unblock-country', 'Blocked|203.0.113.8|undefined|undefined');
    await settle(50);

    assert.equal(dialogText(opened.dom).title, 'Unblock connections from France');
    assert.equal(posts(opened, 'Proxy/Visitors/UnblockCountry').length, 0);
    clickDialogButton(opened.dom, 'Unblock');
    await settle(50);
    assert.equal(JSON.parse(posts(opened, 'Proxy/Visitors/UnblockCountry')[0].data).Value, 'FR');
});

test('the routes table has search, the state filter, Add route, and Enable, Disable, and Remove, and says No routes yet once', async function () {
    var opened = await openProxyPage();
    var controls = opened.view.querySelector('#proxyRoutes .stolon-table-controls');

    assert.equal(controls.querySelector('input').getAttribute('placeholder'), 'Search routes');
    assert.ok(controls.querySelector('#btnAddRoute'));
    assert.deepEqual(texts(opened.view.querySelector('#proxyRoutes .stolon-table-bulk-actions'), '[data-bulk]'), ['Enable', 'Disable', 'Remove']);

    var empty = await openProxyPage({ 'GET Proxy/Routes': { Routes: [], Status: [] }, 'GET Proxy/Routes/All': { Items: [], TotalCount: 0 } });
    assert.match(empty.view.querySelector('#proxyRoutes').textContent, /No routes yet\./);
    assert.equal(empty.view.querySelectorAll('#btnAddRoute').length, 1);
    assert.equal(empty.view.querySelector('#proxyNoRoutes'), null);
});

test('bulk Enable puts each route picked that is off with Enabled on', async function () {
    var opened = await openProxyPage({ 'PUT Proxy/Routes/b': {} });
    pickRows(opened.view.querySelector('#proxyRoutes'), [0, 1]);
    opened.view.querySelector('#proxyRoutes [data-bulk="enable"]').click();
    await settle(50);

    var puts = opened.page.requests.filter(function (r) { return r.type === 'PUT'; });
    assert.deepEqual(puts.map(function (r) { return r.url; }), ['Proxy/Routes/b']);
    assert.equal(JSON.parse(puts[0].data).Enabled, true);
    assert.match(opened.view.querySelector('#proxyStatus').textContent, /Enabled 1 route\. Skipped 1 route already enabled\./);
});

test('Request certificate asks first, then orders the route\'s certificate', async function () {
    var opened = await openProxyPage();
    opened.view.querySelectorAll('#proxyRoutes .stolon-table-row')[0].click();
    await settle(50);
    var request = opened.dom.document.querySelector('.stolon-sidecar [data-action="request"]');
    assert.ok(request, 'the sidecar has Request certificate');
    assert.equal(request.disabled, false);
    request.click();
    await settle(50);

    assert.equal(dialogText(opened.dom).title, 'Request a certificate for media.example.com');
    clickDialogButton(opened.dom, 'Request certificate');
    await settle(50);
    assert.equal(posts(opened, 'Proxy/Routes/a/Certificate/Request').length, 1);
});

test('the country rule note names the server country, warns while the database is missing, and sums who was refused', async function () {
    var bag = await strings();
    var sections = await loadScript('necto_proxy_sections.js');
    var t = bag.t;

    assert.equal(sections.countryNote('Off', { CountryDatabaseLoaded: false }, false, t).text, 'Lets every country connect.');
    var known = sections.countryNote('ServerCountry', { CountryDatabaseLoaded: true, ServerCountry: 'FR' }, false, t);
    assert.match(known.text, /This server is in /);
    assert.equal(known.warn, false);
    var missing = sections.countryNote('Block', { CountryDatabaseLoaded: false }, true, t);
    assert.match(missing.text, /every internet connection is refused/);
    assert.equal(missing.warn, true);
    assert.match(sections.countryNote('AllowOnly', { CountryDatabaseLoaded: false }, false, t).text, /everyone can connect/);
    assert.equal(sections.countryNote('Block', null, false, t).warn, false);
    assert.equal(sections.refusedText({}, t), 'The country rules refused no one since Jellyfin started.');
    assert.match(sections.refusedText({ CN: 2, '': 5 }, t), /^Since Jellyfin started, the country rules refused 5 from Unknown, 2 from .+\.$/);
    assert.match(sections.locationNote('City', t), /130 MB/);
});

test('a reset keeps the trusted networks, relay addresses, block list and country rules, and lists what goes back', async function () {
    var sections = await loadScript('necto_proxy_sections.js');
    var stored = { HttpsPort: 8443, KeepAliveSeconds: 30, TrustedNetworks: ['100.64.0.0/10'], RelayAddresses: ['172.17.0.1'], BlockedAddresses: ['203.0.113.0/24'], CountryMode: 'Block', Countries: ['CN'], HstsEnabled: null };

    assert.deepEqual(sections.resetChanges(stored).map(function (c) { return c.key; }), ['HttpsPort', 'KeepAliveSeconds']);
    assert.deepEqual(sections.resetAdvanced(stored), { TrustedNetworks: ['100.64.0.0/10'], RelayAddresses: ['172.17.0.1'], BlockedAddresses: ['203.0.113.0/24'], CountryMode: 'Block', Countries: ['CN'] });
    assert.deepEqual(sections.resetChanges({}), []);
});

test('turnsOnLoopback is true only when Only through the proxy goes from off to on', async function () {
    var sections = await loadScript('necto_proxy_sections.js');
    var defaults = { Values: { JellyfinLoopbackOnly: false } };

    assert.equal(sections.turnsOnLoopback({}, true, defaults), true);
    assert.equal(sections.turnsOnLoopback({ JellyfinLoopbackOnly: true }, true, defaults), false);
    assert.equal(sections.turnsOnLoopback({}, false, defaults), false);
    assert.equal(sections.turnsOnLoopback({}, true, { Values: { JellyfinLoopbackOnly: true } }), false);
});

test('nameItems shows the public name, where it points, and this server\'s address', async function () {
    var bag = await strings();
    var sections = await loadScript('necto_proxy_sections.js');
    var items = sections.nameItems({ Hostname: 'media.example.com', Addresses: ['198.51.100.1'], PublicAddress: '203.0.113.2' }, bag.t);

    assert.deepEqual(items.map(function (i) { return i.value; }), ['media.example.com', '198.51.100.1', '203.0.113.2']);
    assert.deepEqual(items.map(function (i) { return i.label; }), ['Public name', 'Points to', 'This server\'s public address']);
    assert.deepEqual(sections.nameItems({ Hostname: '' }, bag.t), []);
});

// openSettings
// Shows Settings with the Proxy section over the given stored settings.
async function openSettings(settings) {
    var page = installPage({ config: {} });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'settingsStatus' }), dom.el('div', { id: 'settingsSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Settings': settings,
        'GET Proxy/Defaults': { Values: { HttpPort: 80, HttpsPort: 443, JellyfinLoopbackOnly: false, CountryMode: 'ServerCountry' } },
        'GET Proxy/Status': { CountryDatabaseLoaded: true, ServerCountry: 'FR', CountryRefused: { CN: 3 } },
        'GET Ddns/Settings': {}
    });
    var mod = await loadScript('necto_settings.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    return { page: page, dom: dom, view: view, section: view.querySelector('[data-tool="proxy"]') };
}

test('turning on Only through the proxy asks before it saves, and Cancel saves nothing', async function () {
    var opened = await openSettings({ Enabled: true, Advanced: {}, Visitors: { Enabled: true, HistoryDays: 90, Location: 'Country' } });
    var box = opened.section.querySelector('[data-field="JellyfinLoopbackOnly"]');
    box.checked = true;
    box.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    clickButton(opened.section, 'Save');
    await settle(50);

    assert.equal(dialogText(opened.dom).title, 'Turn on Only through the proxy');
    clickDialogButton(opened.dom, 'Cancel');
    await settle(50);
    assert.equal(posts(opened, 'Proxy/Settings').length, 0);

    clickButton(opened.section, 'Save');
    await settle(50);
    clickDialogButton(opened.dom, 'Turn on');
    await settle(50);
    assert.equal(JSON.parse(posts(opened, 'Proxy/Settings')[0].data).Advanced.JellyfinLoopbackOnly, true);
});

test('the country rule and location lookup describe the pick under their selects, and hide the countries while the rule is off', async function () {
    var opened = await openSettings({ Enabled: true, Advanced: { CountryMode: 'ServerCountry' }, Visitors: { Enabled: true, HistoryDays: 90, Location: 'City' } });
    var note = opened.section.querySelector('[data-role="country-note"]');

    assert.match(note.textContent, /This server is in /);
    assert.ok(note.closest('.selectContainer').querySelector('[data-field="CountryMode"]'));
    assert.equal(opened.section.querySelector('[data-role="country-refused"]'), null);
    assert.match(opened.section.querySelector('[data-role="location-note"]').textContent, /130 MB/);
    var mode = opened.section.querySelector('[data-field="CountryMode"]');
    mode.value = 'Off';
    mode.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    assert.equal(note.textContent, 'Lets every country connect.');
    assert.equal(opened.section.querySelector('[data-field="Countries"]').classList.contains('stolon-hidden'), true);
});

test('Reset to defaults in Troubleshooting lists what goes back and keeps the lists', async function () {
    var page = installPage({ config: {} });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'troubleshootingSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Status': { Running: true, Reachability: {} },
        'GET Proxy/Defaults': { IsLowMemory: false, MemoryMb: 8192 },
        'GET Proxy/Settings': { Enabled: true, Advanced: { KeepAliveSeconds: 30, TrustedNetworks: ['100.64.0.0/10'], BlockedAddresses: ['203.0.113.0/24'], CountryMode: 'Block', Countries: ['CN'] } },
        'GET Ddns/Records': { Records: [] }
    });
    var mod = await loadScript('necto_troubleshooting.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    var opened = { page: page };
    view.querySelector('[data-tool="proxy"] [data-action="reset"]').click();
    await settle(50);

    var dialog = dialogText(dom);
    assert.equal(dialog.title, 'Reset the proxy settings');
    assert.match(dialog.body, /trusted networks, relay addresses, block list and country rules stay/);
    clickDialogButton(dom, 'Reset');
    await settle(50);
    var body = JSON.parse(posts(opened, 'Proxy/Settings')[0].data);
    assert.deepEqual(body.Advanced, { TrustedNetworks: ['100.64.0.0/10'], BlockedAddresses: ['203.0.113.0/24'], CountryMode: 'Block', Countries: ['CN'] });
    assert.deepEqual([body.LoadedBlockedAddresses, body.LoadedCountries], [['203.0.113.0/24'], ['CN']]);
});

test('every text field of the Proxy settings is sent as text, never null', async function () {
    var proxy = await loadScript('necto_proxy_sections.js');
    var inputs = {};
    var texts = [];
    proxy.advancedSpecs().forEach(function (sub) {
        sub.fields.forEach(function (spec) {
            inputs[spec.key] = { input: { value: '', checked: false } };
            if (spec.kind === 'text') texts.push(spec.key);
        });
    });

    var out = proxy.readAdvanced(inputs, { Values: {} }, null);

    assert.ok(texts.length > 0);
    texts.forEach(function (key) { assert.equal(typeof out[key], 'string', key); });
});

test('the route to Jellyfin offers Trust, and Undo only once trusted, as rows with their tiles, and its badge says where trust stands', async function () {
    var opened = await openProxyPage();
    var section = await openTrust(opened);

    assert.deepEqual(Array.prototype.map.call(section.querySelectorAll('.stolon-reset-row .stolon-collapsible-tile'), function (n) { return n.textContent; }), ['verified_user', 'undo']);
    assert.ok(section.querySelector('[data-action="undo"]').closest('.stolon-reset-row').classList.contains('stolon-hidden'));
    assert.match(section.textContent, /Not trusted/);
    opened.dom.document.querySelector('.stolon-sidecar .stolon-dialog-close').click();
    await settle(50);
    opened.view.querySelectorAll('#proxyRoutes .stolon-table-row')[1].click();
    await settle(50);
    assert.equal(opened.dom.document.querySelector('.stolon-sidecar:not(.stolon-hidden) [data-role="trust"]'), null);
});

test('the Proxy section of Settings folds each group of settings into its own part with a tile', async function () {
    var opened = await openSettings({ Enabled: true, Advanced: {}, Visitors: { Enabled: true, HistoryDays: 90, Location: 'Country' } });
    var parts = opened.section.querySelectorAll('[data-part]');

    assert.equal(parts.length, 8);
    var icons = Array.prototype.map.call(parts, function (p) { return p.querySelector('.stolon-collapsible-tile').textContent; });
    assert.equal(new Set(icons).size, 8);
    assert.equal(opened.section.querySelectorAll('.stolon-subsection-title').length, 0);
    assert.ok(opened.section.querySelector('[data-part="HeaderLocations"] [data-field="CountryMode"]'));
});

test('a route to Jellyfin takes a local address, a wildcard certificate names its domain, and a route under another wildcard shows it uses that', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');
    var route = Object.assign({}, ROUTES[0], { Host: 'kelp.ink', LocalHost: 'home.kelp.ink', Certificate: { Mode: 'Automatic', Challenge: 'Dns', Wildcard: true } });
    var editor = proxy.createRouteEditor(route, { shared: bag, status: null, records: [], hostnames: [] });
    var field = function (name) { return editor.element.querySelector('[data-field="' + name + '"]'); };
    var hidden = function (node) { return node.closest('.stolon-hidden') !== null; };

    assert.equal(field('LocalHost').value, 'home.kelp.ink');
    assert.equal(hidden(field('LocalHost')), false);
    assert.equal(field('Certificate.Wildcard').checked, true);
    assert.match(field('Certificate.Wildcard').closest('.checkboxContainer, .inputContainer, div').parentNode.textContent, /Covers kelp\.ink and every name under it, for every route under kelp\.ink\. It is more secure/);
    var value = editor.getValue();
    assert.deepEqual([value.LocalHost, value.Certificate.Wildcard], ['home.kelp.ink', true]);
    assert.equal(proxy.upstreamText(value, bag.t), 'Jellyfin, and home.kelp.ink at home');

    field('Target').value = 'other';
    field('Target').dispatchEvent(new globalThis.Event('change'));
    assert.equal(hidden(field('LocalHost')), true);
    assert.equal(editor.getValue().LocalHost, '');

    var app = proxy.createRouteEditor(Object.assign({}, ROUTES[0], { Id: 'a', Host: 'app.kelp.ink' }), { shared: bag, status: { Id: 'a', SharedFrom: 'kelp.ink', Certificate: {}, Acme: {} }, records: [], hostnames: [] });
    var note = app.element.querySelector('[data-role="shared-certificate"]');
    assert.equal(note.textContent, 'Uses the wildcard certificate of kelp.ink.');
    assert.equal(hidden(note), false);
    assert.equal(hidden(app.element.querySelector('[data-field="Certificate.Mode"]')), true);
});

test('a route opens with its row badge beside the title', async function () {
    var opened = await openProxyPage();
    await openTrust(opened);
    var badge = opened.dom.document.querySelector('.stolon-sidecar .stolon-sidecar-badge');

    assert.ok(badge);
    assert.equal(badge.textContent, 'HTTPS');
});

test('a Settings save sends the block list and countries it loaded, so blocks made on the Visitors tab since stay', async function () {
    var opened = await openSettings({ Enabled: true, Advanced: { BlockedAddresses: ['203.0.113.7'], CountryMode: 'Block', Countries: ['CN'] }, Visitors: { Enabled: true, HistoryDays: 90, Location: 'Country' } });
    clickButton(opened.section, 'Save');
    await settle(50);

    var body = JSON.parse(posts(opened, 'Proxy/Settings')[0].data);
    assert.deepEqual(body.LoadedBlockedAddresses, ['203.0.113.7']);
    assert.deepEqual(body.LoadedCountries, ['CN']);
    assert.deepEqual(body.Advanced.BlockedAddresses, ['203.0.113.7']);
});

test('a refused Settings save saves no visitor history settings either', async function () {
    var page = installPage({ config: {} });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'settingsStatus' }), dom.el('div', { id: 'settingsSections' })]);
    dom.document.documentElement.appendChild(view);
    routeApi(page, {
        'GET Proxy/Settings': { Enabled: true, Advanced: {}, Visitors: { Enabled: true, HistoryDays: 90, Location: 'Country' } },
        'GET Proxy/Defaults': { Values: {} },
        'POST Proxy/Settings': new Error('refused'),
        'GET Ddns/Settings': {}
    });
    var mod = await loadScript('necto_settings.js');
    mod.default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    var section = view.querySelector('[data-tool="proxy"]');
    section.querySelector('[data-field="Visitors.HistoryDays"]').value = '30';
    clickButton(section, 'Save');
    await settle(50);

    assert.equal(posts({ page: page }, 'Proxy/Settings').length, 1);
    assert.equal(page.requests.filter(function (r) { return r.url === 'Proxy/Visitors/Settings'; }).length, 0);
});

test('a route opened on the page shows the preset values Proxy/Defaults gives', async function () {
    var low = Object.assign({}, PROFILE_VALUES, { LowMemory: { MaxBodyMb: 15, TimeoutSeconds: 100, MediaTimeoutMinutes: 45, BackendConnections: 24 } });
    var opened = await openProxyPage({ 'GET Proxy/Defaults': { Profiles: low } });
    opened.view.querySelectorAll('#proxyRoutes .stolon-table-row')[0].click();
    await settle(50);
    var sidecar = opened.dom.document.querySelector('.stolon-sidecar');
    var radios = Array.prototype.slice.call(sidecar.querySelectorAll('[data-field="Options.Profile"] input[type="radio"]'));
    radios.forEach(function (r) { r.checked = r.value === 'LowMemory'; });
    var radio = radios.find(function (r) { return r.value === 'LowMemory'; });
    radio.dispatchEvent(new globalThis.Event('change', { bubbles: true }));

    assert.match(sidecar.querySelector('[data-role="profile-summary"]').textContent, /15 MB/);
});

test('the Locations list is defined once and the Proxy page reads it from the sections module', async function () {
    var sections = await loadScript('necto_proxy_sections.js');
    var proxy = await loadScript('necto_proxy.js');

    assert.deepEqual(sections.LOCATIONS, ['Country', 'City', 'Off']);
    assert.equal(proxy.showsCity({ Settings: { Location: 1 } }), true);
});

test('leaving the page takes down its tabs and the tables in them, and coming back draws them again', async function () {
    var opened = await openProxyPage();
    clickButton(opened.view, 'Visitors');
    await settle(50);
    clickButton(opened.view, 'Checks');
    await settle(50);
    assert.ok(opened.view.querySelector('#proxyActivity'));
    assert.ok(opened.view.querySelector('[data-role="proxy-details"]'));

    opened.view.dispatchEvent(new globalThis.CustomEvent('viewhide'));
    assert.equal(opened.view.querySelector('#proxyTabs').children.length, 0);
    assert.equal(opened.view.querySelector('#proxyActivity'), null);
    assert.equal(opened.view.querySelector('[data-role="proxy-details"]'), null);
    assert.ok(opened.view.querySelector('#proxyRoutes'));

    opened.view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle(50);
    assert.equal(opened.view.querySelector('#proxyTabs').children.length, 1);
    assert.equal(opened.view.querySelectorAll('#proxyRoutes .stolon-table-row').length, 2);
});

test('the route cards keep the newest counts when an older answer lands last', async function () {
    var pending = [];
    var opened = await openProxyPage();
    routeApiByPath(opened.page, {
        'GET Proxy/Routes': { Routes: ROUTES, Status: [] },
        'GET Proxy/Status': { Enabled: true, Running: true, Routes: [], TakeoverPhase: 'Unmanaged' },
        'GET Proxy/Routes/All': function (options) {
            if (String(options.url).indexOf('take=1000') < 0) return { Items: routeRows(), TotalCount: 2 };
            return new Promise(function (resolve) { pending.push(resolve); });
        }
    });
    var tick = opened.timers.filter(function (x) { return x.ms === 10000; }).pop();
    tick.fn();
    await settle(50);
    tick.fn();
    await settle(50);
    assert.equal(pending.length, 2);

    pending[1]({ Items: [{ Route: ROUTES[0], State: 'Https' }], TotalCount: 1 });
    await settle(50);
    pending[0]({ Items: [{ Route: ROUTES[0], State: 'Off' }, { Route: ROUTES[1], State: 'Off' }], TotalCount: 2 });
    await settle(50);

    var cards = opened.view.querySelector('#proxyCards').textContent;
    assert.match(cards, /1\s*HTTPS/);
    assert.match(cards, /0\s*Off/);
});

test('a certificate upload sends the page language with the files, as every other request does', async function () {
    var bag = await strings();
    var proxy = await loadScript('necto_proxy.js');

    assert.deepEqual(proxy.uploadHeaders('abc', 'fr'), { 'Authorization': 'MediaBrowser Token="abc"', 'X-Jellyfin-Plugin-Language': 'fr' });
    var route = Object.assign({}, ROUTES[1], { Id: 'b', Certificate: { Mode: 'Pkcs12File' } });
    var editor = proxy.createRouteEditor(route, { shared: bag, status: null, records: [], hostnames: [], profiles: PROFILE_VALUES });
    assert.ok(editor.element.querySelector('[data-field="UploadCertificate"]').querySelector('input[type="file"]'));
    assert.equal(typeof editor.uploadInputs.certificate.getValue, 'function');
});

test('a page upload posts the picked files with the language header, and Download root frees its file link', async function () {
    var opened = await openProxyPage({
        'GET Proxy/Routes': { Routes: [ROUTES[0], Object.assign({}, ROUTES[1], { Enabled: true, Certificate: { Mode: 'Pkcs12File' } })], Status: [] },
        'GET Proxy/Certificate/Root': { Pem: '-----BEGIN CERTIFICATE-----', Fingerprint: 'AB:CD' }
    });
    var sent = [];
    globalThis.ApiClient.accessToken = function () { return 'tok'; };
    globalThis.fetch = function (url, init) { sent.push({ url: url, init: init }); return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ Status: [] }); } }); };
    var revoked = [];
    globalThis.URL.createObjectURL = function () { return 'blob:root'; };
    globalThis.URL.revokeObjectURL = function (u) { revoked.push(u); };
    opened.view.querySelectorAll('#proxyRoutes .stolon-table-row')[1].click();
    await settle(50);
    var sidecar = opened.dom.document.querySelector('.stolon-sidecar:not(.stolon-hidden)');
    var picker = sidecar.querySelector('[data-field="UploadCertificate"] input[type="file"]');
    Object.defineProperty(picker, 'files', { value: [new globalThis.File(['x'], 'media.pfx')], configurable: true });
    picker.dispatchEvent(new globalThis.Event('change', { bubbles: true }));
    sidecar.querySelector('[data-action="upload"]').click();
    await settle(50);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'Proxy/Routes/b/Certificate');
    assert.equal(sent[0].init.headers['X-Jellyfin-Plugin-Language'], 'en-us');

    var mode = sidecar.querySelector('[data-field="Certificate.Mode"]');
    mode.value = 'SelfSigned';
    mode.dispatchEvent(new globalThis.Event('change'));
    sidecar.querySelector('[data-action="root"]').click();
    await settle(50);
    // The page's clock holds timers, so the link's deferred release runs by hand.
    opened.timers.filter(function (x) { return !x.ms; }).forEach(function (x) { x.fn(); });
    assert.deepEqual(revoked, ['blob:root']);
});
