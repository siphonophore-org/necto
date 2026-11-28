// necto_notifications_sections.js
// The Notifications sections of Settings and Troubleshooting, which this module adds to the registry when it loads.

import * as nectoModule from './configurationpage?name=necto_shared.js';

var h = nectoModule.h;

// The kinds an administrator may add, by the number the server keeps them as.
export var CHANNEL_KINDS = { Discord: 0, Webhook: 1, Email: 2, Administrators: 3, ActivityLog: 4 };
var KIND_NAMES = ['Discord', 'Webhook', 'Email', 'Administrators', 'ActivityLog'];

// KIND_KEYS
// The string key of each kind's name, and of the button that adds one.
export var KIND_KEYS = { Discord: 'NotificationsKindDiscord', Webhook: 'LabelWebhook', Email: 'NotificationsKindEmail', Administrators: 'NotificationsKindAdministrators', ActivityLog: 'NotificationsKindActivityLog' };
// CHOICE_HELP
// The line under each kind of channel when Add channel asks which to add.
var CHOICE_HELP = { Discord: 'NotificationsChoiceDiscordHelp', Webhook: 'NotificationsChoiceWebhookHelp', Email: 'NotificationsChoiceEmailHelp' };

// KIND_ICONS
// The icon of each kind of channel's row.
var KIND_ICONS = { Discord: 'forum', Webhook: 'webhook', Email: 'mail', Administrators: 'admin_panel_settings', ActivityLog: 'history' };

// kindName
// Reads a channel's kind, which the server may send as its number or its name.
//
// Inputs
// kind [number|string]: The kind.
//
// Output
// [string]: The kind's name.
export function kindName(kind) {
    return typeof kind === 'number' ? (KIND_NAMES[kind] || 'Webhook') : (KIND_NAMES.indexOf(kind) >= 0 ? kind : 'Webhook');
}

// isBuiltIn
// Tells whether a channel is one Necto keeps, which cannot be removed or renamed.
//
// Inputs
// channel [object]: The channel.
//
// Output
// [boolean]: Whether it is Administrators or the activity log.
export function isBuiltIn(channel) {
    var kind = kindName(channel.Kind);
    return kind === 'Administrators' || kind === 'ActivityLog';
}

// newChannel
// Builds an added channel of a kind, on, with no events, and its posts carrying what POST_FIELDS gives by default.
//
// Inputs
// kind [string]: Discord, Webhook, or Email.
// name [string]: Its name.
//
// Output
// [object]: The channel.
export function newChannel(kind, name) {
    var channel = { Id: '', Name: name, Kind: CHANNEL_KINDS[kind], Enabled: true, AllEvents: false, EventKeys: [], Url: '', Headers: '', Username: '', AvatarUrl: '', UseCustomBody: false, Body: '', Recipients: '' };
    POST_FIELDS.forEach(function (f) { channel[f.key] = f.fallback; });
    return channel;
}

// channelTitle
// Names a channel in the editor's list.
//
// Inputs
// channel [object]: The channel.
// t [object]: The strings.
//
// Output
// [string]: The name.
export function channelTitle(channel, t) {
    var kind = kindName(channel.Kind);
    if (kind === 'Administrators') return t.tr('LabelAdministrators');
    if (kind === 'ActivityLog') return t.tr('NotificationsChannelActivityLog');
    return channel.Name || t.tr(KIND_KEYS[kind]);
}

// eventsLine
// Says which events a channel picks, in one line.
//
// Inputs
// channel [object]: The channel.
// shared [object]: The Necto helper bag.
//
// Output
// [string]: The line.
export function eventsLine(channel, shared) {
    if (channel.AllEvents) return shared.t.tr('NotificationsEveryEvent');
    var count = (channel.EventKeys || []).length;
    return count === 0 ? shared.t.tr('NotificationsNoEvents') : shared.t.plural(count, 'NotificationsEventCountOne', 'NotificationsEventCountMany');
}

// clearButton
// Builds the button that clears a stored secret on the next save, placed under its field.
//
// Inputs
// wrap [HTMLElement]: The field's element.
// t [object]: The strings.
//
// Output
// [HTMLButtonElement]: The button, for bindSecretField's clearButton.
function clearButton(wrap, t) {
    var button = h('button', { is: 'emby-button', type: 'button', class: 'raised stolon-button stolon-secondary stolon-small', 'data-action': 'clear-secret' }, [h('span', { text: t.tr('ButtonClear') })]);
    wrap.appendChild(button);
    return button;
}

// sendCards
// Counts the sends in the log that went and those that failed, as the cards over the section. A log not read yet shows
// dashes.
//
// Inputs
// log [object[]]: What Notifications/Log answered, or null while it is not read.
// t [object]: The strings.
//
// Output
// [object[]]: The Sent and Failed cards.
export function sendCards(log, t) {
    var failed = Array.isArray(log) ? log.filter(function (e) { return !e.Ok; }).length : '–';
    var sent = Array.isArray(log) ? log.length - failed : '–';
    return [
        { count: sent, label: t.tr('StateSent'), color: 'green' },
        { count: failed, label: t.tr('LabelFailed'), color: 'red' }
    ];
}

// testButton
// Builds a Test button that sends a test through one channel and reports what happened on the section's line.
//
// Inputs
// shared [object]: The Necto helper bag.
// text [string]: The button's text.
// channelId [function]: Gives the id of the channel to test, or empty while it is not saved.
// name [function]: Gives the channel's name, for the report.
// report [function]: Shows a result, with true for a failure.
//
// Output
// [HTMLButtonElement]: The button.
export function testButton(shared, text, channelId, name, report) {
    var button = h('button', { is: 'emby-button', type: 'button', class: 'raised stolon-button stolon-secondary', 'data-action': 'test' }, [h('span', { text: text })]);
    button.addEventListener('click', function (e) {
        e.stopPropagation();
        sendTest(shared, channelId(), name(), report, button);
    });
    return button;
}

// sendTest
// Sends a test through a saved channel and reports what came of it, with the button off while it goes.
//
// Inputs
// shared [object]: The Necto helper bag.
// id [string]: The channel's id, or empty while it is not saved.
// name [string]: The channel's name, for the report.
// report [function]: Shows a result, with true for a failure.
// button [HTMLButtonElement]: The button that sent it, or null.
//
// Output
// [Promise]: Resolves once the result shows.
export function sendTest(shared, id, name, report, button) {
    var t = shared.t;
    if (!id) { report(t.tr('NotificationsErrorTestUnsaved'), true); return Promise.resolve(); }
    if (button) button.disabled = true;
    return shared.request('Notifications/Channels/' + encodeURIComponent(id) + '/Test', 'POST').then(function (result) {
        report(name + ': ' + ((result && result.Message) || ''), !(result && result.Ok));
    }).catch(function (err) {
        return shared.errorText(err, t.tr('NotificationsErrorTest')).then(function (msg) { report(msg, true); });
    }).then(function () { if (button) button.disabled = false; });
}

// buildSettings
// Fills the Notifications section of Settings: the sends that went and failed, the user channels with a test for
// each, the server's address and push contact, the email server, and the administrators' channels, each edited in a
// sidecar and tested from its row, then the send log and the browsers. It saves through Notifications/Settings, so no
// secret reaches the page.
//
// Inputs
// content [HTMLElement]: The section's content.
// ctx [object]: shared is the Necto helper bag, and page the page handle.
//
// Output
// [object]: A handle with load, apply, save, and destroy.
function buildSettings(content, ctx) {
    var shared = ctx.shared;
    var t = shared.t;
    var settings = null;
    var events = [];
    var list = null;
    var status = h('div', { class: 'stolon-status-text', role: 'status' });
    var cards = h('div', { class: 'stolon-cards stolon-even', 'data-role': 'send-cards' });
    var builtIn = {};
    var sendLog = createSendLog(shared);
    // report
    // Shows a test's result on the section's status line.
    var report = function (message, isError) { shared.setStatus(status, message, !!isError, { timeout: 10000 }); };

    var browsers = nectoModule.createCheckboxField({ label: t.tr('LabelBrowserNotifications'), help: t.tr('NotificationsBrowsersHelp'), field: 'BrowserNotifications' });
    var apps = nectoModule.createCheckboxField({ label: t.tr('NotificationsChannelApps'), help: t.tr('NotificationsAppsHelp'), field: 'JellyfinMessages' });
    var server = nectoModule.createInputField({ label: t.tr('NotificationsLabelServerUrl'), help: t.tr('NotificationsServerUrlHelp'), placeholder: 'https://jellyfin.example.com', field: 'ServerUrl' });
    var contact = nectoModule.createInputField({ label: t.tr('NotificationsLabelPushContact'), help: t.tr('NotificationsPushContactHelp'), placeholder: 'mailto:admin@example.com', field: 'PushContact' });
    var smtpOn = nectoModule.createCheckboxField({ label: t.tr('NotificationsLabelSmtpEnabled'), help: t.tr('NotificationsSmtpEnabledHelp'), field: 'Smtp.Enabled' });
    var host = nectoModule.createInputField({ label: t.tr('NotificationsLabelSmtpHost'), placeholder: 'smtp.example.com', field: 'Smtp.Host' });
    var port = nectoModule.createInputField({ label: t.tr('NotificationsLabelSmtpPort'), type: 'number', min: '1', field: 'Smtp.Port', help: t.tr('NotificationsSmtpPortHelp') });
    var tls = nectoModule.createCheckboxField({ label: t.tr('NotificationsLabelSmtpTls'), help: t.tr('NotificationsSmtpTlsHelp'), field: 'Smtp.UseTls' });
    var user = nectoModule.createInputField({ label: t.tr('NotificationsLabelSmtpUser'), field: 'Smtp.Username', help: t.tr('NotificationsSmtpUserHelp') });
    var password = nectoModule.createSecretField({ label: t.tr('NotificationsLabelSmtpPassword'), field: 'Smtp.Password', clearText: t.tr('ButtonClear') });
    password.clear.addEventListener('click', function () { changed(); });
    var from = nectoModule.createInputField({ label: t.tr('NotificationsLabelFromAddress'), type: 'email', placeholder: 'jellyfin@example.com', field: 'Smtp.FromAddress' });
    var fromName = nectoModule.createInputField({ label: t.tr('NotificationsLabelFromName'), placeholder: 'Jellyfin', field: 'Smtp.FromName' });
    // The server's fields show only while email is on.
    var smtpFields = h('div', { class: 'stolon-stack stolon-indent', 'data-role': 'smtp-fields' }, [host.element, port.element, tls.element, user.element, password.element, from.element, fromName.element]);
    smtpOn.input.addEventListener('change', function () { shared.setVisible(smtpFields, smtpOn.input.checked); });
    var logDays = nectoModule.createInputField({ label: t.tr('NotificationsLabelLogDays'), type: 'number', min: '1', max: '365', field: 'LogDays', help: t.tr('NotificationsLogDaysHelp') });
    sendLog.place(logDays.element);
    var listBox = h('div', { id: 'notificationChannels', 'data-role': 'channels' });
    var rows = [];

    // A browser offers notifications only over HTTPS, so the option shows only there.
    var secure = nectoModule.isSecurePage();
    browsers.element.classList.toggle('stolon-hidden', !secure);
    var userTests = h('div', { class: 'stolon-button-row', 'data-role': 'user-tests' }, [
        secure ? testButton(shared, t.tr('NotificationsButtonTestBrowsers'), function () { return builtIn.Browsers; }, function () { return t.tr('LabelBrowserNotifications'); }, report) : null,
        testButton(shared, t.tr('NotificationsButtonTestApps'), function () { return builtIn.Apps; }, function () { return t.tr('NotificationsChannelApps'); }, report)
    ]);

    [
        status,
        cards,
        h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderUsers') }),
        h('div', { class: 'fieldDescription', text: t.tr('NotificationsUsersHelp') }),
        browsers.element, apps.element, userTests,
        h('h3', { class: 'stolon-subsection-title', text: t.tr('HeaderLinks') }),
        server.element, contact.element,
        h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderEmail') }),
        smtpOn.element, smtpFields,
        h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderChannels') }),
        h('div', { class: 'fieldDescription', text: t.tr('NotificationsChannelsHelp') }),
        listBox
    ].concat(sendLog.elements).forEach(function (node) { content.appendChild(node); });

    // changed
    // Tells the section's Save Bar that something changed outside its fields.
    function changed() {
        content.dispatchEvent(new CustomEvent('change', { bubbles: true }));
    }

    // drawChannels
    // Draws the administrators' channels in a table like every other list, each row with its kind, its events, On
    // or Off, and Test, and opening its editor. Add channel asks for the kind first.
    function drawChannels() {
        rows = (settings.Channels || []).map(function (c, i) {
            return { id: String(i), channel: c };
        });
        if (list) { list.refresh(); return; }
        list = nectoModule.createToolTable(content, shared, {
            containerId: 'notificationChannels',
            rows: function () { return rows; },
            idKey: 'id',
            search: t.tr('NotificationsSearchChannels'),
            empty: { message: t.tr('NotificationsEmptyChannels'), filteredMessage: t.tr('NotificationsEmptyChannelsMatch') },
            title: function (row) { return channelTitle(row.channel, t); },
            lines: function (row) { return [t.tr(KIND_KEYS[kindName(row.channel.Kind)]), eventsLine(row.channel, shared)]; },
            icon: function (row) { return KIND_ICONS[kindName(row.channel.Kind)] || 'send'; },
            status: function (row) { return row.channel.Enabled ? { label: t.tr('StateOn'), color: 'green' } : { label: t.tr('Off'), color: 'gray' }; },
            buttons: function () { return [{ action: 'test', icon: 'send', label: t.tr('ButtonTest') }]; },
            onButton: function (action, row, button) { sendTest(shared, row.channel.Id, channelTitle(row.channel, t), report, button); },
            add: [{ id: 'btnAddChannel', icon: 'add', text: t.tr('NotificationsButtonAddChannel'), onClick: pickKind }],
            onRowClick: function (row) { openChannel(row.channel, false); }
        });
        list.load();
    }

    // pickKind
    // Asks which kind of channel to add, the way Add script asks how a script starts, then opens its editor.
    function pickKind() {
        var group = h('div', { class: 'stolon-choice-group', role: 'radiogroup', 'aria-label': t.tr('NotificationsButtonAddChannel') });
        ['Discord', 'Webhook', 'Email'].forEach(function (kind, i) {
            group.appendChild(h('label', { class: 'stolon-choice' }, [
                h('input', { type: 'radio', name: 'necto-channel-kind', value: kind, checked: i === 0 }),
                h('span', { class: 'stolon-choice-name', text: t.tr(KIND_KEYS[kind]) }),
                h('span', { class: 'stolon-choice-text', text: t.tr(CHOICE_HELP[kind]) })
            ]));
        });
        var choices = nectoModule.createChoiceGroup(group);
        nectoModule.openSidecar({
            title: t.tr('NotificationsButtonAddChannel'),
            body: group,
            page: ctx.page,
            buttons: [{
                text: t.tr('Next'), className: 'raised stolon-button stolon-primary', action: function (close) {
                    var kind = choices.get() || 'Discord';
                    close();
                    openChannel(newChannel(kind, t.tr(KIND_KEYS[kind])), true);
                }
            }],
            onClose: function () { choices.destroy(); }
        });
    }

    // openChannel
    // Opens a channel in an editor sidecar. Done keeps the changes in the section until Save.
    function openChannel(channel, isNew) {
        var editor = createChannelEditor(JSON.parse(JSON.stringify(channel)), { shared: shared, events: events, smtpSet: !!(smtpOn.input.checked && host.input.value && from.input.value) });
        nectoModule.openEditorSidecar({
            title: isNew ? t.tr('NotificationsTitleNewChannel') : channelTitle(channel, t),
            body: editor.element,
            page: ctx.page,
            isNew: isNew || isBuiltIn(channel),
            serialize: function () { return JSON.stringify(editor.getValue()); },
            saveText: t.tr('ButtonDone'),
            deleteText: t.tr('ButtonRemove'),
            actions: kindName(channel.Kind) === 'Administrators' ? [] : [{ text: t.tr('Preview'), onClick: function () { editor.preview(); } }],
            onSave: function () {
                var problem = editor.validate();
                if (problem) { editor.setStatus(t.tr(problem), true); return false; }
                var value = editor.getValue();
                var at = settings.Channels.indexOf(channel);
                if (at >= 0) settings.Channels[at] = value; else settings.Channels.push(value);
                drawChannels();
                changed();
                return true;
            },
            onDelete: function (close) {
                nectoModule.confirmDialog(t.tr('NotificationsConfirmRemove'), { title: t.format('TitleRemoveName', channelTitle(channel, t)), confirmText: t.tr('ButtonRemove'), destructive: true }).then(function (ok) {
                    if (!ok) return;
                    settings.Channels = settings.Channels.filter(function (c) { return c !== channel; });
                    drawChannels();
                    changed();
                    close('deleted');
                });
            },
            onClose: function () { editor.destroy(); }
        });
    }

    // fill
    // Writes the settings into the fields.
    function fill() {
        browsers.input.checked = settings.BrowserNotifications !== false;
        apps.input.checked = settings.JellyfinMessages !== false;
        server.input.value = settings.ServerUrl || '';
        contact.input.value = settings.PushContact || '';
        var smtp = settings.Smtp || {};
        // A server set before the switch counts as on while it has a host.
        smtpOn.input.checked = smtp.Enabled === true || (smtp.Enabled == null && !!smtp.Host);
        shared.setVisible(smtpFields, smtpOn.input.checked);
        logDays.input.value = String(settings.LogDays || 30);
        host.input.value = smtp.Host || '';
        port.input.value = String(smtp.Port || 587);
        tls.input.checked = smtp.UseTls !== false;
        user.input.value = smtp.Username || '';
        from.input.value = smtp.FromAddress || '';
        fromName.input.value = smtp.FromName || '';
        password.setStored(smtp.Password === nectoModule.SECRET_KEPT || !!smtp.Password);
        drawChannels();
    }

    // read
    // Reads the fields back into the settings.
    function read() {
        var out = JSON.parse(JSON.stringify(settings));
        out.BrowserNotifications = !!browsers.input.checked;
        out.JellyfinMessages = !!apps.input.checked;
        out.ServerUrl = server.input.value.trim();
        out.PushContact = contact.input.value.trim();
        out.LogDays = Math.min(365, Math.max(1, parseInt(logDays.input.value, 10) || 30));
        out.Smtp = {
            Enabled: !!smtpOn.input.checked,
            Host: host.input.value.trim(),
            Port: parseInt(port.input.value, 10) || 587,
            UseTls: !!tls.input.checked,
            Username: user.input.value.trim(),
            Password: password.getValue(),
            FromAddress: from.input.value.trim(),
            FromName: fromName.input.value.trim()
        };
        return out;
    }

    return {
        load: function () {
            shared.renderCards(cards, sendCards(null, t));
            shared.request('Notifications/Log').then(function (log) {
                shared.renderCards(cards, sendCards(Array.isArray(log) ? log : [], t));
            }).catch(function () { /* the dashes stay */ });
            sendLog.load();
            shared.request('Notifications/Channels').then(function (channels) {
                (Array.isArray(channels) ? channels : []).forEach(function (c) { if (c.Kind === 'Browsers' || c.Kind === 'Apps') builtIn[c.Kind] = c.Id; });
            }).catch(function () { /* the user tests say the channel is not saved */ });
            return Promise.all([shared.request('Notifications/Settings'), shared.request('Notifications/Events').catch(function () { return []; })]).then(function (answers) {
                settings = answers[0] || {};
                settings.Channels = Array.isArray(settings.Channels) ? settings.Channels : [];
                settings.Smtp = settings.Smtp || {};
                events = Array.isArray(answers[1]) ? answers[1] : [];
                fill();
            }).catch(function (err) {
                return shared.errorText(err, t.tr('NotificationsErrorLoadSettings')).then(function (text) { shared.setStatus(status, text, true); });
            });
        },
        apply: function () { },
        save: function () {
            if (!settings) return Promise.reject(new Error(t.tr('NotificationsErrorLoadSettings')));
            return shared.request('Notifications/Settings', 'PUT', read()).then(function (saved) {
                settings = saved || settings;
                fill();
            }).catch(function (err) {
                return shared.errorText(err, t.tr('NotificationsErrorSaveSettings')).then(function (text) { throw new Error(text); });
            });
        },
        destroy: function () {
            if (list) { list.destroy(); list = null; }
            sendLog.destroy();
        }
    };
}

// bodyPlaceholders
// Lists the placeholders a custom body takes, each with what it holds.
//
// Inputs
// t [object]: The strings.
//
// Output
// [string[][]]: Each placeholder's name and description.
export function bodyPlaceholders(t) {
    return ['title', 'body', 'event', 'eventName', 'level', 'link', 'time', 'color', 'serverURL', 'userId'].map(function (name) {
        return [name, t.tr(PLACEHOLDER_KEYS[name])];
    });
}

var PLACEHOLDER_KEYS = {
    title: 'NotificationsPlaceholderTitle', body: 'NotificationsPlaceholderBody', event: 'NotificationsPlaceholderEvent',
    eventName: 'NotificationsPlaceholderEventName', level: 'NotificationsPlaceholderLevel', link: 'NotificationsPlaceholderLink',
    time: 'NotificationsPlaceholderTime', color: 'NotificationsPlaceholderColor', serverURL: 'NotificationsPlaceholderServer', userId: 'NotificationsPlaceholderUser'
};

// POST_FIELDS
// What a post about a request or an issue can carry, each with its setting, its label key, and its default.
export var POST_FIELDS = [
    { key: 'ShowPoster', label: 'Poster', fallback: true },
    { key: 'ShowOverview', label: 'Overview', fallback: true },
    { key: 'ShowRequester', label: 'NotificationsFieldPerson', fallback: false },
    { key: 'ShowJoined', label: 'RequestsLabelJoined', fallback: false },
    { key: 'ShowSeasons', label: 'HeaderSeasons', fallback: true },
    { key: 'ShowNote', label: 'LabelNotes', fallback: true },
    { key: 'ShowTime', label: 'LabelTime', fallback: true },
    { key: 'ShowRecord', label: 'NotificationsFieldRecord', fallback: true }
];

// postFields
// Lists the post fields a kind of channel offers: every one for a webhook, all but the whole record for Discord, and
// only the requester for email, which sends the event's words alone.
//
// Inputs
// kind [string]: The channel's kind.
//
// Output
// [object[]]: The fields, as POST_FIELDS lists them.
export function postFields(kind) {
    if (kind === 'Webhook') return POST_FIELDS.slice();
    if (kind === 'Discord') return POST_FIELDS.filter(function (f) { return f.key !== 'ShowRecord'; });
    if (kind === 'Email') return POST_FIELDS.filter(function (f) { return f.key === 'ShowRequester'; });
    return [];
}

// createChannelEditor
// Builds the body of an administrators' channel's sidecar: its name and switch, what it sends to, and its events.
//
// Inputs
// channel [object]: The channel, a copy the editor may change.
// ctx [object]: shared is the Necto helper bag, events every event, and smtpSet whether an SMTP server is set.
//
// Output
// [object]: A handle with element, getValue, validate, setStatus, preview, and destroy.
export function createChannelEditor(channel, ctx) {
    var shared = ctx.shared;
    var t = shared.t;
    var kind = kindName(channel.Kind);
    var handles = [];
    var readers = [];
    var status = h('div', { class: 'stolon-status-text', role: 'status' });
    var previewBox = h('div', { 'data-role': 'preview' });
    var root = h('div', { 'data-role': 'channel-editor', 'data-kind': kind }, [status]);

    if (!isBuiltIn(channel)) {
        var name = nectoModule.createInputField({ label: t.tr('LabelName'), value: channel.Name, field: 'Name' });
        root.appendChild(name.element);
        readers.push(function (out) { out.Name = name.input.value.trim(); });
    }

    var on = nectoModule.createCheckboxField({ label: t.tr('NotificationsLabelChannelOn'), checked: channel.Enabled !== false, field: 'Enabled' });
    root.appendChild(on.element);
    readers.push(function (out) { out.Enabled = !!on.input.checked; });

    if (kind === 'Discord' || kind === 'Webhook') {
        var url = nectoModule.createInputField({ label: t.tr(kind === 'Discord' ? 'NotificationsLabelDiscordUrl' : 'LabelWebhookAddress'), placeholder: kind === 'Discord' ? 'https://discord.com/api/webhooks/...' : 'https://hooks.example.com/jellyfin', field: 'Url', help: t.tr('NotificationsUrlHelp') });
        root.appendChild(url.element);
        nectoModule.bindSecretField(url.input, channel.Url === nectoModule.SECRET_KEPT);
        readers.push(function (out) { out.Url = nectoModule.readSecretField(url.input); });
        if (kind === 'Discord') {
            var username = nectoModule.createInputField({ label: t.tr('NotificationsLabelDiscordName'), placeholder: 'Jellyfin', value: channel.Username, field: 'Username' });
            var avatar = nectoModule.createInputField({ label: t.tr('NotificationsLabelDiscordAvatar'), placeholder: 'https://example.com/avatar.png', value: channel.AvatarUrl, field: 'AvatarUrl' });
            root.appendChild(username.element);
            root.appendChild(avatar.element);
            readers.push(function (out) { out.Username = username.input.value.trim(); out.AvatarUrl = avatar.input.value.trim(); });
        } else {
            var headers = nectoModule.createTextareaField({ label: t.tr('NotificationsLabelHeaders'), field: 'Headers', help: t.tr('NotificationsHeadersHelp') });
            root.appendChild(headers.element);
            nectoModule.bindSecretField(headers.input, channel.Headers === nectoModule.SECRET_KEPT, { clearButton: clearButton(headers.element, t) });
            readers.push(function (out) { out.Headers = nectoModule.readSecretField(headers.input); });
        }
        var custom = nectoModule.createCheckboxField({ label: t.tr('NotificationsLabelCustomBody'), help: t.tr('NotificationsCustomBodyHelp'), checked: channel.UseCustomBody, field: 'UseCustomBody' });
        var body = nectoModule.createTextareaField({ label: t.tr('LabelBody'), value: channel.Body, field: 'Body', help: t.tr('NotificationsBodyHelp') });
        var hint = h('div');
        hint.innerHTML = nectoModule.placeholderHint(bodyPlaceholders(t));
        while (hint.firstChild) body.element.appendChild(hint.firstChild);
        nectoModule.bindPlaceholders(body.element);
        var indent = h('div', { class: 'stolon-indent' }, [body.element]);
        root.appendChild(custom.element);
        root.appendChild(indent);
        var reveal = function () { indent.classList.toggle('stolon-hidden', !custom.input.checked); };
        custom.input.addEventListener('change', reveal);
        reveal();
        readers.push(function (out) { out.UseCustomBody = !!custom.input.checked; out.Body = body.input.value; });
    } else if (kind === 'Email') {
        if (!ctx.smtpSet) root.appendChild(h('div', { class: 'stolon-warn', text: t.tr('NotificationsResultNoSmtp') }));
        var recipients = nectoModule.createTextareaField({ label: t.tr('NotificationsLabelRecipients'), value: channel.Recipients, field: 'Recipients', help: t.tr('NotificationsRecipientsHelp'), placeholder: 'admin@example.com' });
        root.appendChild(recipients.element);
        readers.push(function (out) { out.Recipients = recipients.input.value; });
    } else if (kind === 'Administrators') {
        root.appendChild(h('div', { class: 'fieldDescription', text: t.tr('NotificationsAdministratorsHelp') }));
    } else {
        root.appendChild(h('div', { class: 'fieldDescription', text: t.tr('NotificationsActivityLogHelp') }));
    }

    var shows = postFields(kind);
    if (shows.length > 0) {
        root.appendChild(h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderPostFields') }));
        root.appendChild(h('div', { class: 'fieldDescription', text: t.tr('NotificationsPostFieldsHelp') }));
        shows.forEach(function (f) {
            var box = nectoModule.createCheckboxField({ label: t.tr(f.label), checked: channel[f.key] == null ? f.fallback : channel[f.key], field: f.key });
            root.appendChild(box.element);
            readers.push(function (out) { out[f.key] = !!box.input.checked; });
        });
    }

    root.appendChild(h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsGroupEvents') }));
    var all = nectoModule.createCheckboxField({ label: t.tr('NotificationsEveryEvent'), checked: channel.AllEvents, field: 'AllEvents' });
    var picks = nectoModule.createCheckboxList({
        items: ctx.events || [],
        idKey: 'Key',
        value: channel.EventKeys || [],
        renderRow: function (e) { return { label: e.Name, sublabel: e.Key }; },
        search: true,
        placeholder: t.tr('NotificationsSearchEvents'),
        emptyMessage: t.tr('NotificationsNoEventsListed')
    });
    handles.push(picks);
    var pickBox = h('div', { class: 'stolon-indent' }, [picks.element]);
    root.appendChild(all.element);
    root.appendChild(pickBox);
    var showPicks = function () { pickBox.classList.toggle('stolon-hidden', all.input.checked); };
    all.input.addEventListener('change', showPicks);
    showPicks();
    readers.push(function (out) { out.AllEvents = !!all.input.checked; out.EventKeys = picks.getValue(); });
    root.appendChild(previewBox);

    var previewHandle = null;

    return {
        element: root,
        getValue: function () {
            var out = JSON.parse(JSON.stringify(channel));
            readers.forEach(function (r) { r(out); });
            return out;
        },
        validate: function () {
            var value = this.getValue();
            if (!isBuiltIn(value) && !value.Name) return 'NotificationsErrorChannelName';
            return null;
        },
        setStatus: function (message, isError) { shared.setStatus(status, message, !!isError); },
        preview: function () {
            var self = this;
            return shared.request('Notifications/Preview', 'POST', self.getValue()).then(function (preview) {
                if (previewHandle) previewHandle.setPreview(preview);
                else {
                    previewHandle = nectoModule.createNotifyPreview({ preview: preview });
                    handles.push(previewHandle);
                    previewBox.appendChild(previewHandle.element);
                }
            }).catch(function (err) {
                return shared.errorText(err, t.tr('NotificationsErrorPreview')).then(function (text) { self.setStatus(text, true); });
            });
        },
        destroy: function () { handles.splice(0).forEach(function (h) { if (h && h.destroy) h.destroy(); }); }
    };
}

// logItems
// Turns the send log into rows, newest first, each with its channel and what happened.
//
// Inputs
// entries [object[]]: The entries from Notifications/Log.
// shared [object]: The Necto helper bag.
//
// Output
// [object[]]: The rows.
export function logItems(entries, shared) {
    var t = shared.t;
    return (entries || []).map(function (e, i) {
        var tags = [{ label: e.Ok ? t.tr('StateSent') : t.tr('LabelFailed'), color: e.Ok ? 'green' : 'red' }];
        if (e.Test) tags.push({ label: t.tr('ButtonTest'), color: 'blue' });
        return {
            id: String(i),
            title: e.Title || e.EventKey,
            secondary: [shared.formatDate ? shared.formatDate(e.Time) : e.Time, e.Channel, e.Test ? t.tr('ButtonTest') : '', e.Message].filter(Boolean).join(' · '),
            tags: tags,
            state: e.Ok ? 'sent' : 'failed'
        };
    });
}

// browserItems
// Turns the browsers users turned notifications on in into rows.
//
// Inputs
// browsers [object[]]: The browsers from Notifications/Push.
// shared [object]: The Necto helper bag.
//
// Output
// [object[]]: The rows.
export function browserItems(browsers, shared) {
    return (browsers || []).map(function (b, i) {
        return { id: String(i), title: b.UserName || shared.t.tr('NotificationsUnknownUser'), secondary: [b.Label, shared.formatDate ? shared.formatDate(b.CreatedUtc) : b.CreatedUtc].filter(Boolean).join(' · ') };
    });
}

// createSendLog
// Builds the Send log and Browsers sections at the end of Settings > Notifications: the latest sends in a table with
// a Sent or Failed badge each, the browsers with notifications on, and how many Jellyfin messages wait for an app.
//
// Inputs
// shared [object]: The Necto helper bag.
//
// Output
// [object]: elements, load(), and destroy().
export function createSendLog(shared) {
    var t = shared.t;
    var esc = nectoModule.escapeHtml;
    var status = h('div', { class: 'stolon-status-text', role: 'status' });
    var held = h('div', { class: 'fieldDescription stolon-hidden', 'data-role': 'held' });
    var info = function (row) {
        return '<div class="stolon-table-item-info"><div class="stolon-table-item-title">' + esc(row.title) + '</div>'
            + '<div class="stolon-table-item-sub">' + esc(row.secondary) + '</div></div>';
    };
    var log = nectoModule.createRowsTable(shared, {
        search: { enabled: true, placeholder: t.tr('NotificationsSearchLog') },
        text: function (row) { return row.title + ' ' + row.secondary; },
        keep: function (row, query) { return !query.filter || query.filter === row.state; },
        filters: { name: 'filter', label: t.tr('LabelStatus'), options: [{ value: 'sent', label: t.tr('StateSent') }, { value: 'failed', label: t.tr('LabelFailed') }] },
        emptyState: { message: t.tr('NotificationsEmptyLog'), filteredMessage: t.tr('NotificationsEmptyLogMatch') },
        columns: [
            { key: 'title', type: 'custom', label: t.tr('LabelName'), render: info },
            { key: 'state', type: 'custom', label: t.tr('LabelStatus'), className: 'stolon-table-cell-status', render: function (row) { return shared.badge(row.tags[0].color, row.tags[0].label); } }
        ]
    });
    var browsers = nectoModule.createRowsTable(shared, {
        search: { enabled: false },
        emptyState: { message: t.tr('NotificationsEmptyBrowsers') },
        columns: [{ key: 'title', type: 'custom', label: t.tr('LabelUser'), render: info }]
    });
    // Each part is a subsection under its title, as every other part of the Settings sections is.
    var logPart = h('div', { class: 'stolon-stack', 'data-role': 'log' }, [
        h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderLog') }),
        h('div', { class: 'fieldDescription', text: t.tr('NotificationsLogHelp') }),
        log.element, status
    ]);
    var browserPart = h('div', { class: 'stolon-stack', 'data-role': 'browsers' }, [
        h('h3', { class: 'stolon-subsection-title', text: t.tr('NotificationsHeaderBrowsers') }),
        browsers.element, held
    ]);

    // fail
    // Shows why a read failed on the Send log's line.
    function fail(key) {
        return function (err) { return shared.errorText(err, t.tr(key)).then(function (text) { shared.setStatus(status, text, true); }); };
    }

    return {
        elements: [logPart, browserPart],
        // place
        // Puts a field under the send log's help line, such as how many days it keeps.
        place: function (node) { logPart.insertBefore(node, log.element); },
        load: function () {
            return Promise.all([
                shared.request('Notifications/Log').then(function (entries) {
                    return log.setRows(logItems(Array.isArray(entries) ? entries : [], shared));
                }).catch(fail('NotificationsErrorLoadLog')),
                shared.request('Notifications/Push').then(function (push) {
                    var count = (push && push.Held) || 0;
                    held.textContent = count ? t.plural(count, 'NotificationsHeldOne', 'NotificationsHeldMany') : '';
                    shared.setVisible(held, count > 0);
                    return browsers.setRows(browserItems(push && Array.isArray(push.Browsers) ? push.Browsers : [], shared));
                }).catch(fail('NotificationsErrorLoadPush'))
            ]);
        },
        destroy: function () {
            log.destroy();
            browsers.destroy();
        }
    };
}

// buildTroubleshooting
// Fills the Notifications section of Troubleshooting: clearing the send log and the waiting messages, and new push
// keys. The send log and the browsers show in Settings, and the tests beside their channels there.
//
// Inputs
// content [HTMLElement]: The section's content.
// ctx [object]: shared is the Necto helper bag.
//
// Output
// [object]: A handle with load.
function buildTroubleshooting(content, ctx) {
    var shared = ctx.shared;
    var t = shared.t;
    var status = h('div', { class: 'stolon-status-text', role: 'status', 'data-role': 'status' });
    var clearLogRow = nectoModule.createResetRow({ icon: 'delete_forever', label: t.tr('NotificationsClearLog'), help: t.tr('NotificationsClearLogHelp'), button: t.tr('ButtonClear'), action: 'clear-log', destructive: true });
    var clearHeldRow = nectoModule.createResetRow({ icon: 'speaker_notes_off', label: t.tr('NotificationsClearHeld'), help: t.tr('NotificationsClearHeldHelp'), button: t.tr('ButtonClear'), action: 'clear-held', destructive: true });
    var keysRow = nectoModule.createResetRow({ icon: 'vpn_key', label: t.tr('NotificationsResetKeys'), help: t.tr('NotificationsResetKeysHelp'), button: t.tr('WireGuardButtonReplace'), action: 'reset-keys', destructive: true });

    [
        status,
        h('h3', { class: 'stolon-subsection-title', text: t.tr('HeaderRepairs') }),
        nectoModule.createResetGroup([clearLogRow, clearHeldRow, keysRow]).element
    ].forEach(function (node) { content.appendChild(node); });

    // report
    // Shows a result on the section's status line.
    function report(message, isError) {
        shared.setStatus(status, message, !!isError, { timeout: 10000 });
    }

    // fail
    // Reports a failed call with the server's reason.
    function fail(key) {
        return function (err) { return shared.errorText(err, t.tr(key)).then(function (text) { report(text, true); }); };
    }

    // load
    // Reads whether the log and the waiting messages hold anything, so their rows turn gray while they are empty.
    function load() {
        return Promise.all([
            shared.request('Notifications/Log').then(function (entries) { clearLogRow.setEmpty(!(Array.isArray(entries) && entries.length)); }).catch(fail('NotificationsErrorLoadLog')),
            shared.request('Notifications/Push').then(function (push) { clearHeldRow.setEmpty(!((push && push.Held) || 0)); }).catch(fail('NotificationsErrorLoadPush'))
        ]);
    }

    // confirmThen
    // Asks first, then runs a call.
    function confirmThen(message, title, confirmText, run) {
        return nectoModule.confirmDialog(message, { title: title, confirmText: confirmText, destructive: true }).then(function (ok) {
            if (ok) return run();
        });
    }

    clearLogRow.button.addEventListener('click', function () {
        shared.request('Notifications/Log', 'DELETE').then(function () { report(t.tr('NotificationsLogCleared'), false); load(); }).catch(fail('NotificationsErrorClear'));
    });
    clearHeldRow.button.addEventListener('click', function () {
        confirmThen(t.tr('NotificationsConfirmClearHeld'), t.tr('NotificationsClearHeld'), t.tr('ButtonClear'), function () {
            return shared.request('Notifications/Held', 'DELETE').then(function (r) {
                report(t.plural((r && r.Count) || 0, 'NotificationsHeldClearedOne', 'NotificationsHeldClearedMany'), false);
                load();
            }).catch(fail('NotificationsErrorClear'));
        });
    });
    keysRow.button.addEventListener('click', function () {
        confirmThen(t.tr('NotificationsConfirmResetKeys'), t.tr('NotificationsResetKeys'), t.tr('WireGuardButtonReplace'), function () {
            return shared.request('Notifications/Push/Keys', 'POST').then(function () {
                report(t.tr('NotificationsKeysReset'), false);
            }).catch(fail('NotificationsErrorResetKeys'));
        });
    });

    return { load: load };
}

var section = { name: function () { return nectoModule.toolName('TabNotifications', 'Notifications'); }, icon: 'notifications' };
nectoModule.registerSection('settings', 'notifications', Object.assign({ build: buildSettings }, section));
nectoModule.registerSection('troubleshooting', 'notifications', Object.assign({ build: buildTroubleshooting }, section));
