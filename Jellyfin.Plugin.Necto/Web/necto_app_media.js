// necto_app_media.js
// What is played and how: books and albums on one timeline, and what a device can play. It touches no page, so the tests can run it alone.

export const TICKS = 10000000;

const SOUND = ['Audio'];
const FILMS = ['Movie', 'Episode', 'Video', 'MusicVideo'];
// Jellyfin counts an item as played from here on, and starts it over the next time.
const FINISHED = 0.9;

export const isFilm = item => FILMS.includes(item.Type) && item.LocationType !== 'Virtual';
export const isSong = item => SOUND.includes(item.Type) && item.LocationType !== 'Virtual';

// bookWork
// Lays a book out for the player.
//
// Inputs
// detail [object]: The book, as the server sends it.
// numbered [function]: Names a chapter that has no name, from its number.
//
// Output
// [object]: The work: its id, kind, title, line, image, length and parts in ticks, and chapters in seconds.
export function bookWork(detail, numbered) {
    const { Book } = detail;
    const list = detail.Chapters.length ? detail.Chapters : [{ Name: Book.Title, Start: 0 }];
    return {
        id: Book.Id, kind: 'book', title: Book.Title, line: Book.Author || '', narrator: detail.Narrator || '', overview: detail.Overview || '', year: Book.Year,
        image: Book.ImageItemId ? 'Items/' + Book.ImageItemId + '/Images/Primary?maxWidth=1000&quality=90&tag=' + Book.ImageTag : null,
        ratio: Book.ImageRatio || null,
        ticks: Book.Ticks,
        parts: detail.Parts.map(part => ({ id: part.Id, start: part.Start, ticks: part.Ticks })),
        chapters: list.map((c, i) => ({ name: c.Name || numbered(i + 1), start: c.Start / TICKS, end: (list[i + 1]?.Start ?? Book.Ticks) / TICKS }))
    };
}

// musicWork
// Lays songs out like the chapters of a book, so one player plays both.
//
// Inputs
// item [object]: The album, the playlist, or the song they belong to.
// songs [Array<object>]: The songs in order.
// image [string]: The address of the cover, or null.
//
// Output
// [object]: The work, as bookWork makes it.
export function musicWork(item, songs, image) {
    let start = 0;
    const parts = songs.map(song => {
        const part = { id: song.Id, start, ticks: song.RunTimeTicks || 0, name: song.Name, line: song.Artists?.join(', ') || song.AlbumArtist || '' };
        start += part.ticks;
        return part;
    });
    return {
        id: item.Id, kind: 'music', title: item.Name, line: item.AlbumArtist || item.Artists?.join(', ') || '', image, ticks: start, parts,
        chapters: parts.map(part => ({ name: part.name, start: part.start / TICKS, end: (part.start + part.ticks) / TICKS }))
    };
}

// shuffled
// Puts songs in a random order.
export function shuffled(songs, random = Math.random) {
    const list = [...songs];
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

// chapterAt
// Finds the chapter that holds a place, in seconds.
export function chapterAt(chapters, at) {
    let found = 0;
    chapters.forEach((chapter, i) => { if (chapter.start <= at + 0.05) found = i; });
    return found;
}

// partAt
// Finds the file that holds a place, in seconds.
export function partAt(parts, at) {
    const index = parts.findIndex(part => at < (part.start + part.ticks) / TICKS);
    return index < 0 ? parts.length - 1 : index;
}

// laterPlace
// Picks the later of this device's place in a book and the server's.
export function laterPlace(own, server) {
    return own && (!server || Date.parse(own.At) >= Date.parse(server.At)) ? own : server;
}

// isBooks
// Tells whether a block shows audiobooks alone, which are drawn as whole books and not as files.
export function isBooks(block) {
    return block.Type === 'Continue' ? block.Feed === 'Listening' : block.ItemTypes.length === 1 && block.ItemTypes[0] === 'AudioBook';
}

// booksOf
// Turns the files a block matches into their books, in the block's order.
//
// Inputs
// block [object]: The block.
// files [Array<object>]: The files Jellyfin found, in order.
// books [Array<object>]: Every book, with its latest place.
// term [string]: What the reader searches for, in a title or an author.
//
// Output
// [Array<object>]: The books.
export function booksOf(block, files, books, term = '') {
    const byPart = new Map(books.flatMap(book => book.PartIds.map(id => [id, book])));
    const going = book => book.Place && !book.Place.Finished && book.Place.Position > 0;
    const heard = book => (book.Place ? Date.parse(book.Place.At) : 0);
    const words = term.trim().toLowerCase();
    let found = [...new Set(files.map(file => byPart.get(file.Id)).filter(Boolean))].filter(book => (book.Title + ' ' + (book.Author || '')).toLowerCase().includes(words));
    if (block.Type === 'Continue') return found.filter(going).sort((a, b) => heard(b) - heard(a));
    // Jellyfin marks each file, so only the place says whether a whole book was finished.
    if (block.Watched !== 'All') found = found.filter(book => !!book.Place?.Finished === (block.Watched === 'Played'));
    const order = { SortName: (a, b) => a.Title.localeCompare(b.Title), DatePlayed: (a, b) => heard(a) - heard(b), Runtime: (a, b) => a.Ticks - b.Ticks }[words ? 'SortName' : block.Sort];
    if (order) found.sort(order);
    return order && block.Descending && !words ? found.reverse() : found;
}

// bookItem
// Dresses a book as the item a card draws.
export function bookItem(book) {
    const place = book.Place;
    return {
        Id: book.Id, Type: 'AudioBook', Name: book.Title, AlbumArtist: book.Author, ProductionYear: book.Year, AlbumId: book.ImageItemId, AlbumPrimaryImageTag: book.ImageTag, PrimaryImageAspectRatio: book.ImageRatio,
        ImageBlurHashes: book.ImageBlurHash ? { Primary: { [book.ImageTag]: book.ImageBlurHash } } : {},
        UserData: { IsFavorite: !!book.Favorite, Played: !!place?.Finished, PlayedPercentage: place && !place.Finished ? place.Position / book.Ticks * 100 : 0 }
    };
}

// startOf
// Says where a film continues, in seconds.
export function startOf(item) {
    return item.UserData?.Played ? 0 : (item.UserData?.PlaybackPositionTicks || 0) / TICKS;
}

// markOf
// Writes what a film watched without the server leaves on it.
//
// Inputs
// at [number]: The place, in seconds.
// whole [number]: The film's length, in seconds.
// when [string]: When it was watched.
//
// Output
// [object]: The mark, as Jellyfin takes it.
export function markOf(at, whole, when) {
    const played = whole > 0 && at / whole >= FINISHED;
    return { PlaybackPositionTicks: played ? 0 : Math.round(at * TICKS), Played: played, LastPlayedDate: when };
}

// deviceProfile
// Tells Jellyfin what this device plays, so it converts only what it has to.
//
// Inputs
// can [function]: Tells whether the browser plays a type, such as video/mp4; codecs="avc1.640029".
// ios [boolean]: Whether this is an iPhone or iPad, which also shows HDR.
// bitrate [number]: The most bits a second, or null for no limit.
//
// Output
// [object]: The device profile.
export function deviceProfile(can, ios, bitrate) {
    const has = (container, codec) => can(container + '; codecs="' + codec + '"');
    const video = ['h264', has('video/mp4', 'hvc1.1.6.L120.90') && 'hevc', has('video/mp4', 'av01.0.08M.08') && 'av1', has('video/mp4', 'vp09.00.40.08') && 'vp9'].filter(Boolean);
    const audio = ['aac', 'mp3', has('audio/mp4', 'ac-3') && 'ac3', has('audio/mp4', 'ec-3') && 'eac3', has('audio/mp4', 'flac') && 'flac', has('audio/mp4', 'opus') && 'opus'].filter(Boolean);
    const direct = [{ Type: 'Video', Container: ios ? 'mp4,m4v,mov' : 'mp4,m4v', VideoCodec: video.join(','), AudioCodec: audio.join(',') }];
    if (has('video/webm', 'vp9')) direct.push({ Type: 'Video', Container: 'webm', VideoCodec: ['vp8', 'vp9', video.includes('av1') && 'av1'].filter(Boolean).join(','), AudioCodec: 'vorbis,opus' });
    const hls = can('application/vnd.apple.mpegurl');
    const only = (property, value, required = false) => ({ Condition: 'EqualsAny', Property: property, Value: value, IsRequired: required });
    const most = value => ({ Condition: 'LessThanEqual', Property: 'VideoLevel', Value: String(value), IsRequired: false });
    const range = only('VideoRangeType', ios ? 'SDR|HDR10|HDR10Plus|HLG' : 'SDR');
    const straight = { Condition: 'NotEquals', Property: 'IsInterlaced', Value: 'true', IsRequired: false };
    return {
        MaxStreamingBitrate: bitrate || 120000000,
        DirectPlayProfiles: direct,
        TranscodingProfiles: hls ? [{
            Type: 'Video', Container: 'mp4', Protocol: 'hls', Context: 'Streaming', VideoCodec: video.includes('hevc') ? 'hevc,h264' : 'h264',
            AudioCodec: ['aac', audio.includes('ac3') && 'ac3', audio.includes('eac3') && 'eac3'].filter(Boolean).join(','), MaxAudioChannels: ios ? '6' : '2', MinSegments: 2, BreakOnNonKeyFrames: false
        }] : [],
        CodecProfiles: [
            // A browser plays the first sound track only, so another one is sent on its own.
            { Type: 'VideoAudio', Conditions: [{ Condition: 'Equals', Property: 'IsSecondaryAudio', Value: 'false', IsRequired: false }] },
            { Type: 'Video', Codec: 'h264', Conditions: [only('VideoProfile', 'high|main|baseline|constrained baseline'), range, most(52), straight] },
            // Safari refuses HEVC under any other tag.
            { Type: 'Video', Codec: 'hevc', Conditions: [only('VideoProfile', 'main|main 10'), range, most(153), straight, ...(ios ? [only('VideoCodecTag', 'hvc1', true)] : [])] },
            { Type: 'Video', Codec: 'av1,vp9', Conditions: [range] }
        ],
        SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }]
    };
}

// trackNames
// Names a film's sound tracks or subtitles, without the file format and other notes that tell a viewer nothing.
//
// Inputs
// streams [Array<object>]: The tracks of one kind, as Jellyfin sends them.
//
// Output
// [Map<number, string>]: The name of each track by its index. Tracks that would share a name keep Jellyfin's own.
export function trackNames(streams) {
    const whole = stream => stream.DisplayTitle || stream.Language || '';
    const brief = stream => {
        const parts = whole(stream).split(' - ');
        const drop = [stream.Codec, stream.LocalizedDefault, stream.LocalizedExternal, /\bSDH\b/.test(parts[0]) && stream.LocalizedHearingImpaired].filter(Boolean).map(note => note.toLowerCase());
        return parts.filter((part, i) => i === 0 || !drop.includes(part.toLowerCase())).join(' - ');
    };
    const names = streams.map(brief);
    return new Map(streams.map((stream, i) => [stream.Index, names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : whole(stream)]));
}
