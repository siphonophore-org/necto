// necto_app_query.test.mjs
// Checks what each block asks Jellyfin for, how an item is shown, and the shared symbols.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = file => import('data:text/javascript;base64,' + readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/' + file, import.meta.url)).toString('base64'));
const { albumOf, arrangeItems, authorsOf, backdropOf, blockOf, captionOf, fittedShape, imageOf, itemsQuery, makersOf, namesIn, progressOf, safeLink, shapeOf, startsWith, yearList } = await load('necto_app_query.js');
const { SYMBOLS, addSymbols, findSymbols, hasSymbol, symbolOn, symbolPath, textOn } = await load('necto_app_icons.js');

const block = settings => ({
    Type: 'PosterGrid', ItemTypes: ['Movie'], LibraryId: null, Genres: [], Tags: [], YearFrom: null, YearTo: null, MinRating: null,
    Watched: 'All', FavoritesOnly: false, Sort: 'SortName', Descending: false, Limit: 12, Shape: 'Auto', ...settings
});

test('a block with no filter asks only for its kind and order', () => {
    const query = itemsQuery(block());
    assert.deepEqual(query.includeItemTypes, ['Movie']);
    assert.equal(query.limit, 12);
    assert.deepEqual(query.sortBy, ['SortName']);
    for (const key of ['parentId', 'genres', 'tags', 'years', 'isPlayed', 'isFavorite', 'minCommunityRating', 'searchTerm']) assert.equal(key in query, false, key);
    assert.deepEqual(itemsQuery(block({ ItemTypes: [] })).includeItemTypes, ['Movie', 'Series']);
});

test('every filter reaches the query', () => {
    const query = itemsQuery(block({ LibraryId: 'abc', Genres: ['Horror', 'Science Fiction & Fantasy'], Tags: ['x'], YearFrom: 1980, YearTo: 1982, MinRating: 7.5, Watched: 'Unplayed', FavoritesOnly: true, Sort: 'DateCreated', Descending: true }));
    assert.deepEqual(['parentId', 'genres', 'tags', 'years', 'minCommunityRating', 'isPlayed', 'isFavorite', 'sortBy', 'sortOrder'].map(k => query[k]),
        ['abc', ['Horror', 'Science Fiction & Fantasy'], ['x'], [1980, 1981, 1982], 7.5, false, true, ['DateCreated', 'SortName'], ['Descending']]);
    assert.equal(itemsQuery(block({ Watched: 'Played' })).isPlayed, true);
});

test('a full list never shuffles between pages', () => {
    assert.deepEqual(itemsQuery(block({ Sort: 'Random' })).sortBy, ['Random', 'SortName']);
    const page = itemsQuery(block({ Sort: 'Random' }), { start: 60, limit: 60, whole: true });
    assert.deepEqual(page.sortBy, ['SortName']);
    assert.equal(page.startIndex, 60);
    assert.equal(page.enableTotalRecordCount, true);
});

test('a search keeps the filters and lets the server rank', () => {
    const query = itemsQuery(block({ Genres: ['Horror'] }), { term: 'the & thing', limit: 60 });
    assert.equal(query.searchTerm, 'the & thing');
    assert.deepEqual(query.genres, ['Horror']);
    assert.equal('sortBy' in query, false);
});

test('a year range is open at either end', () => {
    assert.equal(yearList(null, null), null);
    assert.equal(yearList(null, 1950).at(-1), 1950);
    assert.equal(yearList(2020, null)[0], 2020);
    assert.ok(yearList(2020, null).includes(new Date().getFullYear()));
    assert.deepEqual(yearList(2150, null), [2150]);
});

test('the shape follows the items unless it is set', () => {
    assert.equal(shapeOf(block()), 'poster');
    assert.equal(shapeOf(block({ ItemTypes: ['MusicAlbum', 'Audio'] })), 'square');
    assert.equal(shapeOf(block({ ItemTypes: ['Episode'] })), 'wide');
    assert.equal(shapeOf(block({ ItemTypes: ['Movie', 'Episode'] })), 'poster');
    assert.equal(shapeOf(block({ Shape: 'Square' })), 'square');
    assert.equal(shapeOf(block({ Type: 'Continue' })), 'wide');
});

test('an item borrows the image that fits', () => {
    assert.match(imageOf({ Id: 'e', Type: 'Episode', SeriesId: 's', SeriesPrimaryImageTag: 'st', ImageTags: { Primary: 'et' } }, 'poster'), /^Items\/s\/Images\/Primary\?.*tag=st$/);
    assert.match(imageOf({ Id: 'e', Type: 'Episode', SeriesId: 's', SeriesPrimaryImageTag: 'st', ImageTags: { Primary: 'et' } }, 'wide'), /^Items\/e\/Images\/Primary/);
    assert.match(imageOf({ Id: 'm', Type: 'Movie', ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'] }, 'wide'), /^Items\/m\/Images\/Backdrop/);
    assert.equal(imageOf({ Id: 'm', Type: 'Movie' }, 'poster'), null);
});

test('a page borrows the backdrop of the show, and asks for the size it needs', () => {
    assert.match(backdropOf({ Id: 'm', BackdropImageTags: ['b'], ParentBackdropItemId: 's', ParentBackdropImageTags: ['p'] }), /^Items\/m\/Images\/Backdrop\?.*tag=b$/);
    assert.match(backdropOf({ Id: 'e', BackdropImageTags: [], ParentBackdropItemId: 's', ParentBackdropImageTags: ['p'] }), /^Items\/s\/Images\/Backdrop\?.*tag=p$/);
    assert.equal(backdropOf({ Id: 'b' }), null);
    assert.match(imageOf({ Id: 'm', Type: 'Movie', ImageTags: { Primary: 'p' } }, 'poster', 1000), /maxWidth=1000&/);
});

test('captions and progress', () => {
    assert.deepEqual(captionOf({ Type: 'Episode', Name: 'Pilot', SeriesName: 'Show', ParentIndexNumber: 1, IndexNumber: 0 }), ['Show', 'S1:E0 Pilot']);
    assert.deepEqual(captionOf({ Type: 'Movie', Name: 'Film', ProductionYear: 1999 }), ['Film', '1999']);
    assert.deepEqual(captionOf({ Type: 'MusicAlbum', Name: 'Album', AlbumArtist: 'Band' }), ['Album', 'Band']);
    assert.equal(progressOf({ UserData: { PlayedPercentage: 150 } }), 1);
    assert.equal(progressOf({}), 0);
});

test('only web links open', () => {
    assert.equal(safeLink('https://example.com'), 'https://example.com');
    for (const bad of ['javascript:alert(1)', ' https://x', 'data:text/html,x', '/web']) assert.equal(safeLink(bad), null);
});

test('every symbol has a path and text reads on every color', () => {
    for (const path of Object.values(SYMBOLS)) assert.match(path, /^M[\d.\sA-Za-z-]+$/);
    assert.equal(symbolPath('constructor'), SYMBOLS.grid);
    assert.equal(textOn('#ffffff'), '#000000');
    assert.equal(textOn('#101010'), '#ffffff');
    for (const color of ['#aa5cc3', '#00a4dc', '#101010']) assert.equal(symbolOn(color), '#ffffff');
    for (const color of ['#ffc107', '#a4d82a', '#ffffff']) assert.equal(symbolOn(color), '#000000');
});

test('a Material icon is found by its name', () => {
    addSymbols({ rocket: 'M1 1z', rocket_launch: 'M2 2z', skyrocket: 'M3 3z', movie: 'M4 4z' });
    assert.deepEqual(findSymbols('Rocket', 9), ['rocket', 'rocket_launch', 'skyrocket']);
    assert.deepEqual(findSymbols('rocket launch', 9), ['rocket_launch']);
    assert.equal(symbolPath('rocket_launch'), 'M2 2z');
    assert.equal(symbolPath('movie'), SYMBOLS.movie);
    assert.ok(!hasSymbol('toString'));
});

test('audiobooks take the shape most of their covers have, unless the block names one', () => {
    const covers = (...ratios) => ratios.map(ratio => ({ PrimaryImageAspectRatio: ratio }));
    const books = block({ ItemTypes: ['AudioBook'] });
    assert.equal(fittedShape(books, covers(0.66, 0.7, 1)), 'poster');
    assert.equal(fittedShape(books, covers(1, 1, 0.66)), 'square');
    assert.equal(fittedShape(books, covers(null, undefined)), 'square');
    assert.equal(fittedShape({ ...books, Shape: 'Square' }, covers(0.66)), 'square');
    assert.equal(fittedShape(block({ Type: 'Continue', Feed: 'Listening' }), covers(0.66)), 'poster');
    assert.equal(fittedShape(block({ Type: 'Continue', Feed: 'Resume' }), covers(0.66)), 'wide');
});

test('a letter narrows a list to the titles under it', () => {
    assert.equal(itemsQuery(block({ Letter: 'B' })).nameStartsWith, 'B');
    assert.equal(itemsQuery(block({ Letter: '#' })).nameLessThan, 'A');
    assert.deepEqual([startsWith('Éclair', 'E'), startsWith(' dune', 'D'), startsWith('1984', '#'), startsWith('Dune', '#'), startsWith('', '#')], [true, true, true, false, true]);
});

test('a list no screen has asks for what it was made for', () => {
    const query = itemsQuery(blockOf({ Genres: ['Drama'], ItemTypes: ['Movie'] }));
    assert.deepEqual([query.genres, query.includeItemTypes, query.sortBy[0]], [['Drama'], ['Movie'], 'SortName']);
});

test('resumable asks for what was started and not finished, alone', () => {
    const query = itemsQuery(block({ Watched: 'Resumable' }));
    assert.deepEqual([query.filters, 'isPlayed' in query], [['IsResumable'], false]);
    assert.ok(!('filters' in itemsQuery(block({ Watched: 'Played' }))));
});

test('a book asks for its author and shows it under the title', () => {
    assert.ok(itemsQuery(block({ ItemTypes: ['Book'] })).fields.includes('People'));
    assert.ok(!itemsQuery(block()).fields.includes('People'));
    const item = { Name: 'Fog', Type: 'Book', People: [{ Name: 'Ada', Type: 'Author' }, { Name: 'Bo', Type: 'Editor' }] };
    assert.deepEqual(authorsOf(item).map(person => person.Name), ['Ada']);
    assert.equal(shapeOf(block({ Type: 'Continue', Feed: 'Reading' })), 'poster');
});

test('a list is put in order and narrowed by author, artist, and album', () => {
    const book = (Name, ...names) => ({ Type: 'Book', Name, People: [...names.map(name => ({ Type: 'Author', Name: name })), { Type: 'Editor', Name: 'Aaron' }] });
    const song = (Name, AlbumArtist, Album, IndexNumber) => ({ Type: 'Audio', Name, AlbumArtist, Artists: [AlbumArtist, 'Guest'], Album, IndexNumber });
    const names = items => items.map(item => item.Name).join(' ');
    const books = [book('A', 'Zoe'), book('B'), book('C', 'Ben', 'Zoe'), { Type: 'AudioBook', Name: 'D', AlbumArtist: 'Cleo' }];
    assert.deepEqual(namesIn(books, makersOf), ['Ben', 'Cleo', 'Zoe']);
    assert.equal(names(arrangeItems(books, { sort: 'Maker' })), 'C D A B', 'one without an author comes last');
    assert.equal(names(arrangeItems(books, { sort: 'Maker', descending: true })), 'A D C B');
    assert.equal(names(arrangeItems(books, { sort: 'SortName', maker: 'Zoe' })), 'A C', 'any of its authors counts');
    const songs = [song('one', 'Kai', 'Two', 2), song('two', 'Kai', 'One', 1), song('three', 'Kai', 'Two', 1), song('four', 'Ada', 'Zed', 1)];
    assert.equal(names(arrangeItems(songs, { sort: 'Maker' })), 'four two three one', 'an album stays together');
    assert.equal(names(arrangeItems(songs, { sort: 'Album' })), 'two three one four');
    assert.equal(names(arrangeItems(songs, { album: 'Two', maker: 'Guest' })), 'one three');
    assert.deepEqual(namesIn(songs, albumOf), ['One', 'Two', 'Zed']);
});
