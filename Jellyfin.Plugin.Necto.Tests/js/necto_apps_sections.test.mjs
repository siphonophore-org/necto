// necto_apps_sections.test.mjs
// Tests the Apps section of Settings: the style every app shares, and its live preview.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPage, loadScript, pageView, routeApi, settle } from './support.mjs';

// openSettings
// Shows Settings over a config, and finds the Apps section.
async function openSettings(config) {
    var page = installPage({ config: config });
    var dom = page.dom;
    var view = pageView(dom, [dom.el('div', { id: 'settingsStatus' }), dom.el('div', { id: 'settingsSections' })]);
    dom.document.documentElement.appendChild(view);
    var saved = [];
    globalThis.ApiClient.updatePluginConfiguration = function (id, next) { saved.push(JSON.parse(JSON.stringify(next))); return Promise.resolve(); };
    routeApi(page, {});
    (await loadScript('necto_settings.js')).default(view);
    view.dispatchEvent(new globalThis.CustomEvent('viewshow'));
    await settle();
    return { saved: saved, section: view.querySelector('[data-tool="apps"]') };
}

// texts
// Reads the text of every match.
function texts(root, selector) {
    return Array.from(root.querySelectorAll(selector)).map(function (e) { return e.textContent; });
}

test('the Apps section of Settings folds the shared style into parts, and saves the look picked', async function () {
    var opened = await openSettings({ Apps: { Enabled: true, Style: { Theme: 'Light' } } });
    var section = opened.section;
    assert.deepEqual(texts(section, '[data-part] .stolon-collapsible-title'), ['Colors', 'Text and fonts', 'Corners', 'Cards', 'Indicators', 'Item page', 'Tab bar', 'Player']);
    assert.equal(section.querySelector('[data-part="AppsHeaderColors"] select').value, 'Light');
    assert.equal(section.querySelector('iframe').getAttribute('src'), 'apps/preview/');

    var preset = section.querySelector('select');
    assert.equal(preset.value, 'Custom');
    preset.value = 'Midnight';
    preset.dispatchEvent(new globalThis.CustomEvent('change'));
    Array.from(section.querySelectorAll('button')).find(function (b) { return b.textContent.includes('Save'); }).click();
    await settle(50);

    var { PRESETS, styleOf } = await loadScript('necto_app_style.js');
    assert.equal(opened.saved[0].Apps.Enabled, true);
    assert.deepEqual(opened.saved[0].Apps.Style, styleOf(PRESETS.Midnight[1]));
});

test('the preview waits until Apps is on, since the server serves none while it is off', async function () {
    var opened = await openSettings({ Apps: { Enabled: false } });
    assert.equal(opened.section.querySelector('iframe').getAttribute('src'), null);
    assert.ok(opened.section.querySelector('.necto-apps-phone').classList.contains('stolon-hidden'));
});
