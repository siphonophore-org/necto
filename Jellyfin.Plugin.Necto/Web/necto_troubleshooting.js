// necto_troubleshooting.js
// The Troubleshooting tool. It draws one collapsible section per tool from the registry, with its checks and
// repairs.

import * as nectoModule from './configurationpage?name=necto_shared.js';
import './configurationpage?name=necto_groups_sections.js';
import './configurationpage?name=necto_wireguard_sections.js';
import './configurationpage?name=necto_scripts_sections.js';
import './configurationpage?name=necto_storage_sections.js';
import './configurationpage?name=necto_pages_sections.js';
import './configurationpage?name=necto_notifications_sections.js';
import './configurationpage?name=necto_invites_sections.js';
import './configurationpage?name=necto_ddns_sections.js';
import './configurationpage?name=necto_proxy_sections.js';
import './configurationpage?name=necto_requests_sections.js';

// default
// Wires the Troubleshooting tool: one collapsible section per tool that is on, with its checks and repairs.
//
// Inputs
// view [HTMLElement]: The tool's page.
export default function (view) {
    'use strict';

    var entries = [];

    // loadPage
    // Draws every section the first time the page shows after a hide, hides the section of each tool that is off, and
    // loads what each section of a tool that is on shows. The page waits for the configuration only, so one slow
    // section never holds the others.
    //
    // Inputs
    // shared [object]: The Necto helper bag.
    // page [object]: Stolon's page handle.
    //
    // Output
    // [Promise]: Settles once the configuration is read.
    function loadPage(shared, page) {
        if (!entries.length) entries = nectoModule.drawSections(view.querySelector('#troubleshootingSections'), 'troubleshooting', shared, page);
        nectoModule.openAskedSection(view, entries);
        return shared.getConfig().then(function (config) {
            entries.forEach(function (entry) {
                var on = nectoModule.toolIsOn(config, entry.key);
                if (entry.collapsible) entry.collapsible.element.classList.toggle('stolon-hidden', !on);
                if (on && entry.handle && entry.handle.load) entry.handle.load();
            });
        }, function () {
            entries.forEach(function (entry) { if (entry.handle && entry.handle.load) entry.handle.load(); });
        });
    }

    // hidePage
    // Stops every section's work each time the page hides. The sections are drawn again on the next show.
    function hidePage() {
        entries.splice(0).forEach(function (entry) { if (entry.handle && entry.handle.destroy) entry.handle.destroy(); });
    }

    nectoModule.createNectoPage(view, { page: 'necto_troubleshooting', load: loadPage, onHide: hidePage });
}
