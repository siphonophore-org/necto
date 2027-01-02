// necto_apps.js
// The Apps tool: picks an app, edits its name, icon, screens, and blocks, and shows it in a phone sized preview as it changes.

import {
    confirmDialog,
    createCheckboxField,
    createChipSelect,
    createColorPicker,
    createImagePicker,
    createInputField,
    createNectoPage,
    createOverflowMenu,
    createQrCode,
    createRepeater,
    createSaveBar,
    createSelectField,
    createSortableCardList,
    createTextareaField,
    downloadJson,
    errorText,
    pickJsonFile,
    promptSidecar,
    validateAll
} from './configurationpage?name=necto_shared.js';
import {
    ALIGNS, BLOCK_TYPES, BROWSE, BUTTONS, FEEDS, GROUNDS, ITEM_TYPES, LAYOUTS, LOOKS, MOST_BLOCKS, MOST_COMPONENTS, MOST_ITEMS, MOST_PIECES, MOST_SCREENS, PIECES, PIECE_BLOCKS, PIECE_SIZES, REQUESTS, SHAPES, SLUG, SORTS, STYLES,
    TARGETS, TEMPLATES, WATCHED, aboutComponent, buttonsOf, copyApp, copyComponent, headingOf, newApp, newBlock, newComponent, newId, newPiece, openersOf, opensNothing, readServiceFile, readShared, shareApp
} from './configurationpage?name=necto_apps_model.js';
import { createLiveEditors } from './configurationpage?name=necto_apps_live.js';
import { ADMIN_TYPES, LIVE_TYPES, MOST_SERVICES, SESSIONS, callsOf, newCall, newPlayer, newService, startList } from './configurationpage?name=necto_apps_services.js';
import { createAppPreview, createStyleFields } from './configurationpage?name=necto_apps_style.js';
import { presetOf, styleOf } from './configurationpage?name=necto_app_style.js';
import { SYMBOLS, addSymbols, findSymbols, hasSymbol, symbolOn, symbolPath } from './configurationpage?name=necto_app_icons.js';
import { connect } from './configurationpage?name=necto_app_server.js';

// The strings, set before the page is bound.
let t = null;

const ICON_SIZE = 512;
// Jellyfin's own icon, from its logo of 72 by 72, and the two colors it fades between.
const LOGO = [
    'M24.212 49.158C22.66 46.042 32.838 27.588 36 27.588c3.167.002 13.323 18.488 11.788 21.57-1.534 3.082-22.025 3.116-23.576 0',
    'M.482 64.995C-4.195 55.605 26.477 0 36 0c9.533 0 40.153 55.713 35.527 64.995s-66.368 9.39-71.045 0m12.254-8.148c3.064 6.152 43.518 6.084 46.548 0 3.03-6.086-17.032-42.586-23.275-42.586S9.671 50.694 12.736 56.847'
];
const LOGO_COLORS = ['#aa5cc3', '#00a4dc'];
const LOGO_GROUND = '#101010';
// How round a plain icon is, as on the opening screen of an app.
const ICON_CORNER = 117;
// How much of the square the Jellyfin icon takes: all of it, what an iPhone's rounded corners leave, and what Android never cuts.
const LOGO_SIZES = { Icon: 1, AppleIcon: 0.8, MaskableIcon: 0.66 };
const MOST_FOUND = 48;
// What can be picked by hand for a banner, a picture, or a button.
const PICKED_TYPES = ['Movie', 'Series', 'BoxSet', 'Playlist', 'MusicAlbum', 'AudioBook', 'Book', 'MusicVideo', 'Video'];
// How the key of each usual symbol's name starts.
const SYMBOL_KEY = 'AppsSymbol';
const ICON_STYLES = { Jellyfin: 'LabelJellyfin', Symbol: 'AppsLabelSymbol' };

// createAppSaveBar
// Draws Stolon's Save Bar, which checks the form first and follows a change tracker.
//
// Inputs
// form [HTMLFormElement]: The form whose fields are checked before a save. Enter in a field saves too.
// host [HTMLElement]: Where the bar goes.
// tracker [object]: The page's change tracker.
// save [function]: Saves, and returns a promise that rejects with an Error or a failed request.
//
// Output
// [object]: The Save Bar handle, with check, which shows Unsaved changes while the tracker is dirty, and markClean.
function createAppSaveBar(form, host, tracker, save) {
    const bar = createSaveBar({
        fill: true,
        onSave: async () => {
            if (!validateAll(form)) {
                form.querySelector('[aria-invalid="true"]')?.focus();
                throw new Error(t.tr('AppsErrorFields'));
            }
            try {
                await save();
            } catch (reason) {
                throw reason instanceof Error ? reason : new Error(await errorText(reason, t.tr('AppsErrorSave')));
            }
            tracker.markClean();
        }
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        bar.save();
    });
    host.append(bar.element);
    bar.check = () => bar.setDirty(tracker.check());
    bar.markClean = () => {
        tracker.markClean();
        bar.setDirty(false);
    };
    return bar;
}

// The open app's components, which the cards of its blocks are named after.
let components = [];
// The open app's services, whose calls the cards name.
let services = [];

// describeBlock
// Writes the card a block has in the list: its heading or its kind, and what it shows.
//
// Inputs
// block [object]: The block.
//
// Output
// [object]: The card's icon, title, and subtitle.
export function describeBlock(block) {
    const card = cardOf(block);
    // A heading that is the block's own name is not said twice.
    return { ...card, subtitle: card.subtitle.split(' · ').filter(part => part !== card.title).join(' · ') };
}

function cardOf(block) {
    const kind = BLOCK_TYPES.find(entry => entry.type === block.Type);
    if (['Continue', 'NowPlaying'].includes(block.Type)) return { icon: kind.icon, title: block.Title || t.tr(block.Type === 'Continue' ? FEEDS[block.Feed] : kind.name), subtitle: block.Title || block.Type !== 'Continue' ? t.tr(FEEDS[block.Feed]) : '' };
    if (block.Type === 'Component') return { icon: kind.icon, title: components.find(entry => entry.Id === block.ComponentId)?.Name || t.tr(kind.name), subtitle: t.tr(kind.name) };
    if (block.Type === 'Browse') return { icon: kind.icon, title: block.Title || t.tr(BROWSE[block.BrowseBy]), subtitle: t.tr(kind.name) };
    if (block.Type === 'Requests') return { icon: kind.icon, title: block.Title || t.tr(kind.name), subtitle: t.tr(REQUESTS[block.Requests]) };
    if (['Downloads', 'Upcoming'].includes(block.Type)) return { icon: kind.icon, title: block.Title || t.tr(kind.name), subtitle: block.Title ? t.tr(kind.name) : '' };
    if (Object.hasOwn(LIVE_TYPES, block.Type)) {
        const reads = callsOf(services).find(({ call }) => call.Id === (block.CallId || block.Tiles[0]?.CallId || block.Actions[0]?.CallId));
        return { icon: kind.icon, title: block.Title || t.tr(kind.name), subtitle: [block.Title && t.tr(kind.name), block.Type === 'Sessions' ? t.tr(SESSIONS[block.Show]) : reads && t.format('RequestsTagValue', reads.service.Name, reads.call.Name)].filter(Boolean).join(' · ') };
    }
    const parts = [block.Title && t.tr(kind.name)];
    if (block.Type === 'Links') parts.push(...block.Links.map(link => link.Title));
    if (block.Type === 'Text') parts.push(block.Text.slice(0, 80));
    if (block.ItemTypes.length) parts.push(...block.ItemTypes.map(type => t.tr(ITEM_TYPES[type])), ...block.Genres, ...block.Tags);
    if ((block.Type.startsWith('Poster') || ['List', 'Surprise'].includes(block.Type)) && block.Watched !== 'All') parts.push(t.tr(WATCHED[block.Watched]));
    return { icon: kind.icon, title: block.Title || t.tr(kind.name), subtitle: parts.filter(Boolean).join(' · ') || t.tr('AppsHelpBlockEmpty') };
}

// How the sentences about a component are written.
const SENTENCES = {
    format: (key, ...values) => t.format(key, ...values),
    join: parts => new Intl.ListFormat(document.documentElement.lang || undefined).format(parts)
};

// describePiece
// Writes the card a piece of a component has: its words or its kind.
export function describePiece(piece, screens) {
    const [name, icon] = PIECES[piece.Kind];
    const words = piece.Kind === 'Items' ? describeBlock(piece.Block).title : piece.Text.slice(0, 80);
    const lost = piece.Kind === 'Button' && opensNothing(piece, screens);
    return { icon, title: words || t.tr(name), subtitle: [words && t.tr(name), lost && t.tr('AppsTagOpensNothing')].filter(Boolean).join(' · ') };
}

// element
// Builds an element with a class and children.
function element(tag, className, ...children) {
    const made = document.createElement(tag);
    if (className) made.className = className;
    made.append(...children);
    return made;
}

// labeled
// Puts a label over a control, and help under it.
function labeled(label, control, help) {
    return element('div', 'necto-apps-field', element('div', 'necto-apps-label', label), control, ...(help ? [element('div', 'fieldDescription', help)] : []));
}

// button
// A Stolon button with an icon.
function button(icon, text, kind, onClick) {
    const symbol = element('span', 'material-icons', icon);
    symbol.setAttribute('aria-hidden', 'true');
    const holder = element('div');
    // The web client's own createElement refuses the is option, so its button is made from markup.
    holder.innerHTML = '<button is="emby-button" type="button"></button>';
    const made = holder.firstElementChild;
    made.className = 'raised stolon-button ' + kind;
    made.append(symbol, element('span', '', text));
    made.addEventListener('click', onClick);
    return made;
}

// choices
// Turns a table of values and string keys into a select's options.
function choices(table) {
    return Object.entries(table).map(([value, key]) => ({ value, text: t.tr(key) }));
}

// symbolPicker
// A search over tiles to select a symbol from. Without a search it offers the usual ones and the one in use.
//
// Inputs
// value [string]: The symbol selected at first, or none.
// onChange [function]: Called with the symbol selected.
//
// Output
// [object]: The element, and setValue.
function symbolPicker(value, onChange) {
    const name = 'symbol' + newId();
    const group = element('div', 'necto-apps-symbols');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', t.tr('AppsLabelSymbol'));
    const search = createInputField({ label: t.tr('AppsLabelFindSymbol'), placeholder: 'rocket_launch', help: t.tr('AppsHelpSymbol') });
    const none = element('div', 'fieldDescription');
    none.setAttribute('role', 'status');

    function tile(symbol) {
        const input = element('input');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        path.setAttribute('d', symbolPath(symbol));
        svg.append(path);
        Object.assign(input, { type: 'radio', name, value: symbol, checked: symbol === value });
        const label = Object.hasOwn(SYMBOLS, symbol) ? t.tr(SYMBOL_KEY + symbol[0].toUpperCase() + symbol.slice(1)) : symbol;
        input.setAttribute('aria-label', label);
        input.addEventListener('change', () => {
            value = symbol;
            onChange(symbol);
        });
        const made = element('label', '', input, svg);
        made.title = label;
        return made;
    }

    function draw() {
        const text = search.input.value.trim();
        const usual = Object.keys(SYMBOLS);
        const found = text ? findSymbols(text, MOST_FOUND) : value && hasSymbol(value) && !usual.includes(value) ? [value, ...usual] : usual;
        group.replaceChildren(...found.map(tile));
        none.textContent = found.length ? '' : t.format('AppsErrorNoSymbol', text);
    }

    search.input.addEventListener('input', draw);
    search.input.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        // Enter takes the first one found, which is the one with exactly that name, and never saves the page.
        event.preventDefault();
        const first = search.input.value.trim() && group.querySelector('input');
        if (first && !first.checked) first.click();
    });
    draw();
    return {
        element: element('div', '', search.element, group, none),
        setValue: next => {
            value = next;
            draw();
        }
    };
}

// drawSymbol
// Draws an app's symbol in white, or in black on a color too light for white.
function drawSymbol(draw, app, center, size) {
    draw.save();
    draw.translate(center - size / 2, center - size / 2);
    draw.scale(size / 24, size / 24);
    draw.fillStyle = symbolOn(app.Color);
    draw.fill(new Path2D(symbolPath(app.Symbol)));
    draw.restore();
}

// drawJellyfin
// Draws Jellyfin's icon with the symbol in a circle at its corner, in the same place as on Necto's apps.
//
// Inputs
// draw [CanvasRenderingContext2D]: The square to draw on, still clear.
// app [object]: The app, for its color and symbol.
// size [number]: How much of the square it takes. Less than all of it gets a dark ground.
function drawJellyfin(draw, app, size) {
    const circle = (radius, color) => {
        draw.beginPath();
        draw.arc(396, 396, radius, 0, Math.PI * 2);
        draw.fillStyle = color;
        draw.fill();
    };
    draw.save();
    draw.translate(ICON_SIZE / 2, ICON_SIZE / 2);
    draw.scale(size, size);
    draw.translate(-ICON_SIZE / 2, -ICON_SIZE / 2);

    draw.save();
    draw.translate(23.5, 23.5);
    draw.scale(465 / 72, 465 / 72);
    const fade = draw.createLinearGradient(12, 30, 72, 63);
    LOGO_COLORS.forEach((color, i) => fade.addColorStop(i, color));
    draw.fillStyle = fade;
    LOGO.forEach(path => draw.fill(new Path2D(path), 'evenodd'));
    draw.restore();

    draw.globalCompositeOperation = 'destination-out';
    circle(122, '#000000');
    draw.globalCompositeOperation = 'source-over';
    circle(108, app.Color);
    drawSymbol(draw, app, 396, 152);
    draw.restore();

    if (size === 1) return;
    draw.globalCompositeOperation = 'destination-over';
    draw.fillStyle = LOGO_GROUND;
    draw.fillRect(0, 0, ICON_SIZE, ICON_SIZE);
}

// drawIcon
// Draws an app's icon in its style, or an image that fills the square. A phone rounds the corners itself, and a browser's tab does not.
//
// Inputs
// app [object]: The app, for its color, symbol, and icon style.
// image [string]: The data URL of an image to use instead, or null.
// kind [string]: Which drawing of it, a key of LOGO_SIZES.
//
// Output
// [Promise<string>]: The icon as a PNG data URL.
export async function drawIcon(app, image, kind = 'Icon') {
    const canvas = element('canvas');
    canvas.width = canvas.height = ICON_SIZE;
    const draw = canvas.getContext('2d');
    if (!image && app.IconStyle === 'Jellyfin') {
        drawJellyfin(draw, app, LOGO_SIZES[kind]);
        return canvas.toDataURL('image/png');
    }
    draw.fillStyle = app.Color;
    draw.beginPath();
    draw.roundRect(0, 0, ICON_SIZE, ICON_SIZE, !image && kind === 'Icon' ? ICON_CORNER : 0);
    draw.fill();
    if (image) {
        const picture = new Image();
        picture.src = image;
        await picture.decode();
        const scale = Math.max(ICON_SIZE / picture.naturalWidth, ICON_SIZE / picture.naturalHeight);
        const [width, height] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
        draw.drawImage(picture, (ICON_SIZE - width) / 2, (ICON_SIZE - height) / 2, width, height);
    } else {
        // Half the square, so the symbol stays inside the circle Android may cut.
        drawSymbol(draw, app, ICON_SIZE / 2, ICON_SIZE / 2);
    }
    return canvas.toDataURL('image/png');
}

export default function (view) {
    const find = id => view.querySelector('#' + id);

    // The calls to the server as the administrator who is signed in to the web client.
    const server = connect({ root: ApiClient.serverAddress(), token: ApiClient.accessToken(), userId: ApiClient.getCurrentUserId() });
    let shared = null;
    let tracker = null;
    let bar = null;
    let apps = [];
    let libraries = [];
    let app = null;
    let screen = null;
    // An image picked for the icon and not saved yet.
    let picked = null;
    let screens = null;
    let blocks = null;
    let screenButton = null;
    let preview = null;
    // How an app looks without a style of its own.
    let sharedStyle = styleOf();
    // The handles of the fields drawn for the app, its style, and the open block, which are taken down before the next are drawn.
    let appHandles = [];
    let styleHandles = [];
    let blockHandles = [];
    let pieceHandles = [];
    const screenEditor = element('div');
    const blockEditor = element('div');
    const pieceEditor = element('div');
    const serviceEditor = element('div', 'stolon-stack');
    let serviceHandles = [];
    let serviceCards = null;
    let serviceMenu = null;
    let blockButton = null;
    let live = null;

    // ---- Preview

    // readPreview
    // Reads the app for the preview, with the screen being edited.
    function readPreview() {
        if (!app) return null;
        const shownBlocks = app.Screens.flatMap(item => item.Blocks);
        const named = [...app.Screens, ...app.Components.flatMap(component => component.Pieces), ...shownBlocks.flatMap(block => [block.Row, ...block.Tiles, ...block.Actions])];
        const Symbols = Object.fromEntries(named.filter(item => item.Symbol && hasSymbol(item.Symbol)).map(item => [item.Symbol, symbolPath(item.Symbol)]));
        const Style = app.OwnStyle ? app.Style : sharedStyle;
        return { app: { Name: app.Name, Color: app.Color, Screens: app.Screens, Components: app.Components, Buttons: app.Buttons, PlayerArt: app.PlayerArt, Player: app.Player, Style, Symbols, Whole: sentApp() }, screenId: screen?.Id, blockId: screen?.Blocks[blocks.getSelected()]?.Id };
    }
    const previewSoon = () => preview.update();

    // changed
    // Follows any edit: the save bar and the preview.
    function changed() {
        bar.check();
        previewSoon();
    }

    // sentApp
    // The app as the server takes it, without when it was saved.
    function sentApp() {
        const { Updated: _, ...sent } = app;
        return sent;
    }

    // tryCall
    // Runs a call as the app is now, saved or not, and always answers with what came of it.
    async function tryCall(CallId) {
        try {
            return await server.own('Necto/Apps/Try', { method: 'POST', data: { App: sentApp(), CallId }, timeout: 45000 });
        } catch (error) {
            return { Ok: false, Error: await errorText(error, t.tr('AppsErrorServiceUnreachable')) };
        }
    }

    // ---- App

    // keep
    // Remembers a component so it can be taken down.
    function keep(handles, handle) {
        handles.push(handle);
        return handle.element;
    }

    function clear(handles, host) {
        handles.splice(0).forEach(handle => handle.destroy?.());
        host.replaceChildren();
    }

    // text
    // A text field bound to one of a record's settings.
    function text(handles, record, key, options, after) {
        const field = createInputField({ ...options, value: record[key] ?? '' });
        field.input.addEventListener('input', () => {
            record[key] = options.type === 'number' ? (field.input.value === '' ? options.empty ?? null : Number(field.input.value)) : field.input.value.trim();
            after?.();
            changed();
        });
        return keep(handles, field);
    }

    function select(handles, record, key, label, options, after) {
        const field = createSelectField({ label, options, value: record[key] ?? '' });
        field.input.addEventListener('change', () => {
            record[key] = field.input.value || null;
            after?.();
            changed();
        });
        return keep(handles, field);
    }

    function check(handles, record, key, label, after, help) {
        const field = createCheckboxField({ label, help, checked: record[key] });
        field.input.addEventListener('change', () => {
            record[key] = field.input.checked;
            after?.();
            changed();
        });
        return keep(handles, field);
    }

    function dateField(handles, record, key, label, help) {
        const field = createInputField({ label, help, value: record[key] || '' });
        field.input.type = 'date';
        field.input.addEventListener('input', () => {
            record[key] = field.input.value || null;
            changed();
        });
        return keep(handles, field);
    }

    function drawApp() {
        const host = find('appFields');
        clear(appHandles, host);
        const saved = apps.find(other => other.Id === app.Id);

        const drawFallback = async () => icon.setFallback(await drawIcon({ ...app, Symbol: app.Symbol || 'movie' }, null));
        // Both the symbol and the style say how the icon is drawn, so either takes the place of an image.
        const useSymbol = symbol => {
            app.Symbol = symbol;
            symbols.setValue(symbol);
            picked = null;
            icon.setValue(null);
            drawFallback();
        };
        const symbols = symbolPicker(app.Symbol, symbol => {
            useSymbol(symbol);
            changed();
        });
        const color = createColorPicker({
            value: app.Color,
            label: t.tr('AppsLabelColor'),
            onChange: value => {
                if (!/^#[0-9a-f]{6}$/i.test(value)) return;
                app.Color = value.toLowerCase();
                drawFallback();
                changed();
            }
        });
        const icon = createImagePicker({
            value: app.Symbol ? null : picked || server.address('app/' + (saved || app).Slug + '/icon.png') + '?v=' + Date.parse(app.Updated),
            accept: 'image/*',
            crop: true,
            maxSize: ICON_SIZE,
            description: t.tr('AppsHelpIcon'),
            onChange: value => {
                picked = value ? value.dataUrl : null;
                app.Symbol = value ? '' : 'movie';
                symbols.setValue(app.Symbol);
                changed();
            }
        });
        appHandles.push(color, icon);
        drawFallback();

        host.append(
            text(appHandles, app, 'Name', { label: t.tr('Name'), required: true, maxLength: 80, placeholder: t.tr('AppsPlaceholderName'), help: t.tr('AppsHelpName') }),
            text(appHandles, app, 'Slug', {
                label: t.tr('LabelAddress'), required: true, maxLength: 40, prefix: '/app/', suffix: '/', help: t.tr('AppsHelpAddress'),
                validate: value => !SLUG.test(value) || value === 'preview' ? t.tr('AppsErrorAddress') : apps.some(other => other.Id !== app.Id && other.Slug === value) ? t.tr('AppsErrorAddressTaken') : null
            }),
            labeled(t.tr('AppsLabelColor'), color.element),
            labeled(t.tr('AppsLabelSymbol'), symbols.element),
            select(appHandles, app, 'IconStyle', t.tr('AppsLabelIconStyle'), choices(ICON_STYLES), () => useSymbol(app.Symbol || 'movie')),
            labeled(t.tr('MenuLinksLabelIcon'), icon.element)
        );
        if (saved) {
            const address = new URL(server.address('app/' + saved.Slug + '/'), location.href).href;
            host.append(labeled(t.tr('AppsLabelInstallAddress'), keep(appHandles, createQrCode({ value: address, layout: 'inline', fileName: saved.Slug + '.png' })), t.tr('AppsHelpInstallAddress')));
        }

        const buttons = find('buttonFields');
        buttons.replaceChildren(...app.Buttons.map(entry => {
            const name = t.tr(BUTTONS[entry.Button]);
            const fields = element('div', 'necto-apps-trio',
                select(appHandles, entry, 'Narrow', t.tr('AppsLabelNarrow'), choices(LOOKS)), select(appHandles, entry, 'Wide', t.tr('AppsShapeWide'), choices(LOOKS)),
                select(appHandles, entry, 'Style', t.tr('AppsHeaderStyle'), choices(STYLES)));
            const group = labeled(name, fields);
            // The three selects are named alike under every button, so the group says which button they are for.
            group.setAttribute('role', 'group');
            group.setAttribute('aria-label', name);
            return group;
        }));

        find('playerFields').replaceChildren(select(appHandles, app, 'PlayerArt', t.tr('AppsLabelArtwork'), choices(SHAPES)), ...live.playerFields(app, appHandles));
    }

    // drawStyle
    // Draws the switch between the style every app shares and one of its own, whose settings show while it is on.
    function drawStyle() {
        const host = find('styleFields');
        clear(styleHandles, host);
        const fields = createStyleFields({ t, value: app.Style, color: () => app.Color, onChange: style => {
            app.Style = style;
            changed();
        } });
        const follow = () => fields.element.classList.toggle('stolon-hidden', !app.OwnStyle);
        const own = check(styleHandles, app, 'OwnStyle', t.tr('AppsLabelOwnStyle'), () => {
            // An app's first own style starts as what it already looks like.
            if (app.OwnStyle && presetOf(app.Style) === 'Jellyfin') {
                app.Style = styleOf(sharedStyle);
                fields.setValue(app.Style);
            }
            follow();
        }, t.tr('AppsHelpOwnStyle'));
        styleHandles.push(fields);
        host.append(own, fields.element);
        follow();
    }

    // ---- Lists

    // patchCard
    // Rewrites the open card's text in place. Drawing the list again would move the field being typed in and drop its focus.
    function patchCard(list, card) {
        const open = list.querySelector('.stolon-card-item.stolon-selected');
        const title = open?.querySelector('.stolon-card-item-title > span');
        const subtitle = open?.querySelector('.stolon-card-item-sub');
        if (title) title.textContent = card.title;
        if (subtitle) subtitle.textContent = card.subtitle || '';
    }

    // ---- Screens

    function describeScreen(item) {
        return { title: item.Title || t.tr('AppsLabelScreen'), subtitle: item.Blocks.map(block => describeBlock(block).title).join(' · ') || t.tr('AppsHelpNoBlocks') };
    }

    function openScreen(index) {
        const next = app.Screens[index];
        const other = next !== screen;
        screen = next;
        drawScreen();
        if (!other) return;
        drawBlocks(-1);
        previewSoon();
    }

    function drawScreen() {
        const name = createInputField({ label: t.tr('Name'), required: true, maxLength: 80, value: screen.Title });
        const current = screen;
        name.input.addEventListener('input', () => {
            current.Title = name.input.value.trim();
            patchCard(find('screenList'), describeScreen(current));
            drawBlockTitle();
            changed();
        });
        const symbols = symbolPicker(screen.Symbol, symbol => {
            current.Symbol = symbol;
            changed();
        });
        const remove = button('close', t.tr('AppsButtonRemoveScreen'), 'stolon-destructive', async () => {
            const openers = openersOf(app, current);
            const words = [current.Blocks.length && t.tr('AppsConfirmRemoveScreen'), openers.length && t.tr('AppsConfirmRemoveScreenButtons')].filter(Boolean).join(' ');
            if (words && !await confirmDialog(words, { title: t.format('TitleRemoveName', describeScreen(current).title), confirmText: t.tr('ButtonRemove'), destructive: true })) return;
            openers.forEach(part => { part.ScreenId = null; });
            app.Screens.splice(app.Screens.indexOf(current), 1);
            showScreens(0);
            changed();
        });
        remove.disabled = app.Screens.length < 2;
        screenEditor.replaceChildren(name.element, labeled(t.tr('AppsLabelSymbol'), symbols.element), remove);
    }

    // showScreens
    // Draws the list of screens with one open, and its blocks.
    function showScreens(index) {
        screen = null;
        screens.setSelected(null);
        screens.setItems(app.Screens);
        screens.setSelected(index, { collapsed: true });
        screenButton.disabled = app.Screens.length >= MOST_SCREENS;
    }

    function addScreen() {
        app.Screens.push({ Id: newId(), Title: t.format('AppsNewScreenName', app.Screens.length + 1), Symbol: 'grid', Blocks: [] });
        showScreens(app.Screens.length - 1);
        screens.setSelected(app.Screens.length - 1);
        changed();
    }

    // ---- Blocks

    function drawBlockTitle() {
        find('blockTitle').textContent = t.format('AppsHeaderBlocksOn', describeScreen(screen).title);
    }

    function drawBlocks(open) {
        drawBlockTitle();
        blocks.setSelected(null);
        blocks.setItems(screen.Blocks);
        blocks.setSelected(open);
        find('blockEmpty').classList.toggle('stolon-hidden', screen.Blocks.length > 0);
        blockButton.disabled = screen.Blocks.length >= MOST_BLOCKS;
    }

    // chooseBlock
    // Offers every block, and the components of this app and of the others.
    async function chooseBlock() {
        const many = app.Components.length >= MOST_COMPONENTS;
        const made = BLOCK_TYPES.find(kind => kind.type === 'Component').icon;
        const about = (component, from) => aboutComponent(component, from.Screens, SENTENCES);
        const used = new Set(app.Screens.flatMap(item => item.Blocks.map(block => block.ComponentId)));
        const type = await live.pickBlock([
            [t.tr('AppsGroupComponents'), [
                ...app.Components.map(component => ({
                    value: 'own:' + component.Id, label: component.Name, icon: made, about: about(component, app),
                    remove: !used.has(component.Id) && { value: 'drop:' + component.Id, label: t.format('DeleteName', component.Name) }
                })),
                { value: 'new:', label: t.tr('AppsButtonNewComponent'), icon: 'add', about: t.tr('AppsAboutComponent'), disabled: many }
            ]],
            // A component of another app is copied, so an edit here never changes that app.
            ...apps.filter(other => other.Id !== app.Id && other.Components?.length).map(other => [t.format('AppsGroupComponentsFrom', other.Name), other.Components.map(component => ({ value: 'copy:' + component.Id, label: component.Name, icon: 'content_copy', about: about(component, other), disabled: many }))])
        ]);
        if (type?.startsWith('drop:')) {
            const component = app.Components.find(entry => entry.Id === type.slice(5));
            await deleteComponent(component, t.tr('AppsConfirmDeleteUnused'));
            chooseBlock();
        } else if (type) addBlock(type);
    }

    // otherScreen
    // The first screen a button on the open one can lead to.
    const otherScreen = () => app.Screens.find(item => item !== screen);

    // deleteComponent
    // Asks, then deletes a component and every block that shows it.
    async function deleteComponent(component, words) {
        if (!await confirmDialog(words, { title: t.format('DeleteName', component.Name), confirmText: t.tr('Delete'), destructive: true })) return;
        app.Components.splice(app.Components.indexOf(component), 1);
        for (const item of app.Screens) item.Blocks = item.Blocks.filter(block => block.ComponentId !== component.Id);
        drawBlocks(-1);
        screens.render();
        changed();
    }

    // ---- Services

    function drawServices(open) {
        clear(serviceHandles, serviceEditor);
        serviceCards.setSelected(null);
        serviceCards.setItems(app.Services);
        serviceCards.setSelected(open);
        find('serviceEmpty').classList.toggle('stolon-hidden', app.Services.length > 0);
        serviceMenu.element.classList.toggle('stolon-hidden', app.Services.length >= MOST_SERVICES);
    }

    function openService(index) {
        const service = app.Services[index];
        clear(serviceHandles, serviceEditor);
        serviceEditor.append(...live.serviceFields(service, serviceHandles, () => patchCard(find('serviceList'), live.describeService(service)), () => drawServices(app.Services.indexOf(service))), button('close', t.tr('AppsButtonRemoveService'), 'stolon-destructive', async () => {
            const ids = service.Calls.map(call => call.Id);
            const used = app.Screens.some(item => item.Blocks.some(block => [block, ...block.Tiles, ...block.Actions].some(part => ids.includes(part.CallId))));
            if (used && !await confirmDialog(t.tr('AppsConfirmRemoveService'), { title: t.format('TitleRemoveName', service.Name), confirmText: t.tr('ButtonRemove'), destructive: true })) return;
            app.Services.splice(app.Services.indexOf(service), 1);
            drawServices(-1);
            drawBlocks(-1);
            changed();
        }));
    }

    // addService
    // Adds an empty service, a shared list, or the services in a file, whose blocks go on the open screen.
    async function addService(from) {
        let made = { services: [newService(t.tr('AppsLabelService'), { Calls: [newCall(t.tr('AppsCallList'))] })], blocks: [] };
        if (from === 'List') {
            const { service, blocks } = startList(key => t.tr(key));
            made = { services: [service], blocks: blocks.map(({ Type, ...settings }) => newBlock(Type, settings)) };
        }
        if (from === 'File') {
            try {
                const file = await pickJsonFile();
                if (!file) return;
                made = readServiceFile(file);
            } catch (error) {
                shared.setStatus('appStatus', error.message, true);
                return;
            }
            if (!made) {
                shared.setStatus('appStatus', t.tr('AppsErrorFileNoService'), true);
                return;
            }
        }
        const first = app.Services.length;
        app.Services.push(...made.services.slice(0, MOST_SERVICES - first));
        screen.Blocks.push(...made.blocks.slice(0, MOST_BLOCKS - screen.Blocks.length));
        drawServices(first);
        if (made.blocks.length) showScreens(app.Screens.indexOf(screen));
        changed();
    }

    async function addBlock(type) {
        const [from, id] = type.split(':');
        let component = null;
        if (from === 'own') component = app.Components.find(entry => entry.Id === id);
        if (from === 'copy') component = copyComponent(apps.flatMap(other => other.Components || []).find(entry => entry.Id === id), app.Screens);
        if (from === 'new') {
            const values = await promptSidecar([{ name: 'name', label: t.tr('Name'), required: true }], { title: t.tr('AppsButtonNewComponent'), submitText: t.tr('New') });
            const name = values?.name?.trim().slice(0, 80);
            if (!name) return;
            component = newComponent(name, key => t.tr(key), otherScreen());
        }
        if (component && from !== 'own') app.Components.push(component);
        const block = component ? newBlock('Component', { ComponentId: component.Id }) : newBlock(type);
        // Downloads or tiles alone on a screen have its title over them.
        if (screen.Blocks.length || !['Downloads', 'Browse'].includes(type)) block.Title = headingOf(block, key => t.tr(key));
        screen.Blocks.push(block);
        drawBlocks(screen.Blocks.length - 1);
        screens.render();
        changed();
    }

    function chips(handles, block, key, label, options, after, help) {
        const field = createChipSelect({
            value: options.length && options[0].value ? options.filter(option => block[key].includes(option.value)) : block[key],
            options,
            placeholder: label,
            onChange: values => {
                block[key] = values.map(String);
                after?.();
                changed();
            }
        });
        handles.push(field);
        return { handle: field, element: labeled(label, field.element, help) };
    }

    // itemPicker
    // A search over the server's items that keeps the ids of the ones picked, in their order.
    //
    // Inputs
    // handles [Array<object>]: Where its handle is kept.
    // label [string]: Its label.
    // ids [Array<string>]: The items picked at first.
    // o [object]: types, the kinds it finds, single, whether it holds one, help, and change, called with the ids.
    //
    // Output
    // [HTMLElement]: The field.
    function itemPicker(handles, label, ids, o) {
        const named = item => ({ value: item.Id, label: item.ProductionYear ? item.Name + ' (' + item.ProductionYear + ')' : item.Name });
        const field = createChipSelect({
            placeholder: t.tr('Search'), single: !!o.single, removeText: t.tr('ButtonRemove'),
            searchFn: (query, answer) => {
                server.items({ recursive: true, searchTerm: query || undefined, includeItemTypes: o.types, limit: 20, sortBy: query ? undefined : ['SortName'], enableImages: false, enableTotalRecordCount: false })
                    .then(found => answer(found.Items.map(named))).catch(() => answer([]));
            },
            onChange: values => {
                o.change(values.map(String));
                changed();
            }
        });
        // Only the ids are kept, so the names are read when the field opens.
        if (ids.length) {
            server.items({ ids, enableImages: false }).then(found => {
                if (handles.includes(field)) field.setValue(ids.map(id => found.Items.find(item => item.Id.replaceAll('-', '') === id.replaceAll('-', ''))).filter(Boolean).map(named));
            }).catch(() => undefined);
        }
        return labeled(label, keep(handles, field), o.help);
    }

    // openBlock
    // Draws the settings the open block's kind uses.
    function openBlock(index) {
        const block = screen.Blocks[index];
        clear(pieceHandles, pieceEditor);
        clear(blockHandles, blockEditor);
        const patch = () => patchCard(find('blockList'), describeBlock(block));
        const component = block.Type === 'Component' && app.Components.find(entry => entry.Id === block.ComponentId);
        const admin = ADMIN_TYPES.includes(block.Type);
        const others = app.Screens.filter(item => item !== screen && item.Blocks.length < MOST_BLOCKS);
        const place = { ScreenId: '' };
        const copy = button('content_copy', t.tr('ScriptsButtonDuplicate'), 'stolon-secondary', () => {
            const at = screen.Blocks.indexOf(block) + 1;
            screen.Blocks.splice(at, 0, { ...structuredClone(block), Id: newId(), Actions: structuredClone(block.Actions).map(action => ({ ...action, Id: newId() })) });
            drawBlocks(at);
            screens.render();
            changed();
        });
        copy.disabled = screen.Blocks.length >= MOST_BLOCKS;
        blockEditor.append(...component ? componentFields(component, blockHandles, patch) : blockFields(block, blockHandles, patch), ...live.blockEnds(block, blockHandles, admin),
            ...others.length ? [select(blockHandles, place, 'ScreenId', t.tr('AppsPageOnScreen'), [{ value: '', text: screen.Title }, ...others.map(item => ({ value: item.Id, text: item.Title }))], () => {
                const target = others.find(item => item.Id === place.ScreenId);
                if (!target) return;
                screen.Blocks.splice(screen.Blocks.indexOf(block), 1);
                target.Blocks.push(block);
                drawBlocks(-1);
                screens.render();
            })] : [], element('div', 'necto-apps-row', copy, button('close', t.tr('AppsButtonRemoveBlock'), 'stolon-destructive', () => {
            screen.Blocks.splice(screen.Blocks.indexOf(block), 1);
            drawBlocks(-1);
            screens.render();
            changed();
        })));
        previewSoon();
    }

    // ---- Components

    // componentFields
    // The settings of a component and the list of its pieces.
    function componentFields(component, handles, patch) {
        const list = element('div');
        const add = element('div', 'necto-apps-add');
        // Stolon draws a list where it stands, so it needs its place first.
        const place = element('div', '', list, add);
        const picture = itemPicker(handles, t.tr('AppsLabelArtwork'), component.ItemId ? [component.ItemId] : [], { types: PICKED_TYPES, single: true, change: ids => { component.ItemId = ids[0] || null; } });
        const follow = () => picture.classList.toggle('stolon-hidden', component.Background !== 'Picture');
        const menu = createOverflowMenu({ text: t.tr('AppsButtonAddPiece'), label: t.tr('AppsButtonAddPiece'), align: 'start', items: [], onSelect: kind => {
            component.Pieces.push(newPiece(kind, kind === 'Button' ? { ScreenId: otherScreen()?.Id ?? null } : {}));
            draw(component.Pieces.length - 1);
            changed();
        } });
        const pieces = createSortableCardList(list, {
            items: component.Pieces, editor: pieceEditor, render: piece => describePiece(piece, app.Screens),
            onSelect: index => openPiece(component, component.Pieces[index], list, () => { component.Pieces.splice(index, 1); draw(-1); changed(); }),
            onMove: () => changed()
        });
        function draw(open) {
            clear(pieceHandles, pieceEditor);
            pieces.setSelected(null);
            pieces.setItems(component.Pieces);
            pieces.setSelected(open);
            menu.setItems(Object.entries(PIECES).map(([kind, [name, icon]]) => ({ value: kind, label: t.tr(name), icon, disabled: component.Pieces.length >= MOST_PIECES })));
        }
        handles.push(pieces, menu);
        add.append(menu.element);
        follow();
        draw(-1);
        return [
            text(handles, component, 'Name', { label: t.tr('Name'), required: true, maxLength: 80, help: t.tr('AppsHelpComponent') }, () => { patch(); screens.render(); }),
            element('div', 'necto-apps-trio',
                select(handles, component, 'Layout', t.tr('AppsLabelItemPage'), choices(LAYOUTS)), select(handles, component, 'Align', t.tr('AppsLabelAlign'), choices(ALIGNS)),
                select(handles, component, 'Background', t.tr('AppsLabelGround'), choices(GROUNDS), follow)),
            picture,
            labeled(t.tr('AppsLabelPieces'), place),
            button('delete', t.tr('AppsButtonDeleteComponent'), 'stolon-destructive', () => deleteComponent(component, t.tr('AppsConfirmDeleteComponent')))
        ];
    }

    // openPiece
    // Draws the settings the open piece's kind uses.
    function openPiece(component, piece, list, remove) {
        clear(pieceHandles, pieceEditor);
        const handles = pieceHandles;
        const patch = () => patchCard(list, describePiece(piece, app.Screens));
        const parts = [];
        if (piece.Kind === 'Text') {
            const field = createTextareaField({ label: t.tr('LabelTypeText'), value: piece.Text, maxLength: 4000, rows: 4 });
            field.input.addEventListener('input', () => {
                piece.Text = field.input.value;
                patch();
                changed();
            });
            parts.push(keep(handles, field));
        }
        if (['Heading', 'Button', 'Count'].includes(piece.Kind)) parts.push(text(handles, piece, 'Text', { label: t.tr('LabelTypeText'), maxLength: 80 }, patch));
        if (['Heading', 'Text', 'Symbol', 'Image', 'Greeting', 'Count'].includes(piece.Kind)) parts.push(select(handles, piece, 'Size', t.tr('LabelSize'), choices(PIECE_SIZES)));
        if (piece.Kind === 'Image') {
            parts.push(itemPicker(handles, t.tr('AppsTargetItem'), piece.ItemId ? [piece.ItemId] : [], { types: PICKED_TYPES, single: true, change: ids => { piece.ItemId = ids[0] || null; } }), select(handles, piece, 'Shape', t.tr('AppsLabelShape'), choices(SHAPES)));
        }
        if (piece.Kind === 'Button') {
            const warning = element('div', 'fieldDescription necto-apps-bad', t.tr('AppsHelpOpensNothing'));
            const check = () => {
                warning.classList.toggle('stolon-hidden', !opensNothing(piece, app.Screens));
                patch();
            };
            const item = itemPicker(handles, t.tr('AppsTargetItem'), piece.ItemId ? [piece.ItemId] : [], { types: PICKED_TYPES, single: true, change: ids => { piece.ItemId = ids[0] || null; check(); } });
            const place = select(handles, piece, 'ScreenId', t.tr('AppsLabelScreen'), [{ value: '', text: t.tr('None') }, ...app.Screens.map(entry => ({ value: entry.Id, text: entry.Title }))], check);
            const link = text(handles, piece, 'Url', { label: t.tr('LabelAddress'), placeholder: 'https://example.com', validate: value => (piece.Target !== 'Link' || /^https?:\/\/\S+$/i.test(value) ? null : t.tr('AppsErrorLinkAddress')) }, check);
            const follow = () => {
                Object.entries({ Screen: place, Item: item, Link: link }).forEach(([target, field]) => field.classList.toggle('stolon-hidden', piece.Target !== target));
                check();
            };
            parts.push(select(handles, piece, 'Target', t.tr('AppsLabelOpens'), choices(TARGETS), follow), place, item, link, warning, select(handles, piece, 'Style', t.tr('AppsHeaderStyle'), choices(STYLES)));
            follow();
        }
        if (['Symbol', 'Button'].includes(piece.Kind)) {
            const symbols = symbolPicker(piece.Symbol, symbol => {
                piece.Symbol = symbol;
                changed();
            });
            parts.push(labeled(t.tr('AppsLabelSymbol'), symbols.element));
            if (piece.Kind === 'Button') parts.push(button('close', t.tr('AppsButtonNoSymbol'), 'stolon-secondary', () => { piece.Symbol = ''; symbols.setValue(''); changed(); }));
        }
        if (piece.Kind === 'Items') {
            parts.push(select(handles, piece.Block, 'Type', t.tr('LabelShow'), choices(PIECE_BLOCKS), () => openPiece(component, piece, list, remove)), ...blockFields(piece.Block, handles, patch));
            patch();
        }
        // A count has its words above, so its filters come without a heading.
        if (piece.Kind === 'Count') parts.push(...blockFields(piece.Block, handles, patch, true).slice(1));
        pieceEditor.append(...parts, button('close', t.tr('AppsButtonRemovePiece'), 'stolon-destructive', remove));
    }

    // blockFields
    // The settings a block's kind uses, for one on a screen or in a component.
    //
    // Inputs
    // block [object]: The block, which each field changes.
    // handles [Array<object>]: Where the fields' handles are kept.
    // patch [function]: Writes the block's card again.
    // counted [boolean]: Whether it only counts, which can tell watched items apart.
    //
    // Output
    // [Array<HTMLElement>]: The fields.
    function blockFields(block, handles, patch, counted = false) {
        const items = ['PosterGrid', 'PosterRow', 'List', 'Search', 'Featured', 'Surprise', 'Progress'].includes(block.Type);
        const poster = block.Type.startsWith('Poster') || block.Type === 'List';
        const sorted = poster || block.Type === 'Featured';
        const parts = [text(handles, block, 'Title', { label: t.tr('RequestsLabelHeading'), maxLength: 80, help: t.tr('AppsHelpHeading') }, patch)];
        // A heading that still says what the block showed follows it to what it shows next. One the administrator wrote or cleared stays.
        let named = headingOf(block, key => t.tr(key));
        const rename = () => {
            const next = headingOf(block, key => t.tr(key));
            if (block.Title && block.Title === named) {
                block.Title = next;
                parts[0].querySelector('input').value = next;
            }
            named = next;
            patch();
        };

        if (Object.hasOwn(LIVE_TYPES, block.Type)) return [...parts, ...live.liveFields(block, handles, patch, () => openBlock(screen.Blocks.indexOf(block)))];

        if (block.Type === 'Text') {
            const field = createTextareaField({ label: t.tr('LabelTypeText'), value: block.Text, maxLength: 4000, rows: 5 });
            field.input.addEventListener('input', () => {
                block.Text = field.input.value;
                patch();
                changed();
            });
            parts.push(keep(handles, field));
        }

        if (block.Type === 'Links') {
            const field = createRepeater({
                fields: [
                    { key: 'Title', label: t.tr('Name'), required: true, placeholder: t.tr('AppsPlaceholderLinkName') },
                    { key: 'Url', label: t.tr('LabelAddress'), required: true, width: '2fr', placeholder: 'https://example.com', validate: value => /^https?:\/\/\S+$/i.test(value) ? null : t.tr('AppsErrorLinkAddress') }
                ],
                value: block.Links,
                addText: t.tr('InvitesButtonAddResource'),
                reorder: true,
                maxRows: 30,
                onChange: value => {
                    block.Links = value.map(link => ({ Title: link.Title || '', Url: link.Url || '' }));
                    patch();
                    changed();
                }
            });
            parts.push(labeled(t.tr('HeaderLinks'), keep(handles, field)));
        }

        if (['Continue', 'NowPlaying'].includes(block.Type)) parts.push(select(handles, block, 'Feed', t.tr('LabelShow'), choices(FEEDS), rename));
        if (block.Type === 'Requests') parts.push(select(handles, block, 'Requests', t.tr('LabelShow'), choices(REQUESTS), patch), element('div', 'fieldDescription', t.tr('AppsHelpRequests')));
        if (block.Type === 'Browse') {
            const kinds = element('div', '', chips(handles, block, 'ItemTypes', t.tr('AppsLabelItemTypes'), choices(ITEM_TYPES).map(option => ({ value: option.value, label: option.text })), patch, t.tr('AppsHelpItemTypes')).element,
                select(handles, block, 'LibraryId', t.tr('TasksLibraryCategory'), [{ value: '', text: t.tr('AllLibraries') }, ...libraries.map(library => ({ value: library.ItemId, text: library.Name }))]));
            const follow = () => kinds.classList.toggle('stolon-hidden', block.BrowseBy !== 'Genres');
            parts.push(select(handles, block, 'BrowseBy', t.tr('AppsLabelBrowseBy'), choices(BROWSE), () => { follow(); rename(); }), kinds);
            follow();
        }
        if (block.Type === 'Featured') {
            parts.push(check(handles, block, 'Rotate', t.tr('AppsLabelRotate'), null, t.tr('AppsHelpRotate')),
                itemPicker(handles, t.tr('AppsLabelPickedItems'), block.ItemIds, { types: PICKED_TYPES, help: t.tr('AppsHelpPickedItems'), change: ids => { block.ItemIds = ids; } }));
        }

        let genres = null;
        let tags = null;
        const readFilters = async () => {
            const found = await server.filters({ recursive: true, includeItemTypes: block.ItemTypes.length ? block.ItemTypes : ['Movie', 'Series'], parentId: block.LibraryId || undefined }).catch(() => null);
            // Another block may have opened while this one's genres were read.
            if (!found || !handles.includes(genres.handle)) return;
            genres.handle.setOptions((found.Genres || []).map(genre => genre.Name));
            tags.handle.setOptions(found.Tags || []);
        };

        if (items) {
            parts.push(chips(handles, block, 'ItemTypes', t.tr('AppsLabelItemTypes'), choices(ITEM_TYPES).map(option => ({ value: option.value, label: option.text })), () => {
                patch();
                readFilters();
            }, t.tr('AppsHelpItemTypes')).element);
        }
        if (items || ['Continue', 'NowPlaying', 'Upcoming'].includes(block.Type)) {
            parts.push(select(handles, block, 'LibraryId', t.tr('TasksLibraryCategory'), [{ value: '', text: t.tr('AllLibraries') }, ...libraries.map(library => ({ value: library.ItemId, text: library.Name }))], () => genres && readFilters()));
        }
        if (items) {
            genres = chips(handles, block, 'Genres', t.tr('Genres'), [], patch, t.tr('AppsHelpMatchAny'));
            tags = chips(handles, block, 'Tags', t.tr('Tags'), [], patch, t.tr('AppsHelpMatchAny'));
            parts.push(
                genres.element,
                tags.element,
                element('div', 'necto-apps-pair',
                    text(handles, block, 'YearFrom', { label: t.tr('AppsLabelYearFrom'), type: 'number', min: 1800, max: 2200, step: 1 }),
                    text(handles, block, 'YearTo', { label: t.tr('AppsLabelYearTo'), type: 'number', min: 1800, max: 2200, step: 1 }),
                    text(handles, block, 'MinRating', { label: t.tr('AppsLabelMinRating'), type: 'number', min: 0, max: 10, step: 0.1 })),
                ...block.Type === 'Progress' && !counted ? [] : [select(handles, block, 'Watched', t.tr('Watched'), choices(WATCHED), patch)],
                check(handles, block, 'FavoritesOnly', t.tr('AppsLabelFavoritesOnly'), null, t.tr('AppsHelpFavoritesOnly'))
            );
            readFilters();
        }
        if (sorted) {
            parts.push(
                select(handles, block, 'Sort', t.tr('LabelSortBy'), choices(SORTS)),
                check(handles, block, 'Descending', t.tr('Descending'), null, t.tr('AppsHelpDescending'))
            );
        }
        if (poster || block.Type === 'Search') parts.push(select(handles, block, 'Shape', t.tr('AppsLabelShape'), choices(SHAPES)));
        if (sorted || ['Continue', 'Upcoming'].includes(block.Type)) parts.push(text(handles, block, 'Limit', { label: t.tr('AppsLabelLimit'), type: 'number', min: 1, max: MOST_ITEMS, step: 1, required: true, empty: 12, help: poster ? t.tr('AppsHelpLimit') : undefined }));
        if (block.Type.startsWith('Poster')) parts.push(check(handles, block, 'ShowTitles', t.tr('AppsLabelShowTitles')));
        return parts;
    }

    // ---- Picker

    function drawPicker() {
        const picker = find('selectApp');
        const listed = app && !apps.some(other => other.Id === app.Id) ? [...apps, app] : apps;
        picker.replaceChildren(...listed.map(item => {
            const option = element('option', '', item.Name);
            option.value = item.Id;
            return option;
        }));
        picker.value = app ? app.Id : '';
        picker.disabled = !listed.length;
        find('btnDeleteApp').disabled = !app;
        find('btnExportApp').disabled = !app;
        find('btnCopyApp').disabled = !app;
        shared.setVisible('appBuilder', !!app);
        shared.setVisible('saveBarHost', !!app);
        shared.setVisible('appNone', !app);
        shared.setStatus('appStatus', '');
    }

    // useApp
    // Opens a copy of an app, so an edit never reaches the list before it is saved.
    function useApp(next, icon = null) {
        app = next ? { ...structuredClone(next), Buttons: buttonsOf(next.Buttons), Style: styleOf(next.Style), Components: structuredClone(next.Components || []), Services: structuredClone(next.Services || []), Player: newPlayer(next.Player) } : null;
        components = app?.Components || [];
        services = app?.Services || [];
        picked = icon;
        drawPicker();
        if (!app) {
            bar.markClean();
            return;
        }
        preview.open();
        drawApp();
        drawStyle();
        drawServices(-1);
        showScreens(0);
        bar.markClean();
        previewSoon();
    }

    async function mayLeave() {
        return !tracker.isDirty() || confirmDialog(t.tr('AppsConfirmDiscard'), { title: t.format('AppsTitleDiscard', app.Name), confirmText: t.tr('ScriptsButtonDiscard'), destructive: true });
    }

    async function makeApp() {
        if (app && !await mayLeave()) return;
        const values = await promptSidecar([
            { name: 'name', label: t.tr('Name'), placeholder: t.tr('AppsPlaceholderName'), required: true },
            { name: 'template', label: t.tr('AppsLabelTemplate'), type: 'select', value: 'Audiobooks', options: choices(TEMPLATES).map(({ value, text }) => ({ value, label: text })) }
        ], { title: t.tr('AppsTitleNew'), submitText: t.tr('New') });
        const name = values?.name?.trim();
        if (name) startApp(newApp(name, apps.map(other => other.Slug), values.template, key => t.tr(key)));
    }

    async function duplicateApp() {
        if (!await mayLeave()) return;
        const values = await promptSidecar([{ name: 'name', label: t.tr('Name'), required: true, value: t.format('AppsValueCopyOf', app.Name), description: app.Services.length ? t.tr('AppsHelpCopyLogins') : undefined }], { title: t.tr('ScriptsButtonDuplicate'), submitText: t.tr('ScriptsButtonDuplicate') });
        const name = values?.name?.trim().slice(0, 80);
        if (!name) return;
        // Its image is drawn again, since the copy has no icon on the server yet.
        const icon = app.Symbol ? null : picked || await drawIcon(app, server.address('app/' + app.Slug + '/icon.png')).catch(() => null);
        startApp({ ...copyApp(app, name, apps.map(other => other.Slug)), Symbol: app.Symbol || (icon ? '' : 'movie') }, icon);
    }

    // startApp
    // Opens an app that the server does not have, so it counts as unsaved from the start.
    function startApp(next, icon) {
        useApp(next, icon);
        tracker.markClean();
        app.Updated = 'new';
        bar.check();
    }

    // exportApp
    // Saves the open app as a file, with its own image when it has one.
    async function exportApp() {
        try {
            const icon = app.Symbol ? null : picked || await drawIcon(app, server.address('app/' + apps.find(other => other.Id === app.Id).Slug + '/icon.png') + '?v=' + Date.parse(app.Updated));
            downloadJson(app.Slug + '.json', shareApp(app, libraries, icon));
        } catch {
            shared.setStatus('appStatus', t.tr('AppsErrorIcon'), true);
        }
    }

    async function importApp() {
        if (app && !await mayLeave()) return;
        let file;
        try {
            file = await pickJsonFile();
        } catch (error) {
            shared.setStatus('appStatus', error.message, true);
            return;
        }
        if (!file) return;
        const found = readShared(file, libraries, apps.map(other => other.Slug));
        if (!found) {
            shared.setStatus('appStatus', t.tr('AppsErrorFileNoApp'), true);
            return;
        }
        startApp(found.app, found.icon);
        if (found.app.Services.some(service => service.Calls.some(call => call.Path || call.Body))) shared.setStatus('appStatus', t.tr('AppsHelpImportServices'), false, { state: 'warn', timeout: 0 });
        else if (found.missing.length) shared.setStatus('appStatus', t.format('AppsHelpLibraryMissing', found.missing.join(', ')), false, { state: 'warn', timeout: 0 });
    }

    async function deleteApp() {
        const saved = apps.some(other => other.Id === app.Id);
        if (!await confirmDialog(t.tr(saved ? 'AppsConfirmDelete' : 'AppsConfirmDiscard'), { title: t.format('DeleteName', app.Name), confirmText: t.tr('Delete'), destructive: true })) return;
        try {
            if (saved) await server.own('Necto/Apps/' + app.Id, { method: 'DELETE' });
        } catch {
            shared.setStatus('appStatus', t.tr('AppsErrorNotDeleted'), true);
            return;
        }
        apps = apps.filter(other => other.Id !== app.Id);
        useApp(apps[0]);
    }

    async function save() {
        const icons = {};
        if (app.Symbol || picked) {
            // An icon with a symbol is drawn apart for each kind of phone. An image fills the square on all of them.
            const kinds = app.Symbol ? Object.keys(LOGO_SIZES) : ['Icon'];
            for (const kind of kinds) icons[kind] = (await drawIcon(app, app.Symbol ? null : picked, kind)).split(',')[1];
        }
        const kept = await server.own('Necto/Apps/' + app.Id, { method: 'PUT', data: { App: sentApp(), ...icons } });
        apps = [...apps.filter(other => other.Id !== kept.Id), kept].sort((a, b) => a.Name.localeCompare(b.Name));
        // The open screen and block stay open, so only what depends on the saved app is drawn again.
        app.Updated = kept.Updated;
        app.Id = kept.Id;
        // The server keeps each login to itself, so what was typed is not needed here any more.
        app.Services.forEach(service => { service.Secret = kept.Services.find(other => other.Id === service.Id)?.Secret ?? service.Secret; });
        drawServices(-1);
        picked = null;
        drawPicker();
        drawApp();
    }

    createNectoPage(view, {
        page: 'necto_apps',
        bind: (bag, page) => {
            shared = bag;
            t = bag.t;
            tracker = shared.createChangeTracker({ serialize: () => JSON.stringify([app, picked]) });
            bar = createAppSaveBar(find('NectoAppsForm'), find('saveBarHost'), tracker, save);
            page.guardUnsaved(tracker);

            screens = createSortableCardList(find('screenList'), {
                items: [],
                editor: screenEditor,
                render: describeScreen,
                onSelect: openScreen,
                onMove: () => changed()
            });
            blocks = createSortableCardList(find('blockList'), {
                items: [],
                editor: blockEditor,
                render: describeBlock,
                onSelect: openBlock,
                onMove: () => {
                    screens.render();
                    changed();
                }
            });
            screenButton = button('add', t.tr('AppsButtonAddScreen'), 'stolon-secondary', addScreen);
            find('screenAdd').append(screenButton);
            blockButton = button('add', t.tr('AppsButtonAddBlock'), 'stolon-secondary', chooseBlock);
            find('blockAdd').append(blockButton);
            live = createLiveEditors({
                t, element, labeled, button, choices, symbolPicker, keep, clear, text, select, check, dateField, patchCard, changed, newId, tryCall, app: () => app,
                searchField: placeholder => createInputField({ label: t.tr('Search'), placeholder })
            });
            serviceCards = createSortableCardList(find('serviceList'), { items: [], editor: serviceEditor, render: live.describeService, onSelect: openService, onMove: () => changed() });
            serviceMenu = live.serviceMenu(addService);
            find('serviceAdd').append(serviceMenu.element);

            find('selectApp').addEventListener('change', async event => {
                const next = apps.find(other => other.Id === event.target.value);
                if (next && await mayLeave()) useApp(next);
                else event.target.value = app.Id;
            });
            find('btnNewApp').addEventListener('click', makeApp);
            find('btnDeleteApp').addEventListener('click', deleteApp);
            find('btnImportApp').addEventListener('click', importApp);
            find('btnExportApp').addEventListener('click', exportApp);
            find('btnCopyApp').addEventListener('click', duplicateApp);
            preview = createAppPreview({ t, address: server.address('app/preview/'), read: readPreview });
            find('previewHost').append(preview.element);
            page.addCleanup(preview.destroy);
        },
        load: async () => {
            // Coming back to the page keeps an edit that was not saved.
            if (app && tracker.isDirty()) return;
            try {
                const [list, folders, symbols, config] = await Promise.all([
                    server.own('Necto/Apps'), server.libraries(),
                    server.own('web/configurationpage?name=necto_app_symbols.json'), shared.getConfig()
                ]);
                addSymbols(symbols);
                apps = list;
                libraries = folders;
                sharedStyle = styleOf(config.Apps?.Style);
                useApp(apps.find(other => other.Id === app?.Id) || apps[0]);
            } catch {
                shared.setStatus('appStatus', t.tr('AppsDashboardLoadFailed'), true);
            }
        }
    });
}
