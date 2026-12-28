// necto_app_model.test.mjs
// Checks the templates a new app starts from, and the file that shares one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url), 'utf8');
const address = script => 'data:text/javascript;base64,' + Buffer.from(script).toString('base64');
// A script made from its text cannot import by a path, so the one the model takes from is put in its place.
const load = file => import(address(read(file).replace('./configurationpage?name=necto_app_style.js', () => address(read('necto_app_style.js')))));
const { BLOCK_TYPES, ITEM_TYPES, MOST_SCREENS, SLUG, TEMPLATES, buttonsOf, copyComponent, headingOf, newApp, newBlock, newComponent, newId, newPiece, readShared, shareApp, slugFrom } = await load('necto_apps_model.js');
const { SYMBOLS } = await load('necto_app_icons.js');

const tr = key => key;
const libraries = [{ Name: 'Films', ItemId: 'f1' }, { Name: 'Kids', ItemId: 'k1' }];
const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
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
    const component = newComponent('Hero', tr);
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

test('a component copied from another app points at no screen of that app', () => {
    const component = newComponent('Hero', tr);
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
