// necto_security_sections.js
// The Security section of Settings, which this module adds to the registry when it loads.

import * as nectoModule from './configurationpage?name=necto_shared.js';

// LIMITS
// Each number of the section: its field, its strings, and its least, most, and first value, as the server clamps them.
export var LIMITS = [
    { field: 'WaitSeconds', label: 'SecurityLabelWait', help: 'SecurityHelpWait', min: 5, max: 60, fallback: 15 },
    { field: 'KeepMinutes', label: 'SecurityLabelKeep', help: 'SecurityHelpKeep', min: 1, max: 60, fallback: 10 },
    { field: 'IgnoreHours', label: 'SecurityLabelIgnore', help: 'SecurityHelpIgnore', min: 1, max: 720, fallback: 24 }
];

// Ids for fields, so two sections never share one.
var fieldSeq = 0;

// readLimit
// Reads a number from a field, within its limits, or its first value when it is not a number.
//
// Inputs
// value [string]: What the field holds.
// limit [object]: An entry of LIMITS.
//
// Output
// [number]: The number.
export function readLimit(value, limit) {
    var n = parseInt(value, 10);
    return isNaN(n) ? limit.fallback : Math.min(limit.max, Math.max(limit.min, n));
}

// buildSettings
// Fills the Security section of Settings: its switch, how long a sign-in and a request wait, and how long Ignore lasts.
//
// Inputs
// content [HTMLElement]: The section's content.
// ctx [object]: shared is the Necto helper bag.
//
// Output
// [object]: A handle with load(config) and apply(config).
function buildSettings(content, ctx) {
    var t = ctx.shared.t;
    var enabled = nectoModule.createSectionSwitch({ label: t.tr('SecurityLabelEnable'), help: t.tr('SecurityHelpEnabled'), field: 'Enabled' });
    var fields = LIMITS.map(function (limit) {
        fieldSeq += 1;
        return nectoModule.createInputField({
            label: t.tr(limit.label), help: t.tr(limit.help), id: 'necto-security-' + limit.field + '-' + fieldSeq,
            field: limit.field, type: 'number', min: limit.min, max: limit.max
        });
    });
    content.appendChild(enabled.element);
    content.appendChild(nectoModule.createPart(t, 'HeaderLimits', 'hourglass_top', fields.map(function (f) { return f.element; })));

    return {
        load: function (config) {
            var s = config.Security || {};
            enabled.input.checked = !!s.Enabled;
            LIMITS.forEach(function (limit, i) { fields[i].input.value = String(s[limit.field] || limit.fallback); });
        },
        apply: function (config) {
            config.Security = config.Security || {};
            config.Security.Enabled = !!enabled.input.checked;
            LIMITS.forEach(function (limit, i) { config.Security[limit.field] = readLimit(fields[i].input.value, limit); });
        }
    };
}

nectoModule.registerSection('settings', 'security', { build: buildSettings });
