// necto_app_model.test.mjs
// Checks the templates a new app starts from, and the file that shares one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url), 'utf8');
const address = script => 'data:text/javascript;base64,' + Buffer.from(script).toString('base64');
// A script made from its text cannot import by a path, so the one the model takes from is put in its place.
const load = file => import(address(['necto_app_style.js', 'necto_apps_services.js'].reduce((script, other) => script.replace('./configurationpage?name=' + other, () => address(read(other))), read(file))));
const { BLOCK_TYPES, ITEM_TYPES, MOST_SCREENS, SLUG, TEMPLATES, aboutComponent, buttonsOf, copyComponent, headingOf, newApp, newBlock, newComponent, newId, newPiece, openersOf, opensNothing, readShared, shareApp, slugFrom } = await load('necto_apps_model.js');
const { copyApp, readServiceFile } = await load('necto_apps_model.js');
const { guessRow, listsOf, newCall, newService, pathsOf, readServiceText, serviceText } = await load('necto_apps_services.js');
const { SYMBOLS } = await load('necto_app_icons.js');

const tr = key => key;
const libraries = [{ Name: 'Films', ItemId: 'f1' }, { Name: 'Kids', ItemId: 'k1' }];
// The server writes an id without dashes, and the builder finds what it saved by it.
const guid = /^[0-9a-f]{32}$/;
const copy = value => JSON.parse(JSON.stringify(value));

test('every template is an app the server keeps, with symbols that exist', () => {
    for (const template of Object.keys(TEMPLATES)) {
        const app = newApp('Mine', [], template, tr);
        assert.match(app.Id, guid);
        assert.match(app.Color, /^#[0-9a-f]{6}$/);
        assert.ok(app.Screens.length >= 1 && app.Screens.length <= MOST_SCREENS);
        for (const symbol of [app.Symbol, ...app.Screens.map(s => s.Symbol)]) assert.ok(SYMBOLS[symbol], symbol);
        const blocks = app.Screens.flatMap(s => s.Blocks);
        for (const block of blocks) {
            assert.ok(BLOCK_TYPES.some(kind => kind.type === block.Type));
            assert.ok(block.ItemTypes.every(type => ITEM_TYPES[type]));
        }
        assert.equal(new Set([...app.Screens, ...blocks].map(part => part.Id)).size, app.Screens.length + blocks.length);
    }
    assert.equal(Object.keys(TEMPLATES)[0], 'Audiobooks');
});

test('an address comes from the name and is never taken', () => {
    assert.equal(slugFrom('Movie Night!', []), 'movie-night');
    assert.equal(slugFrom('Movie Night', ['movie-night', 'movie-night-2']), 'movie-night-3');
    assert.equal(slugFrom('Preview', []), 'preview-2');
    assert.equal(slugFrom('映画', []), 'app');
    assert.match(slugFrom('a'.repeat(29) + ' b', []), SLUG);
});

test('a shared app comes back the same on a server with the same libraries', () => {
    const app = { ...newApp('Film club', [], 'MoviesAndShows', tr) };
    app.Screens[1].Blocks[0] = newBlock('PosterGrid', { LibraryId: 'f1', Genres: ['Horror'], YearFrom: 1980, MinRating: 7.5, Watched: 'Unplayed', Sort: 'Random', Limit: 30, ShowTitles: false });
    app.Screens[0].Blocks.push(newBlock('Links', { Links: [{ Title: 'Site', Url: 'https://example.com' }] }));
    const file = copy(shareApp(app, libraries, null));
    const text = JSON.stringify(file);
    for (const secret of ['f1', app.Id, 'LibraryId']) assert.equal(text.includes(secret), false, secret);
    const { app: back, missing } = readShared(file, [{ Name: 'films', ItemId: 'other' }], ['film-club']);
    assert.deepEqual(missing, []);
    assert.equal(back.Slug, 'film-club-2');
    assert.notEqual(back.Id, app.Id);
    const plain = value => JSON.parse(JSON.stringify(value, (key, v) => (key === 'Id' || key === 'LibraryId' ? undefined : v)));
    assert.deepEqual(plain(back.Screens), plain(app.Screens));
    assert.equal(back.Screens[1].Blocks[0].LibraryId, 'other');
});

test('a library this server does not have is named, and its block shows every library', () => {
    const app = newApp('Kids', [], 'Blank', tr);
    app.Screens[0].Blocks.push(newBlock('PosterRow', { LibraryId: 'k1' }), newBlock('PosterGrid', { LibraryId: 'k1' }));
    const found = readShared(copy(shareApp(app, libraries, null)), [], []);
    assert.deepEqual(found.missing, ['Kids']);
    assert.equal(found.app.Screens[0].Blocks[0].LibraryId, null);
});

test('an image goes with the app only when it has no symbol, and only as an image', () => {
    const app = { ...newApp('Pic', [], 'Blank', tr), Symbol: '' };
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const found = readShared(copy(shareApp(app, [], png)), [], []);
    assert.deepEqual([found.icon, found.app.Symbol], [png, '']);
    for (const bad of ['https://example.com/x.png', 'data:image/svg+xml;base64,AAAA', 'data:text/html,hi', 5]) {
        const other = readShared({ ...shareApp(app, [], null), icon: bad }, [], []);
        assert.deepEqual([other.icon, other.app.Symbol], [null, 'movie']);
    }
});

test('a file that holds no app is refused, and what does not belong in one is dropped', () => {
    const good = shareApp(newApp('Mine', [], 'Blank', tr), [], null);
    for (const file of [null, 5, [], {}, { app: good.app }, { ...good, version: 2 }, { ...good, app: { ...good.app, Screens: [] } }, { ...good, app: { ...good.app, Name: ' ' } }]) assert.equal(readShared(file, [], []), null);
    const block = {
        Type: 'Links', Html: '<script>', Limit: 9999, Sort: 'constructor', Watched: 7, YearFrom: '1980', ItemTypes: ['Movie', 'toString', 4], Genres: 'Horror',
        Links: [{ Title: 'Bad', Url: 'javascript:alert(1)' }, { Title: 'Good', Url: 'http://a.b' }, null]
    };
    const { app } = readShared({ ...good, app: { Name: 'X', Color: 'red', Symbol: '../x', Extra: 1, Screens: [{ Blocks: [block, { Type: 'Script' }, null] }, ...new Array(9).fill({ Title: 'S' })] } }, [], []);
    assert.equal(app.Screens.length, MOST_SCREENS);
    assert.equal(app.Screens[0].Blocks.length, 1);
    const read = app.Screens[0].Blocks[0];
    assert.deepEqual(Object.keys(read).sort(), Object.keys(newBlock('Links')).sort());
    assert.deepEqual([read.Limit, read.Sort, read.Watched, read.YearFrom, read.ItemTypes, read.Genres], [12, 'SortName', 'All', null, ['Movie'], []]);
    assert.deepEqual(read.Links, [{ Title: 'Good', Url: 'http://a.b' }]);
    assert.deepEqual([app.Color, app.Symbol, 'Extra' in app], ['#00a4dc', 'movie', false]);
});

test('ids are never the same', () => assert.notEqual(newId(), newId()));

test('a shared app keeps the shape of its covers, and an unknown shape falls back', () => {
    const file = copy(shareApp({ ...newApp('Films', [], 'Blank', tr), PlayerArt: 'Wide' }, [], null));
    assert.equal(readShared(file, [], []).app.PlayerArt, 'Wide');
    file.app.PlayerArt = 'constructor';
    assert.equal(readShared(file, [], []).app.PlayerArt, 'Auto');
});

test('a shared app keeps its style, and only what a style can hold is read', () => {
    const app = { ...newApp('Films', [], 'Blank', tr), Style: { ...newApp('Films', [], 'Blank', tr).Style, Theme: 'Light', CardCorners: 20, ShowCount: false, MarkColor: '#ff0000' } };
    const file = copy(shareApp(app, [], null));
    assert.deepEqual(readShared(file, [], []).app.Style, app.Style);
    file.app.Style = { Theme: 'constructor', CardCorners: 9999, TextSize: '1;}', MarkColor: 'red;}', ShowCount: 'no', Css: 'body{}' };
    assert.deepEqual(readShared(file, [], []).app.Style, { ...newApp('Films', [], 'Blank', tr).Style, CardCorners: 32 });
    assert.equal(readShared(file, [], []).app.OwnStyle, false);
    assert.equal(readShared(copy(shareApp({ ...app, OwnStyle: true }, [], null)), [], []).app.OwnStyle, true);
    delete file.app.Style;
    assert.deepEqual(readShared(file, [], []).app.Style, newApp('Films', [], 'Blank', tr).Style);
});

test('a shared app keeps the look of its buttons, and an unknown look falls back', () => {
    const app = newApp('Films', [], 'Blank', tr);
    app.Buttons[0] = { Button: 'Play', Narrow: 'Icon', Wide: 'Text', Style: 'Plain' };
    assert.deepEqual(readShared(copy(shareApp(app, [], null)), [], []).app.Buttons, app.Buttons);
    assert.deepEqual(buttonsOf([{ Button: 'Play', Narrow: 'constructor', Wide: 7, Style: 'x' }, null]), buttonsOf());
});

test('a shared app takes its components with it, joined to the new blocks and screens, without items of this server', () => {
    const app = newApp('Films', libraries, 'Blank', tr);
    const component = newComponent('Hero', tr, { Id: 'first' });
    component.ItemId = 'abc';
    component.Pieces[2].ScreenId = app.Screens[0].Id;
    component.Pieces.push(newPiece('Image', { ItemId: 'abc' }), newPiece('Items'));
    app.Components.push(component);
    app.Screens[0].Blocks.push(newBlock('Component', { ComponentId: component.Id }), newBlock('Featured', { ItemIds: ['abc'] }));
    const text = JSON.stringify(shareApp(app, libraries, null));
    assert.ok(!text.includes('abc') && !text.includes(component.Id));
    const read = readShared(JSON.parse(text), [], libraries).app;
    const [made] = read.Components;
    assert.notEqual(made.Id, component.Id);
    assert.equal(read.Screens[0].Blocks.find(block => block.Type === 'Component').ComponentId, made.Id);
    assert.equal(made.Pieces[2].ScreenId, read.Screens[0].Id);
    assert.deepEqual(made.Pieces.map(piece => piece.Kind), ['Heading', 'Text', 'Button', 'Image', 'Items']);
    assert.equal(made.Pieces[4].Block.Type, 'PosterRow');
});

test('a component from a file holds only known pieces, and never another component', () => {
    const file = copy(shareApp(newApp('Films', [], 'Blank', tr), [], null));
    file.app.Components = [{ Name: 'X', Layout: 'constructor', Html: '<b>', Pieces: [{ Kind: 'Script' }, { Kind: 'Button', Url: 'javascript:alert(1)', Style: 'Destructive', Screen: 99 }, { Kind: 'Items', Block: { Type: 'Component' } }] }];
    const [made] = readShared(file, [], []).app.Components;
    assert.deepEqual([made.Layout, 'Html' in made, made.Pieces.length], ['Stack', false, 2]);
    assert.deepEqual([made.Pieces[0].Url, made.Pieces[0].Style, made.Pieces[0].ScreenId, made.Pieces[1].Block.Type], ['', 'Destructive', null, 'PosterRow']);
});

test('a new component has a button only when there is a screen for it to open', () => {
    assert.deepEqual(newComponent('Hero', tr).Pieces.map(piece => piece.Kind), ['Heading', 'Text']);
    assert.equal(newComponent('Hero', tr, { Id: 'first' }).Pieces[2].ScreenId, 'first');
});

test('a component is explained by what it is made of and what it does', () => {
    const strings = JSON.parse(readFileSync(new URL('../../Jellyfin.Plugin.Necto/Localization/en-us.json', import.meta.url), 'utf8'));
    const format = (key, ...values) => (strings[key] ?? key).replace(/\{(\d)\}/g, (_, i) => values[i]);
    const join = parts => new Intl.ListFormat('en-US').format(parts);
    const about = (Pieces, Background = 'Panel') => aboutComponent({ Background, Pieces }, [{ Id: 'a', Title: 'Browse' }], { format, join });
    assert.equal(about([newPiece('Greeting'), newPiece('Heading', { Text: 'Friday at eight' }), newPiece('Button', { ScreenId: 'a' }), newPiece('Button')]), 'A greeting, a heading, and 2 buttons on a panel. It says “Friday at eight” and opens Browse.');
    assert.equal(about([newPiece('Items')], 'None'), 'A list of items, right on the page. It shows Movies.');
    assert.equal(about([newPiece('Divider')]), 'It has no pieces yet. Add it to a screen to design it.');
    assert.equal(about([newPiece('Symbol')], 'Color'), "An icon on the app's color. It has no words or items to show.");
});

test('a button opens nothing without its screen, its item, or a web address', () => {
    const screens = [{ Id: 'a' }];
    const lost = settings => opensNothing(newPiece('Button', settings), screens);
    assert.deepEqual([{}, { ScreenId: 'gone' }, { Target: 'Item', ScreenId: 'a' }, { Target: 'Link', Url: 'example.com' }].map(lost), [true, true, true, true]);
    assert.deepEqual([{ ScreenId: 'a' }, { Target: 'Item', ItemId: 'b' }, { Target: 'Link', Url: 'https://example.com' }].map(lost), [false, false, false]);
});

test('every button that opens a screen is found, in components and blocks, but not the ones on the screen itself', () => {
    const [piece, action, own] = [{ ScreenId: 'b' }, { ScreenId: 'b' }, { ScreenId: 'b' }];
    const gone = { Id: 'b', Blocks: [{ Actions: [own] }] };
    const app = { Components: [{ Pieces: [piece, { ScreenId: 'a' }] }], Screens: [{ Id: 'a', Blocks: [{ Actions: [action] }, {}] }, gone] };
    const found = openersOf(app, gone);
    assert.deepEqual([found.length, found[0] === piece, found[1] === action], [2, true, true]);
});

test('a component copied from another app points at no screen of that app', () => {
    const component = newComponent('Hero', tr, { Id: 'first' });
    component.Pieces[2].ScreenId = 'other';
    const made = copyComponent(component, [{ Id: 'mine' }]);
    assert.notEqual(made.Id, component.Id);
    assert.equal(made.Pieces[2].ScreenId, null);
    assert.equal(component.Pieces[2].ScreenId, 'other');
});

test('a new block says what it shows, and one an administrator filters does not', () => {
    const read = key => key;
    assert.deepEqual(['Resume', 'NextUp', 'Listening'].map(Feed => headingOf(newBlock('Continue', { Feed }), read)), ['ContinueWatching', 'NextUp', 'HeaderContinueListening']);
    assert.equal(headingOf(newBlock('Surprise'), read), 'AppsBlockSurprise');
    assert.equal(headingOf(newBlock('PosterRow'), read), '');
    const screens = newApp('Books', [], 'Audiobooks', read).Screens;
    assert.equal(screens[1].Blocks[0].Title, 'HeaderContinueListening');
    // Downloads are alone on their screen, which already names them.
    assert.equal(screens.at(-1).Blocks[0].Title, '');
});

const fileOf = name => JSON.parse(readFileSync(new URL('../../docs/services/' + name + '.json', import.meta.url), 'utf8'));
const loads = () => readShared(fileOf('transmission'), [], []).app;

test('every service file in the docs gives services, and blocks that run only their calls', () => {
    for (const name of ['transmission', 'sonarr', 'radarr', 'seerr']) {
        const { services: [service], blocks } = readServiceFile(fileOf(name));
        const ids = service.Calls.map(call => call.Id);
        assert.deepEqual([service.Url, service.Secret, new Set(ids).size], ['', '', ids.length]);
        for (const { Body } of service.Calls) if (Body) JSON.parse(Body);
        assert.ok(blocks.length > 1, name);
        for (const block of blocks) {
            assert.deepEqual(Object.keys(block).sort(), Object.keys(newBlock(block.Type)).sort());
            for (const id of [block.CallId, ...block.Tiles.map(tile => tile.CallId), ...block.Actions.map(action => action.CallId)].filter(Boolean)) assert.ok(ids.includes(id), name);
        }
    }
    assert.equal(readServiceFile({}), null);
});

test('a service written by hand keeps its address, its login, and the calls its blocks run', () => {
    const service = newService('Printer', { Url: 'http://a.b', Username: 'someone', Secret: 'hush', Calls: [newCall('Jobs', { Path: 'jobs' }), newCall('Print', { Method: 'Post', Body: '{"file":"{link}"}' })] });
    const [jobs, print] = service.Calls.map(call => call.Id);
    const written = JSON.parse(serviceText(service));
    assert.deepEqual([written.Calls[1].Body, 'Url' in written, 'Secret' in written], [{ file: '{link}' }, false, false]);
    written.Calls[0].Name = 'Queue';
    written.Calls[1].Body.copies = 2;
    readServiceText(service, JSON.stringify({ ...written, Calls: [written.Calls[1], written.Calls[0], { Name: 'Cancel' }], Url: 'http://elsewhere' }));
    assert.deepEqual([service.Url, service.Username, service.Secret], ['http://a.b', 'someone', 'hush']);
    assert.deepEqual(service.Calls.map(call => call.Name), ['Print', 'Queue', 'Cancel']);
    assert.equal(service.Calls[0].Id, print);
    assert.deepEqual(JSON.parse(service.Calls[0].Body), { file: '{link}', copies: 2 });
    assert.equal(new Set(service.Calls.map(call => call.Id)).size, 3);
    assert.throws(() => readServiceText(service, '{ not json'));
    assert.equal(service.Calls.length, 3, 'a text that cannot be read changes nothing');
    readServiceText(service, serviceText(service));
    assert.equal(service.Calls[0].Id, print);
    const plain = newService('A', { Calls: [newCall('One'), newCall('Two')] });
    const [one] = plain.Calls.map(call => call.Id);
    readServiceText(plain, JSON.stringify({ Name: 'A', Calls: [{ Name: 'First' }, { Name: 'Two' }] }));
    assert.equal(plain.Calls[0].Id, one, 'a call with a new name keeps its place');
    assert.ok(jobs);
});

test('a shared app takes its services with it, without where they are or how to sign in', () => {
    const app = loads();
    Object.assign(app.Services[0], { Url: 'http://private.example:9091', Username: 'someone', Secret: 'hush' });
    app.Player = { Rewind: false, Intros: 'Auto', Next: 'Off', Hidden: ['Sleep'] };
    const text = JSON.stringify(shareApp(app, libraries, null));
    for (const secret of ['private.example', 'someone', 'hush', app.Services[0].Id, app.Services[0].Calls[0].Id]) assert.ok(!text.includes(secret), secret);
    const { app: back } = readShared(JSON.parse(text), [], []);
    const [form, rows] = back.Screens[0].Blocks;
    const calls = back.Services[0].Calls;
    assert.deepEqual([form.Actions[0].CallId, rows.CallId], [calls[2].Id, calls[0].Id]);
    assert.deepEqual([back.Services[0].Url, back.Services[0].Secret, back.Player], ['', '', app.Player]);
    const plain = value => JSON.parse(JSON.stringify(value, (key, v) => (/Id$/.test(key) ? undefined : v)));
    assert.deepEqual(plain(back.Screens), plain(app.Screens));
    assert.deepEqual(plain(back.Services[0].Calls), plain(app.Services[0].Calls));
});

test('what does not belong in a live block or a service is dropped', () => {
    const file = copy(shareApp(newApp('Mine', [], 'Blank', tr), [], null));
    file.app.Services = [{ Name: 'S', Url: 'http://evil', Secret: 'x', Login: 'constructor', Calls: [{ Name: 'C', Method: 'TRACE', Script: 1, Records: { Use: 'toString', Data: 'no' } }, null] }, 7];
    file.app.Screens = [{ Title: 'S', Blocks: [{ Type: 'Rows', Call: 0, Width: 'x', Refresh: -5, Row: { Title: 5, Symbol: '../a', Facts: [{ Key: 1 }] }, Actions: [{ Label: 'Go', Call: 99, Does: 'Script', Url: 'javascript:alert(1)', Fields: [{ Kind: 'File' }, { Key: 'k', Kind: 'File' }] }, null] }] }];
    const { app } = readShared(file, [], []);
    const [service] = app.Services;
    assert.deepEqual([service.Url, service.Secret, service.Login, service.Calls[0].Method, service.Calls[0].Records.Use, service.Calls[0].Records.Data], ['', '', 'None', 'Get', 'Read', []]);
    const [block] = app.Screens[0].Blocks;
    assert.deepEqual([block.CallId, block.Width, block.Refresh, block.Row.Title, block.Row.Symbol, block.Row.Facts], [service.Calls[0].Id, 'Full', 10, '', '', []]);
    const [action] = block.Actions;
    assert.deepEqual([action.CallId, action.Does, action.Url, action.Fields.map(field => field.Kind)], [null, 'Call', '', ['Text']]);
});

test('a copied app shares no id with the first, and takes no login', () => {
    const app = loads();
    app.Services[0].Secret = 'kept';
    const made = copyApp({ ...app, Updated: 'x' }, 'Loads 2', ['loads']);
    const ids = value => JSON.stringify(value).match(/[0-9a-f]{32}/g);
    assert.ok(!ids(made).some(id => ids(app).includes(id)));
    assert.deepEqual([made.Slug, made.Services[0].Secret, 'Updated' in made], ['loads-2', '', false]);
    assert.equal(made.Screens[0].Blocks[1].CallId, made.Services[0].Calls[0].Id);
});

test('a list finds its own look from one row', () => {
    const row = guessRow({ id: 4, name: 'Glass Harbor', percentDone: 0.4, totalSize: 4e8, status: 'busy', eta: 90, meta: { name: 'inner' }, peersConnected: 3 });
    assert.deepEqual([row.Title, row.Line, row.Badge, row.Share, row.Most], ['{name}', '{totalSize|bytes} · {eta|duration}', '{status}', '{percentDone}', '']);
    assert.deepEqual(row.Facts.find(fact => fact.Value === '{peersConnected}'), { Key: 'Peers connected', Value: '{peersConnected}' });
    assert.equal(guessRow({ title: 'x', progress: 55 }).Most, '100');
    assert.equal(guessRow({}).Title, '');
    assert.deepEqual(listsOf({ a: { b: [{ c: 1 }, { c: 2 }] }, tags: ['x'] }), [{ path: 'a.b', count: 2 }]);
    assert.deepEqual(pathsOf({ a: { b: 1 }, 'x.y': 2, c: [1] }), [{ path: 'a.b', value: 1 }, { path: 'c', value: [1] }]);
});

test('the Books template opens on what is being read and lists every book', () => {
    const app = newApp('Shelf', [], 'Books', tr);
    assert.equal(app.Symbol, 'book');
    const blocks = app.Screens.flatMap(screen => screen.Blocks);
    assert.deepEqual([blocks[0].Type, blocks[0].Feed], ['NowPlaying', 'Reading']);
    assert.ok(blocks.some(block => block.Type === 'PosterGrid' && block.ItemTypes.join() === 'Book'));
    assert.ok(blocks.some(block => block.Type === 'Downloads'));
    assert.ok(blocks.every(block => block.ItemTypes.every(type => type === 'Book')));
});
