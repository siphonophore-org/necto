// necto_app_media.test.mjs
// Checks the timeline books and albums share, how files become books, and what a device is said to play.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookItem, bookWork, booksOf, chapterAt, deviceProfile, isBooks, isFilm, isMixed, keptProfile, laterPlace, markOf, mixed, musicWork, partAt, playsIn, playsSound, rewindAfter, shuffled, skipAt, startOf, TICKS, trackNames, trickplayOf } from '../../Jellyfin.Plugin.Necto/Web/necto_app_media.js';

const song = (id, seconds) => ({ Id: id, Name: 'Song ' + id, Type: 'Audio', RunTimeTicks: seconds * TICKS, Artists: ['Band'] });
const block = settings => ({ Type: 'PosterGrid', ItemTypes: ['AudioBook'], Watched: 'All', Sort: 'SortName', Descending: false, ...settings });
const book = (id, title, place, ticks = 100) => ({ Id: id, Title: title, Author: 'Writer ' + id, Ticks: ticks, PartIds: [id + '1', id + '2'], Place: place });
const at = (when, position = 10, finished = false) => ({ At: '2026-01-0' + when + 'T00:00:00Z', Position: position, Finished: finished });
const books = [book('b', 'Beta', at(1)), book('a', 'Alpha', at(3), 300), book('c', 'Gamma', at(2, 100, true), 200), book('d', 'Delta', null, 50)];
const files = books.flatMap(b => b.PartIds.map(id => ({ Id: id })));
const titles = (settings, term) => booksOf(block(settings), files, books, term).map(b => b.Title);

test('an album is laid out like a book, one chapter for each song', () => {
    const work = musicWork({ Id: 'x', Name: 'Album' }, [song('1', 60), song('2', 30)], null);
    assert.deepEqual(work.chapters, [{ name: 'Song 1', start: 0, end: 60 }, { name: 'Song 2', start: 60, end: 90 }]);
    assert.equal(chapterAt(work.chapters, 59), 0);
    assert.equal(chapterAt(work.chapters, 60), 1);
    assert.equal(partAt(work.parts, 60), 1);
    assert.equal(partAt(work.parts, 500), 1);
});

test('a book without chapters is one chapter, and a chapter without a name is numbered', () => {
    const Book = { Id: 'x', Title: 'Log', Ticks: 90 * TICKS };
    const parts = [{ Id: 'p', Start: 0, Ticks: 90 * TICKS }];
    assert.deepEqual(bookWork({ Book, Parts: parts, Chapters: [] }, n => 'Chapter ' + n).chapters, [{ name: 'Log', start: 0, end: 90 }]);
    assert.deepEqual(bookWork({ Book, Parts: parts, Chapters: [{ Name: 'One', Start: 0 }, { Start: 30 * TICKS }] }, n => 'Chapter ' + n).chapters.map(c => [c.name, c.end]), [['One', 30], ['Chapter 2', 90]]);
});

test('the files a block matches become their books once each', () => {
    assert.deepEqual(titles(), ['Alpha', 'Beta', 'Delta', 'Gamma']);
    assert.deepEqual(titles({ Descending: true }), ['Gamma', 'Delta', 'Beta', 'Alpha']);
    assert.deepEqual(titles({ Sort: 'DateCreated' }), ['Beta', 'Alpha', 'Gamma', 'Delta']);
    assert.deepEqual(titles({ Sort: 'Runtime' }), ['Delta', 'Beta', 'Gamma', 'Alpha']);
    assert.deepEqual(titles({ Watched: 'Played' }), ['Gamma']);
    assert.deepEqual(titles({ Watched: 'Unplayed' }), ['Alpha', 'Beta', 'Delta']);
    assert.deepEqual(titles({ Watched: 'Resumable' }).sort(), titles({ Type: 'Continue' }).sort());
    assert.deepEqual(titles({}, 'writer D'), ['Delta']);
    assert.deepEqual(titles({ Type: 'Continue', Feed: 'Listening' }), ['Alpha', 'Beta']);
    assert.deepEqual(booksOf(block(), files.slice(0, 1), books).map(b => b.Title), ['Beta']);
});

test('only a block of audiobooks alone shows whole books', () => {
    assert.ok(isBooks(block()));
    assert.ok(isBooks({ Type: 'Continue', Feed: 'Listening' }));
    assert.ok(!isBooks({ Type: 'Continue', Feed: 'Resume' }));
    assert.ok(!isBooks(block({ ItemTypes: ['AudioBook', 'Movie'] })));
    assert.equal(bookItem(books[0]).UserData.PlayedPercentage, 10);
});

test('the later place wins, wherever it was kept', () => {
    assert.equal(laterPlace(at(2), at(1)).At, at(2).At);
    assert.equal(laterPlace(at(1), at(2)).At, at(2).At);
    assert.equal(laterPlace(undefined, at(2)).At, at(2).At);
    assert.equal(laterPlace(at(1), null).At, at(1).At);
});

test('a film near its end is played, and starts over', () => {
    assert.deepEqual(markOf(95, 100, 'now'), { PlaybackPositionTicks: 0, Played: true, LastPlayedDate: 'now' });
    assert.equal(markOf(50, 100, 'now').PlaybackPositionTicks, 50 * TICKS);
    assert.equal(startOf({ UserData: { PlaybackPositionTicks: 50 * TICKS } }), 50);
    assert.equal(startOf({ UserData: { PlaybackPositionTicks: 50 * TICKS, Played: true } }), 0);
    assert.ok(!isFilm({ Type: 'Episode', LocationType: 'Virtual' }));
});

test('shuffling keeps every song', () => {
    const songs = ['1', '2', '3', '4'].map(id => song(id, 1));
    const mixed = shuffled(songs, () => 0);
    assert.notDeepEqual(mixed, songs);
    assert.deepEqual(mixed.map(s => s.Id).sort(), ['1', '2', '3', '4']);
});

test('a device is only sent what it plays', () => {
    const plain = deviceProfile(type => type.includes('mpegurl'), false, 4000000);
    assert.equal(plain.DirectPlayProfiles[0].VideoCodec, 'h264');
    assert.equal(plain.TranscodingProfiles[0].VideoCodec, 'h264');
    assert.equal(plain.MaxStreamingBitrate, 4000000);
    const phone = deviceProfile(() => true, true, null);
    assert.match(phone.DirectPlayProfiles[0].VideoCodec, /hevc/);
    assert.ok(phone.CodecProfiles.some(p => p.Conditions.some(c => c.Property === 'VideoCodecTag')));
    assert.deepEqual(deviceProfile(() => false, false, null).TranscodingProfiles, []);
});

test('a track is named without its format, unless two would share a name', () => {
    const track = (Index, DisplayTitle, Codec = 'subrip') => ({ Index, DisplayTitle, Codec, LocalizedDefault: 'Default', LocalizedHearingImpaired: 'Hearing Impaired' });
    assert.deepEqual([...trackNames([track(2, 'English SDH - Hearing Impaired - SUBRIP'), track(3, 'French - Default - SUBRIP')])], [[2, 'English SDH'], [3, 'French']]);
    assert.deepEqual([...trackNames([track(2, 'English - SUBRIP'), track(3, 'English - ASS', 'ass')]).values()], ['English - SUBRIP', 'English - ASS']);
    assert.equal(trackNames([track(1, 'English - Hearing Impaired - SUBRIP')]).get(1), 'English - Hearing Impaired');
});

test('a file of sound is kept as it is only when the device plays it', () => {
    const file = (Container, Codec) => ({ Container, MediaStreams: [{ Type: 'Audio', Codec }] });
    const phone = type => !/vorbis|wma/.test(type);
    assert.ok(playsSound(phone, file('mov,mp4,m4a,3gp,3g2,mj2', 'aac')));
    assert.ok(playsSound(phone, file('m4b', 'alac')));
    assert.ok(playsSound(phone, file('mp3', 'mp3')));
    assert.ok(!playsSound(phone, file('ogg', 'vorbis')));
    assert.ok(!playsSound(phone, file('asf', 'wmav2')));
    assert.ok(!playsSound(() => false, file('flac', 'flac')));
    assert.ok(playsSound(() => false, undefined));
    assert.equal(keptProfile('book').TranscodingProfiles[0].Container, 'mp3');
    assert.equal(keptProfile('film').TranscodingProfiles[0].Protocol, 'http');
});

test('settings follow what an app plays', () => {
    const app = (...blocks) => ({ Screens: [{ Blocks: blocks.map(block => ({ ItemTypes: [], ...block })) }] });
    assert.deepEqual(playsIn(app({ Type: 'Continue', Feed: 'Listening' }, { Type: 'PosterGrid', ItemTypes: ['AudioBook'] }, { Type: 'Downloads' })), { films: false, books: true, reading: false });
    assert.deepEqual(playsIn(app({ Type: 'PosterRow', ItemTypes: ['Movie'] })), { films: true, books: false, reading: false });
    assert.deepEqual(playsIn(app({ Type: 'Browse', BrowseBy: 'Libraries' })), { films: true, books: true, reading: true });
    assert.deepEqual(playsIn({ ...app({ Type: 'PosterRow', ItemTypes: ['Audio'] }), Components: [{ Pieces: [{ Block: null }, { Block: { Type: 'Continue', Feed: 'NextUp', ItemTypes: [] } }] }] }), { films: true, books: false, reading: false });
    assert.deepEqual(playsIn(app({ Type: 'Continue', Feed: 'Reading' }, { Type: 'PosterGrid', ItemTypes: ['Book'] })), { films: false, books: false, reading: true });
});

test('jumping back in offers only the books under way, the last heard first', () => {
    const at = (Position, At, Finished = false) => ({ Position, At, Finished });
    const books = [book('a', 'A', at(10, '2026-01-01T00:00:00Z')), book('b', 'B', at(10, '2026-01-02T00:00:00Z')), book('c', 'C', at(100, '2026-01-03T00:00:00Z', true)), book('d', 'D')];
    const files = books.map(one => ({ Id: one.PartIds[0] }));
    assert.deepEqual(booksOf(block({ Type: 'NowPlaying' }), files, books).map(one => one.Id), ['b', 'a']);
    assert.ok(isBooks(block({ Type: 'NowPlaying', ItemTypes: [], Feed: 'Listening' })));
});

test('a longer break hears more of a book again', () => {
    assert.deepEqual([0, 9999, 10000, 60000, 600000, 3600000, 86400000].map(rewindAfter), [0, 0, 2, 5, 10, 20, 30]);
});

test('a marked part is offered while it plays, and not at its very end', () => {
    const parts = [{ type: 'Unknown', start: 0, end: 100 }, { type: 'Intro', start: 10, end: 40 }];
    assert.equal(skipAt(parts, 5), null);
    assert.equal(skipAt(parts, 10).type, 'Intro');
    assert.equal(skipAt(parts, 39.5), null);
});

test('the pictures of a timeline come in the size closest to what is shown', () => {
    const size = Width => ({ Width, Height: Width / 2, TileWidth: 10, TileHeight: 10, ThumbnailCount: 50, Interval: 10000 });
    assert.equal(trickplayOf({}), null);
    assert.deepEqual(trickplayOf({ Trickplay: { m: { 160: size(160), 300: size(300), 900: size(900) } } }), { source: 'm', width: 300, shown: [300, 150], across: 10, down: 10, count: 50, every: 10 });
});

test('audiobooks stand whole among the other things a block shows', () => {
    const both = block({ ItemTypes: ['AudioBook', 'Book'] });
    assert.ok(isMixed(both));
    assert.ok(!isMixed(block()) && !isMixed(block({ ItemTypes: ['Book', 'Movie'] })) && !isMixed({ ...both, Type: 'Continue', Feed: 'Reading' }));
    const [heard, read] = [['Beta', 'Delta 10'], ['Alpha', 'Delta 2', 'Echo']].map(names => names.map(Name => ({ Name })));
    const named = items => items.map(item => item.Name);
    assert.deepEqual(named(mixed(both, heard, read)), ['Alpha', 'Beta', 'Delta 2', 'Delta 10', 'Echo']);
    assert.deepEqual(named(mixed({ ...both, Descending: true }, heard, read)), ['Echo', 'Delta 10', 'Delta 2', 'Beta', 'Alpha']);
    // Any other order takes turns, and so does a search, whose best matches come first.
    for (const found of [mixed({ ...both, Sort: 'DateCreated' }, heard, read), mixed(both, heard, read, 'a')]) assert.deepEqual(named(found), ['Beta', 'Alpha', 'Delta 10', 'Delta 2', 'Echo']);
});
