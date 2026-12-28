// necto_apps_sections.js
// The Apps section of Settings, which this module adds to the registry when it loads.

import * as nectoModule from './configurationpage?name=necto_shared.js';
import { newApp } from './configurationpage?name=necto_apps_model.js';
import { SYMBOLS } from './configurationpage?name=necto_app_icons.js';
import { createAppPreview, createStyleFields } from './configurationpage?name=necto_apps_style.js';

var h = nectoModule.h;

// buildSettings
// Fills the Apps section of Settings: the switch that turns the tool on or off, and the style every app shares beside a
// preview of it.
//
// Inputs
// content [HTMLElement]: The section's content.
// ctx [object]: shared is the Necto helper bag, and page the page's handle.
//
// Output
// [object]: A handle with load(config), apply(config), and save().
function buildSettings(content, ctx) {
    var shared = ctx.shared;
    var t = shared.t;
    // The app the preview shows, which is the first one, or a template while there is none.
    var app = null;
    var enabled = nectoModule.createSectionSwitch({ label: t.tr('AppsLabelEnable'), help: t.tr('AppsHelpEnabled'), field: 'Enabled' });
    var style = createStyleFields({ t: t, color: function () { return app ? app.Color : '#00a4dc'; }, onChange: function () { preview.update(); } });
    var preview = createAppPreview({ t: t, address: ApiClient.getUrl('apps/preview/'), read: readPreview });
    var phone = h('div', { class: 'necto-apps-phone stolon-hidden' }, [h('div', { class: 'necto-apps-label', text: t.tr('AppsHeaderLivePreview') }), preview.element]);
    content.appendChild(enabled.element);
    content.appendChild(h('div', { class: 'necto-apps-builder' }, [
        h('div', { class: 'necto-apps-label', text: t.tr('AppsHeaderStyle') }),
        h('div', { class: 'fieldDescription', text: t.tr('AppsHelpSharedStyle') }),
        h('div', { class: 'necto-apps-columns' }, [style.element, phone])
    ]));
    if (ctx.page && ctx.page.addCleanup) ctx.page.addCleanup(preview.destroy);

    // readPreview
    // Reads what the preview shows. It asks for the app the first time, once the preview is on screen.
    function readPreview() {
        if (app) return { app: Object.assign({}, app, { Style: style.getValue() }), screenId: app.Screens[0].Id };
        shared.request('Necto/Apps').then(function (list) {
            return list.length ? shared.request('apps/' + list[0].Slug + '/layout') : null;
        }).catch(function () { return null; }).then(function (found) {
            app = found || Object.assign(newApp(t.tr('AppsHeaderLivePreview'), [], 'MoviesAndShows', function (key) { return t.tr(key); }), { Symbols: SYMBOLS });
            preview.update();
        });
        return null;
    }

    // showPreview
    // Shows the preview while Apps is on, since the server serves no app's page while it is off.
    function showPreview(on) {
        phone.classList.toggle('stolon-hidden', !on);
        if (on) preview.open();
    }

    function apply(config) {
        config.Apps = Object.assign({}, config.Apps, { Enabled: enabled.getValue(), Style: style.getValue() });
    }

    return {
        load: function (config) {
            var apps = config.Apps || {};
            enabled.setValue(!!apps.Enabled);
            style.setValue(apps.Style);
            showPreview(!!apps.Enabled);
            preview.update();
        },
        apply: apply,
        save: function () {
            return shared.saveConfigWith(apply).then(function (config) { showPreview(config.Apps.Enabled); });
        }
    };
}

nectoModule.registerSection('settings', 'apps', { build: buildSettings });
