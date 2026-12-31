// necto_app_query.js
// What a block asks Jellyfin for, and how an item is shown. It touches no page, so the tests can run it alone.

const SQUARE = ['MusicAlbum', 'Audio', 'AudioBook', 'Playlist'];
const WIDE = ['Episode', 'MusicVideo', 'Video'];
const FIRST_YEAR = 1880;
// A cover narrower than this is a portrait.
const PORTRAIT = 0.85;

// IMAGES
// The kinds of image a card can show.
export const IMAGES = ['Primary', 'Backdrop', 'Thumb'];

// PAGE_SIZE
// How many items a full list reads at a time.
export const PAGE_SIZE = 60;

// itemsQuery
// Writes the query for the items a block matches.
//
// Inputs
// block [object]: The block.
// range [object]: start and limit, term for a search, and whole when the items are one page of the full list.
//
// Output
// [object]: What the SDK's getItems takes.
export function itemsQuery(block, { start = 0, limit = block.Limit, term = '', whole = false } = {}) {
    const query = {
        recursive: true,
        includeItemTypes: block.ItemTypes.length ? block.ItemTypes : ['Movie', 'Series'],
        startIndex: start,
        limit,
        // Jellyfin keeps a book's author with the people in it.
        fields: block.ItemTypes.includes('Book') ? ['PrimaryImageAspectRatio', 'People'] : ['PrimaryImageAspectRatio'],
        enableImageTypes: IMAGES,
        collapseBoxSetItems: false,
        enableTotalRecordCount: whole
    };
    if (block.LibraryId) query.parentId = block.LibraryId;
    if (block.Genres.length) query.genres = block.Genres;
    if (block.Tags.length) query.tags = block.Tags;
    const years = yearList(block.YearFrom, block.YearTo);
    if (years) query.years = years;
    if (block.MinRating) query.minCommunityRating = block.MinRating;
    if (block.Watched === 'Resumable') query.filters = ['IsResumable'];
    else if (block.Watched !== 'All') query.isPlayed = block.Watched === 'Played';
    if (block.FavoritesOnly) query.isFavorite = true;
    if (block.Letter === '#') query.nameLessThan = 'A';
    else if (block.Letter) query.nameStartsWith = block.Letter;
    if (term) {
        query.searchTerm = term;
        return query;
    }
    // A random order changes on every request, so a full list read in pages would repeat items.
    const sort = whole && block.Sort === 'Random' ? 'SortName' : block.Sort;
    query.sortBy = sort === 'SortName' ? ['SortName'] : [sort, 'SortName'];
    query.sortOrder = [block.Descending ? 'Descending' : 'Ascending'];
    return query;
}

// startsWith
// Tells whether a title stands under a letter, where # holds the ones that start with a number or a sign.
export function startsWith(title, letter) {
    const first = title.trim().normalize('NFKD')[0]?.toUpperCase() || '';
    return letter === '#' ? first < 'A' : first === letter;
}

// blockOf
// Makes a block that no screen has, such as everything in one genre, with the settings of a new one for the rest.
export function blockOf(settings) {
    return {
        Id: '', Type: 'PosterGrid', Title: '', ItemTypes: [], LibraryId: null, Genres: [], Tags: [], YearFrom: null, YearTo: null, MinRating: null, Watched: 'All', FavoritesOnly: false,
        Sort: 'SortName', Descending: false, Limit: PAGE_SIZE, Shape: 'Auto', ShowTitles: true, ...settings
    };
}

// yearList
// Lists every year in a range, since Jellyfin matches years one by one.
//
// Inputs
// from [number]: The first year, or null.
// to [number]: The last year, or null.
//
// Output
// [Array<number>]: The years, or null with no range.
export function yearList(from, to) {
    if (!from && !to) return null;
    const first = from || FIRST_YEAR;
    const last = to || Math.max(new Date().getFullYear() + 5, first);
    return Array.from({ length: Math.max(last - first + 1, 1) }, (_, i) => first + i);
}

// shapeOf
// Picks the shape a block draws in.
//
// Inputs
// block [object]: The block.
//
// Output
// [string]: poster, square, or wide.
export function shapeOf(block) {
    if (block.Type === 'Continue') return { Listening: 'square', Reading: 'poster' }[block.Feed] || 'wide';
    if (block.Shape !== 'Auto') return block.Shape.toLowerCase();
    const types = block.ItemTypes;
    if (types.length && types.every(t => SQUARE.includes(t))) return 'square';
    return types.length && types.every(t => WIDE.includes(t)) ? 'wide' : 'poster';
}

// fittedShape
// Picks the shape for the items a block found, so audiobooks with portrait covers are drawn as portraits.
//
// Inputs
// block [object]: The block.
// items [Array<object>]: What it found, each with its image's PrimaryImageAspectRatio when that is known.
//
// Output
// [string]: poster, square, or wide.
export function fittedShape(block, items) {
    const shape = shapeOf(block);
    if (shape !== 'square' || (block.Shape !== 'Auto' && block.Type !== 'Continue')) return shape;
    const ratios = items.map(item => item.PrimaryImageAspectRatio).filter(ratio => ratio > 0).sort((a, b) => a - b);
    return ratios.length && ratios[Math.floor(ratios.length / 2)] < PORTRAIT ? 'poster' : 'square';
}

// imageOf
// Finds the image that suits an item in a shape, borrowing the show's for an episode.
//
// Inputs
// item [object]: The item, as Jellyfin sends it.
// shape [string]: poster, square, or wide.
// width [number]: The most pixels across it needs, or nothing for a card's.
//
// Output
// [string]: The image's address from the server's root, or null when it has none.
export function imageOf(item, shape, width = shape === 'wide' ? 640 : 400) {
    const tags = item.ImageTags || {};
    const choices = {
        primary: [item.Id, 'Primary', tags.Primary],
        thumb: [item.Id, 'Thumb', tags.Thumb],
        backdrop: [item.Id, 'Backdrop', item.BackdropImageTags?.[0]],
        parentThumb: [item.ParentThumbItemId, 'Thumb', item.ParentThumbImageTag],
        parentBackdrop: [item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags?.[0]],
        series: [item.SeriesId, 'Primary', item.SeriesPrimaryImageTag],
        album: [item.AlbumId, 'Primary', item.AlbumPrimaryImageTag]
    };
    const episode = item.Type === 'Episode';
    const order = shape !== 'wide' ? (episode ? ['series', 'primary'] : ['primary', 'album', 'series'])
        : episode || item.Type === 'Video' || item.Type === 'MusicVideo' ? ['primary', 'thumb', 'parentThumb', 'backdrop', 'parentBackdrop']
            : ['thumb', 'backdrop', 'primary', 'album'];
    const [id, type, tag] = order.map(name => choices[name]).find(choice => choice[0] && choice[2]) || [];
    return id ? 'Items/' + id + '/Images/' + type + '?maxWidth=' + width + '&quality=90&tag=' + encodeURIComponent(tag) : null;
}

// backdropOf
// Finds the picture behind an item, its own or its show's.
//
// Inputs
// item [object]: The item, as Jellyfin sends it.
//
// Output
// [string]: The image's address from the server's root, or null when it has none.
export function backdropOf(item) {
    const [id, tag] = item.BackdropImageTags?.[0] ? [item.Id, item.BackdropImageTags[0]] : [item.ParentBackdropItemId, item.ParentBackdropImageTags?.[0]];
    return id && tag ? 'Items/' + id + '/Images/Backdrop?maxWidth=1920&quality=80&tag=' + encodeURIComponent(tag) : null;
}

// authorsOf
// Lists who wrote a book.
export const authorsOf = item => (item.People || []).filter(person => person.Type === 'Author');

// makersOf
// Lists the names an item can be found under: a book's authors, and the artists of an album or a song.
export function makersOf(item) {
    const names = item.Type === 'Book' ? authorsOf(item).map(person => person.Name) : [item.AlbumArtist, ...item.Artists || []];
    return [...new Set(names.filter(Boolean))];
}

// namesIn
// Lists every author and artist, or every album, among items, once each and in order.
//
// Inputs
// items [Array<object>]: The items.
// of [function]: Answers with the names of one item.
export const namesIn = (items, of) => [...new Set(items.flatMap(of))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

// albumOf
// The album a song is from, as a list that is empty for anything else.
export const albumOf = item => (item.Type === 'Audio' && item.Album ? [item.Album] : []);

// arrangeItems
// Puts items in order by author or artist, or by album, and leaves out the ones under another name.
//
// Inputs
// items [Array<object>]: The items, in the order they have among equals.
// sort [string]: Maker, Album, or any other, which keeps the order they come in.
// descending [boolean]: Whether the names run from Z to A.
// maker [string]: The author or artist to keep, or nothing for all.
// album [string]: The album to keep, in the same way.
//
// Output
// [Array<object>]: The items to show. One without a name comes last either way.
export function arrangeItems(items, { sort, descending, maker, album }) {
    const found = items.filter(item => (!maker || makersOf(item).includes(maker)) && (!album || albumOf(item).includes(album)));
    if (sort !== 'Maker' && sort !== 'Album') return found;
    const compare = (a, b) => (!a || !b ? Number(!a) - Number(!b) : a.localeCompare(b, undefined, { numeric: true }) * (descending ? -1 : 1));
    const first = item => (sort === 'Maker' ? makersOf(item) : albumOf(item))[0];
    // The songs of an album stay together, in its own order.
    return found.sort((a, b) => compare(first(a), first(b)) || (a.Album || '').localeCompare(b.Album || '') || (a.ParentIndexNumber ?? 0) - (b.ParentIndexNumber ?? 0) || (a.Type === 'Audio' ? (a.IndexNumber ?? 0) - (b.IndexNumber ?? 0) : 0));
}

// captionOf
// Writes the two lines under an item.
//
// Inputs
// item [object]: The item, as Jellyfin sends it.
//
// Output
// [Array<string>]: The title, and a second line that may be empty.
export function captionOf(item) {
    if (item.Type === 'Episode') {
        const place = item.ParentIndexNumber != null && item.IndexNumber != null ? 'S' + item.ParentIndexNumber + ':E' + item.IndexNumber + ' ' : '';
        return item.SeriesName ? [item.SeriesName, place + item.Name] : [place + item.Name, ''];
    }
    if (item.Type === 'Book' && authorsOf(item).length) return [item.Name, authorsOf(item).map(person => person.Name).join(', ')];
    if (item.AlbumArtist || item.Artists?.length) return [item.Name, item.AlbumArtist || item.Artists.join(', ')];
    return [item.Name, item.ProductionYear ? String(item.ProductionYear) : ''];
}

// progressOf
// Reads how far the viewer is through an item.
//
// Inputs
// item [object]: The item, as Jellyfin sends it.
//
// Output
// [number]: From 0 to 1, where 0 shows no bar.
export function progressOf(item) {
    return Math.min(Math.max((item.UserData?.PlayedPercentage || 0) / 100, 0), 1);
}

// safeLink
// Lets only a web address through, so a link can never run a script.
//
// Inputs
// url [string]: The address.
//
// Output
// [string]: The address, or null.
export function safeLink(url) {
    return /^https?:\/\//i.test(url) ? url : null;
}
