// necto_apps_model.js
// What an app is made of: its blocks and their choices, the templates a new app starts from, and the file that shares one.

import { styleOf } from './configurationpage?name=necto_app_style.js';

export const MOST_SCREENS = 5;
export const MOST_BLOCKS = 30;
export const MOST_ITEMS = 60;
export const MOST_COMPONENTS = 30;
export const MOST_PIECES = 20;
export const SLUG = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
const FORMAT = 'necto-app';
const VERSION = 1;
const LONGEST_ICON = 8 * 1024 * 1024;

// BLOCK_TYPES
// Each kind of block with its name, its icon in the dashboard, and its color on a chart.
export const BLOCK_TYPES = [
    { type: 'Featured', name: 'AppsBlockFeatured', icon: 'featured_video', color: 'red' },
    { type: 'PosterGrid', name: 'AppsBlockPosterGrid', icon: 'grid_view', color: 'blue' },
    { type: 'PosterRow', name: 'AppsBlockPosterRow', icon: 'view_carousel', color: 'purple' },
    { type: 'List', name: 'AppsBlockList', icon: 'view_list', color: 'blue' },
    { type: 'Continue', name: 'ContinueWatching', icon: 'play_circle', color: 'green' },
    { type: 'NowPlaying', name: 'AppsBlockNowPlaying', icon: 'not_started', color: 'green' },
    { type: 'Upcoming', name: 'AppsBlockUpcoming', icon: 'event', color: 'orange' },
    { type: 'Surprise', name: 'AppsBlockSurprise', icon: 'casino', color: 'red' },
    { type: 'Progress', name: 'AppsBlockProgress', icon: 'donut_large', color: 'yellow' },
    { type: 'Search', name: 'AppsBlockSearch', icon: 'search', color: 'orange' },
    { type: 'Browse', name: 'AppsBlockBrowse', icon: 'category', color: 'teal' },
    { type: 'Requests', name: 'TabRequests', icon: 'playlist_add', color: 'pink' },
    { type: 'Text', name: 'AppsBlockText', icon: 'text_fields', color: 'teal' },
    { type: 'Links', name: 'HeaderLinks', icon: 'link', color: 'pink' },
    { type: 'Downloads', name: 'DownloadManager', icon: 'download', color: 'yellow' },
    { type: 'Component', name: 'AppsBlockComponent', icon: 'dashboard_customize', color: 'purple' }
];

export const BROWSE = { Genres: 'Genres', Libraries: 'HeaderLibraries', Collections: 'Collections', Authors: 'Authors' };
export const REQUESTS = { Both: 'AppsRequestsBoth', Search: 'Search', Mine: 'RequestsMyRequests' };

// PIECES
// The kinds of piece a component is made of, each with its name and its icon in the builder.
export const PIECES = {
    Heading: ['RequestsLabelHeading', 'title'], Text: ['LabelTypeText', 'notes'], Symbol: ['MenuLinksLabelIcon', 'star'], Image: ['AppsLabelArtwork', 'image'],
    Button: ['AppsPieceButton', 'smart_button'], Items: ['Items', 'view_carousel'], Divider: ['AppsTabMarkLine', 'horizontal_rule'],
    Greeting: ['AppsPieceGreeting', 'waving_hand'], Count: ['AppsPieceCount', 'pin']
};
export const PIECE_SIZES = { Small: 'Small', Medium: 'AppsWeightMedium', Large: 'Large' };
export const TARGETS = { Screen: 'AppsLabelScreen', Item: 'AppsTargetItem', Link: 'ButtonWebsite' };
export const LAYOUTS = { Stack: 'AppsLayoutStack', Side: 'AppsLayoutSide' };
export const ALIGNS = { Left: 'AppsAlignLeft', Center: 'AppsAlignCenter' };
export const GROUNDS = { None: 'None', Panel: 'AppsGroundPanel', Color: 'AppsValueAppColor', Picture: 'AppsLabelArtwork' };
// The blocks an Items piece can be.
export const PIECE_BLOCKS = { PosterRow: 'AppsBlockPosterRow', PosterGrid: 'AppsBlockPosterGrid', List: 'AppsBlockList', Continue: 'ContinueWatching' };

// ITEM_TYPES
// The kinds of item a block can show, with the key of each one's name.
export const ITEM_TYPES = {
    Movie: 'Movies', Series: 'Shows', Episode: 'Episodes', BoxSet: 'Collections', Playlist: 'Playlists', MusicAlbum: 'Albums',
    Audio: 'Songs', AudioBook: 'HeaderAudioBooks', Book: 'Books', MusicVideo: 'MusicVideos', Video: 'HeaderVideos'
};
export const SORTS = {
    SortName: 'Name', DateCreated: 'DateAdded', PremiereDate: 'ReleaseDate', CommunityRating: 'CommunityRating',
    DatePlayed: 'DatePlayed', PlayCount: 'PlayCount', Runtime: 'Runtime', Random: 'OptionRandom'
};
export const SHAPES = { Auto: 'Auto', Poster: 'Poster', Square: 'AppsShapeSquare', Wide: 'AppsShapeWide' };
export const WATCHED = { All: 'All', Played: 'Watched', Unplayed: 'AppsOptionUnwatched', Resumable: 'AppsOptionResumable' };
export const FEEDS = { Resume: 'ContinueWatching', NextUp: 'NextUp', Listening: 'HeaderContinueListening' };

// BUTTONS
// The buttons on an item's page, with the key of each one's name.
export const BUTTONS = { Play: 'Play', StartOver: 'AppsPageStartOver', Shuffle: 'Shuffle', Download: 'Download', Favorite: 'Favorite', Played: 'Played', Details: 'LabelDetails', Another: 'AppsPageAnother', Jellyfin: 'AppsPageOpenInJellyfin' };
export const LOOKS = { Both: 'AppsLookBoth', Icon: 'MenuLinksLabelIcon', Text: 'LabelTypeText' };
export const STYLES = { Primary: 'AppsStylePrimary', Secondary: 'AppsStyleSecondary', Plain: 'AppsStylePlain', Destructive: 'AppsStyleDestructive' };
const NEW_LOOKS = {
    Play: ['Both', 'Both', 'Primary'], StartOver: ['Icon', 'Both', 'Secondary'], Shuffle: ['Icon', 'Both', 'Secondary'],
    Download: ['Icon', 'Both', 'Secondary'], Favorite: ['Icon', 'Icon', 'Secondary'], Played: ['Icon', 'Icon', 'Secondary'],
    Details: ['Icon', 'Both', 'Secondary'], Another: ['Icon', 'Both', 'Secondary'], Jellyfin: ['Icon', 'Both', 'Secondary']
};

// TEMPLATES
// What a new app can start from, with the key of each one's name.
export const TEMPLATES = {
    Audiobooks: 'HeaderAudioBooks', MoviesAndShows: 'MoviesAndShows', Music: 'Music', Blank: 'AppsTemplateBlank'
};

// slugFrom
// Makes an address from a name, one no other app has.
//
// Inputs
// name [string]: The app's name.
// taken [Array<string>]: The addresses in use.
//
// Output
// [string]: The address, such as movie-night.
export function slugFrom(name, taken) {
    const base = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 30).replace(/^-+|-+$/g, '') || 'app';
    const used = ['preview', ...taken];
    let slug = base;
    for (let i = 2; used.includes(slug); i++) slug = base + '-' + i;
    return slug;
}

// newId
// Makes an id. The browser's own way is missing on a page served without https.
export function newId() {
    const hex = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// buttonsOf
// Lists every button once, with a new app's look for one that is missing or not known.
//
// Inputs
// from [Array<object>]: The buttons an app has, or none.
//
// Output
// [Array<object>]: All of the buttons, in their order.
export function buttonsOf(from) {
    return Object.keys(BUTTONS).map(Button => {
        const own = list(from).find(entry => entry?.Button === Button) || {};
        const [narrow, wide, style] = NEW_LOOKS[Button];
        return { Button, Narrow: Object.hasOwn(LOOKS, own.Narrow) ? own.Narrow : narrow, Wide: Object.hasOwn(LOOKS, own.Wide) ? own.Wide : wide, Style: Object.hasOwn(STYLES, own.Style) ? own.Style : style };
    });
}

// newBlock
// Starts a block of a type with settings that show something at once.
//
// Inputs
// type [string]: The kind of block.
// settings [object]: Settings to start with instead.
//
// Output
// [object]: The block.
export function newBlock(type, settings) {
    return {
        Id: newId(), Type: type, Title: '', Text: '', ItemTypes: ['PosterGrid', 'PosterRow', 'List', 'Search', 'Featured', 'Browse', 'Surprise', 'Progress'].includes(type) ? ['Movie'] : [], LibraryId: null, Genres: [], Tags: [],
        YearFrom: null, YearTo: null, MinRating: null, Watched: 'All', FavoritesOnly: false, Sort: 'SortName', Descending: false,
        Limit: { Featured: 5, List: 6 }[type] || 12, Shape: 'Auto', ShowTitles: true, Feed: 'Resume', Links: [], ItemIds: [], Rotate: true, BrowseBy: 'Genres', Requests: 'Both', ComponentId: null, ...settings
    };
}

// headingOf
// The heading a new block starts with, which says what it shows. A block an administrator filters has none, since only they know what it holds.
export function headingOf(block, tr) {
    if (block.Type === 'Continue') return tr(FEEDS[block.Feed]);
    if (block.Type === 'Browse') return tr(BROWSE[block.BrowseBy]);
    return ['NowPlaying', 'Upcoming', 'Surprise', 'Progress', 'Downloads'].includes(block.Type) ? tr(BLOCK_TYPES.find(kind => kind.type === block.Type).name) : '';
}

// newPiece
// Starts a piece of a component.
export function newPiece(kind, settings) {
    return { Kind: kind, Text: '', Size: 'Medium', Symbol: kind === 'Symbol' ? 'star' : '', Shape: 'Auto', ItemId: null, Target: 'Screen', ScreenId: null, Url: '', Style: 'Primary', Block: { Items: () => newBlock('PosterRow'), Count: () => newBlock('Progress') }[kind]?.() || null, ...settings };
}

// newComponent
// Starts a component with a heading, a text, and a button, so it shows something at once.
//
// Inputs
// name [string]: Its name in the builder.
// tr [function]: Reads a string by its key.
//
// Output
// [object]: The component.
export function newComponent(name, tr) {
    return {
        Id: newId(), Name: name, Layout: 'Stack', Align: 'Left', Background: 'Panel', ItemId: null,
        Pieces: [newPiece('Heading', { Text: name }), newPiece('Text', { Text: tr('AppsNewPieceText') }), newPiece('Button', { Text: tr('StateOpen') })]
    };
}

// copyComponent
// Copies a component into another app. A screen of the first app means nothing there, so its buttons point nowhere until one is picked.
export function copyComponent(component, screens) {
    const copy = structuredClone(component);
    copy.Id = newId();
    for (const piece of copy.Pieces) {
        if (!screens.some(screen => screen.Id === piece.ScreenId)) piece.ScreenId = null;
        if (piece.Block) piece.Block.Id = newId();
    }
    return copy;
}

// templateLook
// A template's color, symbol, and screens, whose names are in the administrator's language.
function templateLook(template, tr) {
    // A block that is alone on its screen has the screen's title over it.
    const screen = (title, symbol, ...blocks) => ({ Id: newId(), Title: title, Symbol: symbol, Blocks: blocks.map(block => (block.Title || blocks.length < 2 ? block : { ...block, Title: headingOf(block, tr) })) });
    const newest = types => newBlock('PosterRow', { Title: tr('AppsBlockRecentlyAdded'), ItemTypes: types, Sort: 'DateCreated', Descending: true });
    const search = types => screen(tr('Search'), 'search', newBlock('Search', { ItemTypes: types }));
    const downloads = () => screen(tr('DownloadManager'), 'download', newBlock('Downloads'));
    const all = type => newBlock('PosterGrid', { ItemTypes: [type], Limit: MOST_ITEMS });
    switch (template) {
        case 'Audiobooks':
            return { Color: '#aa5cc3', Symbol: 'headphones', Screens: [
                screen(tr('Home'), 'home', newBlock('NowPlaying', { Feed: 'Listening' }), newest(['AudioBook']), newBlock('Surprise', { ItemTypes: ['AudioBook'], Watched: 'Unplayed' }), newBlock('Progress', { ItemTypes: ['AudioBook'] })),
                screen(tr('Books'), 'book', newBlock('Continue', { Feed: 'Listening' }), all('AudioBook')),
                search(['AudioBook']), downloads()
            ] };
        case 'MoviesAndShows':
            return { Color: '#00a4dc', Symbol: 'movie', Screens: [
                screen(tr('Home'), 'home', newBlock('Featured', { ItemTypes: ['Movie', 'Series'], Sort: 'Random', Watched: 'Unplayed' }), newBlock('Continue'), newBlock('Continue', { Feed: 'NextUp' }), newest(['Movie', 'Series']), newBlock('Browse', { ItemTypes: ['Movie', 'Series'] }), newBlock('Surprise', { ItemTypes: ['Movie'], Watched: 'Unplayed' })),
                screen(tr('Movies'), 'movie', all('Movie')), screen(tr('Shows'), 'tv', newBlock('Upcoming'), all('Series')),
                search(['Movie', 'Series']), downloads()
            ] };
        case 'Music':
            return { Color: '#e0609e', Symbol: 'music', Screens: [
                screen(tr('Home'), 'home', newest(['MusicAlbum']), newBlock('PosterRow', { Title: tr('Songs'), ItemTypes: ['Audio'], Sort: 'PlayCount', Descending: true })),
                screen(tr('Albums'), 'music', all('MusicAlbum')), screen(tr('Playlists'), 'list', all('Playlist')),
                search(['MusicAlbum', 'Audio', 'Playlist']), downloads()
            ] };
        default:
            return { Color: '#00a4dc', Symbol: 'movie', Screens: [screen(tr('Home'), 'home')] };
    }
}

// newApp
// Starts an app from a template.
//
// Inputs
// name [string]: Its name.
// taken [Array<string>]: The addresses in use.
// template [string]: A key of TEMPLATES.
// tr [function]: Reads a string by its key.
//
// Output
// [object]: The app.
export function newApp(name, taken, template, tr) {
    return { Id: newId(), Slug: slugFrom(name, taken), Name: name, IconStyle: 'Jellyfin', Buttons: buttonsOf(), PlayerArt: 'Auto', OwnStyle: false, Style: styleOf(), Components: [], ...templateLook(template, tr) };
}

// ---- Sharing

// shareApp
// Writes an app as a file for another server. Who may open it stays here, and a library goes by its name, since its id means nothing elsewhere.
//
// Inputs
// app [object]: The app.
// libraries [Array<object>]: This server's libraries.
// icon [string]: The app's own image as a data address, or null when it has a symbol.
//
// Output
// [object]: What the file holds.
export function shareApp(app, libraries, icon) {
    const { Name, Color, Symbol, IconStyle, Buttons, PlayerArt, OwnStyle, Style } = app;
    const components = app.Components || [];
    const place = (all, id) => { const at = all.findIndex(entry => entry.Id === id); return at < 0 ? null : at; };
    // The items a block or a piece names are this server's own, so they stay here too.
    const shareBlock = ({ Id: _, LibraryId, ItemIds: __, ComponentId, ...block }) => ({ ...block, Library: libraries.find(l => l.ItemId === LibraryId)?.Name || null, ...ComponentId && { Component: place(components, ComponentId) } });
    const Screens = app.Screens.map(screen => ({ Title: screen.Title, Symbol: screen.Symbol, Blocks: screen.Blocks.map(shareBlock) }));
    const Components = components.map(({ Id: _, ItemId: __, Pieces, ...component }) => ({
        ...component, Pieces: Pieces.map(({ ItemId: ___, ScreenId, Block, ...piece }) => ({ ...piece, Screen: place(app.Screens, ScreenId), Block: Block && shareBlock(Block) }))
    }));
    return { format: FORMAT, version: VERSION, app: { Name, Color, Symbol, IconStyle, Buttons, PlayerArt, OwnStyle, Style, Screens, Components }, icon: icon || null };
}

// readShared
// Reads an app from a file, which anyone may have written, so only what an app can hold is taken from it.
//
// Inputs
// file [object]: What the file holds.
// libraries [Array<object>]: This server's libraries.
// taken [Array<string>]: The addresses in use.
//
// Output
// [object]: The new app, its icon, and the names of the libraries this server does not have. It is null when the file holds no app.
export function readShared(file, libraries, taken) {
    const from = file?.format === FORMAT && file.version === VERSION && file.app;
    const name = line(from?.Name);
    if (!name || !list(from.Screens).length) return null;
    const missing = new Set();
    const screenIds = list(from.Screens).slice(0, MOST_SCREENS).map(newId);
    const Components = list(from.Components).slice(0, MOST_COMPONENTS).map(component => readComponent(component, screenIds, libraries, missing));
    const Screens = list(from.Screens).slice(0, MOST_SCREENS).map((screen, at) => ({
        Id: screenIds[at], Title: line(screen?.Title) || name, Symbol: symbol(screen?.Symbol),
        Blocks: list(screen?.Blocks).filter(block => BLOCK_TYPES.some(kind => kind.type === block?.Type)).slice(0, MOST_BLOCKS).map(block => ({ ...readBlock(block, libraries, missing), ComponentId: Components[block.Component]?.Id ?? null }))
    }));
    const icon = typeof file.icon === 'string' && file.icon.length < LONGEST_ICON && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(file.icon) ? file.icon : null;
    const look = symbol(from.Symbol);
    return {
        app: {
            Id: newId(), Slug: slugFrom(name, taken), Name: name, Color: /^#[0-9a-f]{6}$/i.test(from.Color) ? from.Color.toLowerCase() : '#00a4dc',
            Symbol: look || (icon ? '' : 'movie'), IconStyle: from.IconStyle === 'Symbol' ? 'Symbol' : 'Jellyfin', Buttons: buttonsOf(from.Buttons), PlayerArt: one(SHAPES, from.PlayerArt, 'Auto'), OwnStyle: from.OwnStyle === true, Style: styleOf(from.Style), Screens, Components
        },
        icon: look ? null : icon,
        missing: [...missing]
    };
}

const list = value => (Array.isArray(value) ? value : []);
const words = value => list(value).filter(v => typeof v === 'string');
const line = value => (typeof value === 'string' ? value.trim().slice(0, 80) : '');
const symbol = value => (/^[a-z0-9_]{1,60}$/.test(value) ? value : '');
const one = (table, value, fallback) => (Object.hasOwn(table, value) ? value : fallback);
const number = (value, least, most) => (Number.isFinite(value) && value >= least && value <= most ? value : null);

// readComponent
// Reads a component from a shared file, with only what a component can hold.
function readComponent(from, screenIds, libraries, missing) {
    return {
        Id: newId(), Name: line(from?.Name) || 'Component', Layout: one(LAYOUTS, from?.Layout, 'Stack'), Align: one(ALIGNS, from?.Align, 'Left'), Background: one(GROUNDS, from?.Background, 'None'), ItemId: null,
        Pieces: list(from?.Pieces).filter(piece => Object.hasOwn(PIECES, piece?.Kind)).slice(0, MOST_PIECES).map(piece => newPiece(piece.Kind, {
            Text: typeof piece.Text === 'string' ? piece.Text.slice(0, 4000) : '', Size: one(PIECE_SIZES, piece.Size, 'Medium'), Symbol: symbol(piece.Symbol), Shape: one(SHAPES, piece.Shape, 'Auto'),
            Target: one(TARGETS, piece.Target, 'Screen'), ScreenId: screenIds[piece.Screen] ?? null, Url: /^https?:\/\//i.test(piece.Url) ? piece.Url : '', Style: one(STYLES, piece.Style, 'Primary'),
            Block: piece.Kind === 'Count' ? readBlock({ ...piece.Block, Type: 'Progress' }, libraries, missing) : piece.Kind !== 'Items' ? null : Object.hasOwn(PIECE_BLOCKS, piece.Block?.Type) ? readBlock(piece.Block, libraries, missing) : newBlock('PosterRow')
        }))
    };
}

// readBlock
// Reads a block from a shared file, with only what a block can hold.
function readBlock(from, libraries, missing) {
    const wanted = line(from.Library);
    const library = wanted && libraries.find(l => l.Name.toLowerCase() === wanted.toLowerCase());
    if (wanted && !library) missing.add(wanted);
    return newBlock(from.Type, {
        Title: line(from.Title), Text: typeof from.Text === 'string' ? from.Text.slice(0, 4000) : '', ItemTypes: words(from.ItemTypes).filter(type => Object.hasOwn(ITEM_TYPES, type)),
        LibraryId: library ? library.ItemId : null, Genres: words(from.Genres), Tags: words(from.Tags),
        YearFrom: number(from.YearFrom, 1800, 2200), YearTo: number(from.YearTo, 1800, 2200), MinRating: number(from.MinRating, 0, 10),
        Watched: one(WATCHED, from.Watched, 'All'), FavoritesOnly: from.FavoritesOnly === true, Sort: one(SORTS, from.Sort, 'SortName'), Descending: from.Descending === true,
        Limit: number(from.Limit, 1, MOST_ITEMS) || 12, Shape: one(SHAPES, from.Shape, 'Auto'), ShowTitles: from.ShowTitles !== false, Feed: one(FEEDS, from.Feed, 'Resume'),
        Links: list(from.Links).filter(link => line(link?.Title) && /^https?:\/\//i.test(link.Url)).map(link => ({ Title: line(link.Title), Url: link.Url })),
        Rotate: from.Rotate !== false, BrowseBy: one(BROWSE, from.BrowseBy, 'Genres'), Requests: one(REQUESTS, from.Requests, 'Both')
    });
}
