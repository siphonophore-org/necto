// necto_apps_services.js
// What an app keeps of the services it talks to: their calls, and the lists, values, forms, and buttons that use them. It touches no page.

export const MOST_SERVICES = 20;
export const MOST_PARTS = 30;

// newId
// Makes an id, written as the server writes one, so what was made here is still known by it after it is saved. The
// browser's own way is missing on a page served without https.
export function newId() {
    return [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ---- Choices, each with the key of its name

export const LOGINS = { None: 'None', Password: 'AppsLoginPassword', Header: 'AppsLoginHeader', Bearer: 'AppsLoginBearer' };
export const METHODS = ['Get', 'Post', 'Put', 'Patch', 'Delete'];
export const RECORDS = { Read: 'AppsRecordsRead', Join: 'AppsRecordsJoin', Own: 'AppsRecordsOwn', Save: 'AppsRecordsSave', Remove: 'AppsRecordsRemove' };
export const DOES = { Call: 'AppsDoesCall', Screen: 'AppsDoesScreen', Link: 'AppsDoesLink' };
export const FIELDS = { Text: 'LabelTypeText', LongText: 'AppsFieldLongText', Number: 'LabelNumber', Choice: 'AppsFieldChoice', Switch: 'AppsFieldSwitch', Picture: 'AppsSymbolPhoto', Date: 'LabelDate', Hidden: 'RequestsValueHidden', Note: 'RequestsLabelRequestNote', List: 'AppsSymbolList' };
export const AUDIENCES = { Everyone: 'GroupEveryone', Administrators: 'LabelAdministrators' };
export const WIDTHS = { Full: 'StorageLevelFull', Half: 'AppsWidthHalf', Third: 'AppsWidthThird' };
export const VIEWS = { Lines: 'AppsSymbolList', Cards: 'AppsHeaderCards', Table: 'AppsViewTable' };
export const CHARTS = { Bars: 'AppsChartBars', Donut: 'AppsProgressRing', Line: 'AppsTabMarkLine' };
export const SESSIONS = { Playing: 'AppsSessionsPlaying', Active: 'AppsSessionsActive' };
export const INTROS = { Button: 'AppsIntrosButton', Auto: 'AppsIntrosAuto', Off: 'AppsIntrosOff' };
export const NEXTS = { Card: 'AppsNextCard', Auto: 'AppsNextAuto', Off: 'AppsNextOff' };
export const TOOLS = {
    Skip: 'AppsToolSkip', Chapters: 'AppsPageChapters', Queue: 'AppsPageUpNext', Speed: 'AppsToolSpeed', Sleep: 'AppsPageSleepTimer',
    Bookmarks: 'AppsPageBookmarks', Volume: 'AppsPageVolume', Favorite: 'Favorite', Repeat: 'Repeat', Stop: 'ButtonStop'
};

// LIVE_TYPES
// The blocks that show more than media, and how often each new one reads itself again.
export const LIVE_TYPES = { Rows: 10, Form: 0, Lights: 30, Values: 30, Chart: 60, Actions: 0, Sessions: 10, Server: 60, Tasks: 10, Activity: 60, Bookmarks: 0, Clock: 0 };
// The ones only administrators can see, since Jellyfin gives their data to no one else.
export const ADMIN_TYPES = ['Server', 'Tasks', 'Activity'];

// ---- New ones

export const newPlayer = from => ({ Rewind: true, Intros: 'Button', Next: 'Card', Hidden: [], ...from });
export const newRow = from => ({ Title: '', Line: '', Note: '', Badge: '', Good: '', Bad: '', Symbol: '', Share: '', Most: '', When: '', Sort: '', Descending: false, Facts: [], ...from });
export const newRecords = from => ({ Store: '', Shared: false, Use: 'Read', Key: '', Match: '', Label: '', Data: [], ...from });
export const newCall = (Name, from) => ({ Id: newId(), Name, Method: 'Get', Path: '', Body: '', ItemsAt: '', Success: '', ErrorAt: '', Each: '', Records: null, ...from });
export const newService = (Name, from) => ({ Id: newId(), Name, Url: '', Login: 'None', Username: '', Header: '', Secret: '', SessionHeader: '', Calls: [], ...from });
export const newTile = (Label, from) => ({ Label, Symbol: '', CallId: null, Value: '', Share: '', Most: '', Good: '', Bad: '', ...from });
export const newField = (Key, Label, from) => ({ Key, Label, Kind: 'Text', Required: false, Value: '', Help: '', Options: [], CallId: null, When: '', More: false, ...from });
export const newAction = (Label, from) => ({ Id: newId(), Label, Symbol: '', Style: 'Secondary', Does: 'Call', CallId: null, ScreenId: null, Url: '', When: '', Ask: '', Done: '', Fields: [], Audience: 'Everyone', ...from });
// What every block keeps beside what it shows of the library.
export const newLive = type => ({
    Width: 'Full', Audience: 'Everyone', CallId: null, Refresh: LIVE_TYPES[type] || 0, View: 'Lines', Row: newRow(), Searchable: false, Finds: false, Tiles: [], Actions: [], Chart: 'Bars', Show: 'Playing', Until: null
});

// callsOf
// Every call of an app, with its service.
export const callsOf = services => (services || []).flatMap(service => service.Calls.map(call => ({ service, call })));

// readsOnly
// Tells whether a call only reads, as far as its settings say.
export const readsOnly = call => call.Method === 'Get' && !['Save', 'Remove', 'Own'].includes(call.Records?.Use);

// ---- What an answer holds

// pathsOf
// Lists the fields of an answer, with a sample of each, for an administrator to pick from.
//
// Inputs
// value [any]: One row, or what a tile reads from.
//
// Output
// [Array<object>]: Each field's path and its value.
export function pathsOf(value, most = 80) {
    const found = [];
    const walk = (inside, path, deep) => {
        if (found.length >= most) return;
        if (inside !== null && typeof inside === 'object' && !Array.isArray(inside) && deep < 4) {
            for (const [name, next] of Object.entries(inside)) if (!/[.{}|]/.test(name)) walk(next, path ? path + '.' + name : name, deep + 1);
            return;
        }
        if (path) found.push({ path, value: inside });
    };
    walk(value, '', 0);
    return found;
}

// listsOf
// Finds the lists in an answer, which are what a live list can show.
export function listsOf(value, path = '', deep = 0) {
    if (Array.isArray(value)) return value.some(entry => entry !== null && typeof entry === 'object') ? [{ path, count: value.length }] : [];
    if (value === null || typeof value !== 'object' || deep > 3) return [];
    return Object.entries(value).flatMap(([name, next]) => (/[.{}|]/.test(name) ? [] : listsOf(next, path ? path + '.' + name : name, deep + 1)));
}

// guessRow
// Guesses how to draw a row from one of them, so a list looks right before anything is set.
//
// Inputs
// sample [object]: A row of the answer.
//
// Output
// [object]: The row's look.
export function guessRow(sample) {
    const fields = pathsOf(sample).filter(field => !field.path.startsWith('record.') && field.value !== null && typeof field.value !== 'object');
    const taken = new Set();
    const pick = (pattern, fits = () => true) => {
        // The shortest path is the row's own field, before one deeper inside it.
        const field = fields.filter(one => !taken.has(one.path) && pattern.test(one.path.split('.').pop()) && fits(one.value)).sort((a, b) => a.path.split('.').length - b.path.split('.').length)[0];
        if (field) taken.add(field.path);
        return field;
    };
    const count = value => value !== '' && Number.isFinite(Number(value));
    const title = pick(/^(name|title|label|displayname|filename|subject|nzbname|key|value)$/i) || pick(/name|title/i) || fields[0];
    if (title) taken.add(title.path);
    const share = pick(/percent|progress/i, count);
    const state = pick(/^(status|state|health|type|severity)$/i);
    const line = [
        [pick(/size|bytes/i, count), 'bytes'], [pick(/^eta$|remaining|timeleft/i), field => (count(field.value) ? 'duration' : '')], [pick(/rate|speed/i, count), 'rate'], [pick(/date|created|updated|time$|at$/i, value => !count(value) || Number(value) > 1e8), 'ago']
    ].filter(([field]) => field).map(([field, filter]) => [field.path, typeof filter === 'function' ? filter(field) : filter]).map(([path, filter]) => '{' + path + (filter ? '|' + filter : '') + '}');
    return newRow({
        Title: title ? '{' + title.path + '}' : '', Line: line.join(' · '), Badge: state ? '{' + state.path + '}' : '',
        Share: share ? '{' + share.path + '}' : '', Most: share && Number(share.value) > 1 ? '100' : '',
        Facts: fields.filter(field => !taken.has(field.path)).slice(0, 6).map(field => ({ Key: nameOf(field.path), Value: '{' + field.path + '}' }))
    });
}

// nameOf
// Makes a name of a path, such as Peers connected of torrent.peersConnected.
export function nameOf(path) {
    const words = path.split('.').pop().replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

// ---- Services that are known

const block = (Type, from) => ({ Type, ...from });

// startList
// Starts a list that everyone in an app adds to, which needs no service of its own.
//
// Inputs
// tr [function]: Reads a string by its key.
//
// Output
// [object]: The service that keeps it, and its blocks.
export function startList(tr) {
    const store = 'list';
    const read = newCall(tr('AppsCallList'), { Records: newRecords({ Store: store }) });
    const save = newCall(tr('Save'), { Method: 'Post', Records: newRecords({ Store: store, Use: 'Save', Key: 'name', Label: '{name}', Data: [{ Key: 'name', Value: '{name}' }, { Key: 'note', Value: '{note}' }] }) });
    const remove = newCall(tr('Delete'), { Method: 'Post', Records: newRecords({ Store: store, Use: 'Remove', Key: 'name', Match: '{name}' }) });
    const fields = [newField('name', tr('Name'), { Required: true }), newField('note', tr('RequestsLabelRequestNote'))];
    return {
        service: newService(tr('AppsPresetRecords'), { Calls: [read, save, remove] }),
        blocks: [
            block('Form', { Actions: [newAction(tr('Add'), { Symbol: 'add', Style: 'Primary', CallId: save.Id, Done: tr('AppsDoneAdded'), Fields: fields })] }),
            block('Rows', { CallId: read.Id, Refresh: 0, Searchable: true, Text: tr('AppsHelpBlockEmpty'), Row: newRow({ Title: '{name}', Line: '{note}', Note: '{record.owner} · {record.created|ago}', Sort: '{record.created}', Descending: true }), Actions: [newAction(tr('Delete'), { Symbol: 'delete', Style: 'Destructive', CallId: remove.Id })] })
        ]
    };
}

// ---- Sharing

const list = value => (Array.isArray(value) ? value : []);
const words = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '');
const one = (table, value, fallback) => (Object.hasOwn(table, value) ? value : fallback);
const symbolIn = value => (/^[a-z0-9_]{1,60}$/.test(value) ? value : '');
const pairs = (from, most = MOST_PARTS) => list(from).filter(pair => typeof pair?.Key === 'string').slice(0, most).map(pair => ({ Key: words(pair.Key, 500), Value: words(pair.Value, 500) }));

// A body written as JSON is kept as its text.
const bodyIn = body => (body !== null && typeof body === 'object' ? JSON.stringify(body, null, 2) : body);

// serviceText
// Writes a service as text to edit by hand, with each JSON body as JSON. Its address and login are left out.
export function serviceText(service) {
    const [shared] = shareServices([service]);
    const bodyOut = body => {
        try {
            return JSON.parse(body);
        } catch {
            return body;
        }
    };
    return JSON.stringify({ ...shared, Calls: shared.Calls.map(call => ({ ...call, Body: bodyOut(call.Body) })) }, null, 2);
}

// readServiceText
// Changes a service to what was written by hand. A call keeps its id by its name, or else its place, so the blocks that run it still do.
//
// Inputs
// service [object]: The service, which is changed.
// text [string]: What was written.
export function readServiceText(service, text) {
    const [{ Id: _, Url: __, Secret: ___, Username: ____, Calls, ...next }] = readServices([JSON.parse(text)]);
    const before = service.Calls;
    const calls = Calls.map((call, at) => {
        const same = before.find(old => old.Name === call.Name) || (before[at] && !Calls.some(other => other.Name === before[at].Name) ? before[at] : null);
        return same ? { ...call, Id: same.Id } : call;
    });
    // Two calls of one name are two calls.
    calls.forEach((call, at) => { if (calls.findIndex(other => other.Id === call.Id) < at) call.Id = newId(); });
    Object.assign(service, next, { Calls: calls });
}

// shareServices
// Writes the services for a file. Where each one is and how to sign in to it stay here.
export const shareServices = services => services.map(({ Id: _, Url: __, Secret: ___, Username: ____, Calls, ...service }) => ({ ...service, Calls: Calls.map(({ Id: _____, ...call }) => call) }));

// shareLive
// Writes what a block keeps of calls and screens as their places in the app, since their ids mean nothing elsewhere.
export function shareLive(from, app) {
    const place = (all, id) => { const at = all.findIndex(entry => entry.Id === id); return at < 0 ? null : at; };
    const calls = callsOf(app.Services).map(entry => entry.call);
    const { CallId, ...rest } = from;
    return {
        ...rest, Call: place(calls, CallId),
        Tiles: list(from.Tiles).map(({ CallId: id, ...tile }) => ({ ...tile, Call: place(calls, id) })),
        Actions: list(from.Actions).map(({ Id: _, CallId: id, ScreenId, Fields, ...action }) => ({ ...action, Fields: list(Fields).map(({ CallId: rows, ...field }) => ({ ...field, Call: place(calls, rows) })), Call: place(calls, id), Screen: place(app.Screens, ScreenId) }))
    };
}

// readServices
// Reads services from a shared file, with only what a service can hold.
export function readServices(from) {
    return list(from).slice(0, MOST_SERVICES).map(service => newService(words(service?.Name, 80) || 'Service', {
        Login: one(LOGINS, service?.Login, 'None'), Header: words(service?.Header, 80), SessionHeader: words(service?.SessionHeader, 80),
        Calls: list(service?.Calls).slice(0, MOST_SERVICES).map(call => newCall(words(call?.Name, 80) || 'Call', {
            Method: METHODS.includes(call?.Method) ? call.Method : 'Get', Path: words(call?.Path, 500), Body: words(bodyIn(call?.Body), 16000), ItemsAt: words(call?.ItemsAt, 80), Success: words(call?.Success, 500), ErrorAt: words(call?.ErrorAt, 80), Each: words(call?.Each, 500),
            Records: call?.Records && typeof call.Records === 'object' ? newRecords({ Store: words(call.Records.Store, 20), Shared: call.Records.Shared === true, Use: one(RECORDS, call.Records.Use, 'Read'), Key: words(call.Records.Key, 80), Match: words(call.Records.Match, 500), Label: words(call.Records.Label, 500), Data: pairs(call.Records.Data) }) : null
        }))
    }));
}

// readLive
// Reads what a block keeps beside its library filters, joined to the new calls and screens.
//
// Inputs
// type [string]: The kind of block.
// from [object]: The block, as the file has it.
// calls [Array<object>]: The app's calls, in the file's order.
// screenIds [Array<string>]: The ids of the new screens, in the file's order.
//
// Output
// [object]: The settings.
export function readLive(type, from, calls, screenIds) {
    const plain = newLive(type);
    const text = (record, keys) => Object.fromEntries(keys.map(key => [key, words(record?.[key], 500)]));
    return {
        Width: one(WIDTHS, from.Width, 'Full'), Audience: one(AUDIENCES, from.Audience, 'Everyone'), CallId: calls[from.Call]?.Id ?? null,
        Refresh: Number.isFinite(from.Refresh) && from.Refresh >= 0 && from.Refresh <= 3600 ? Math.round(from.Refresh) : plain.Refresh, View: one(VIEWS, from.View, 'Lines'), Searchable: from.Searchable === true, Finds: from.Finds === true,
        Chart: one(CHARTS, from.Chart, 'Bars'), Show: one(SESSIONS, from.Show, 'Playing'), Until: /^\d{4}-\d\d-\d\d$/.test(from.Until) ? from.Until : null,
        Row: newRow({ ...text(from.Row, ['Title', 'Line', 'Note', 'Badge', 'Good', 'Bad', 'Share', 'Most', 'When', 'Sort']), Symbol: symbolIn(from.Row?.Symbol), Descending: from.Row?.Descending === true, Facts: pairs(from.Row?.Facts) }),
        Tiles: list(from.Tiles).slice(0, MOST_PARTS).map(tile => newTile(words(tile?.Label, 80), { ...text(tile, ['Value', 'Share', 'Most', 'Good', 'Bad']), Symbol: symbolIn(tile?.Symbol), CallId: calls[tile?.Call]?.Id ?? null })),
        Actions: list(from.Actions).slice(0, MOST_PARTS).map(action => newAction(words(action?.Label, 80), {
            ...text(action, ['When', 'Ask', 'Done']), Symbol: symbolIn(action?.Symbol), Style: ['Primary', 'Secondary', 'Plain', 'Destructive'].includes(action?.Style) ? action.Style : 'Secondary', Does: one(DOES, action?.Does, 'Call'),
            CallId: calls[action?.Call]?.Id ?? null, ScreenId: screenIds[action?.Screen] ?? null, Url: /^https?:\/\//i.test(action?.Url) ? words(action.Url, 500) : '', Audience: one(AUDIENCES, action?.Audience, 'Everyone'),
            Fields: list(action?.Fields).filter(field => words(field?.Key, 80)).slice(0, MOST_PARTS).map(field => newField(words(field.Key, 80), words(field.Label, 80), { Kind: one(FIELDS, field.Kind, 'Text'), Required: field.Required === true, Value: words(field.Value, 4000), Help: words(field.Help, 4000), Options: pairs(field.Options, 200), When: words(field.When, 500), CallId: calls[field.Call]?.Id ?? null, More: field.More === true }))
        }))
    };
}

// readPlayer
// Reads how the player behaves, with only what it can hold.
export const readPlayer = from => ({ Rewind: from?.Rewind !== false, Intros: one(INTROS, from?.Intros, 'Button'), Next: one(NEXTS, from?.Next, 'Card'), Hidden: list(from?.Hidden).filter(tool => Object.hasOwn(TOOLS, tool)) });
