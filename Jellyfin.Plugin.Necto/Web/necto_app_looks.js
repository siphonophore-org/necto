// necto_app_looks.js
// How books look on this device, and the sheet it is picked in.

import { HAS_KEYS } from './controls.js?v={{VERSION}}';
import { h, icon, saveSettings, settings, sheet, shown, t, tell } from './core.js?v={{VERSION}}';
import { SIZES, sizeBeside } from './text.js?v={{VERSION}}';

export const CHOSEN = { paper: 'App', size: 100, font: 'Book', line: 'Book', margin: 'Medium', textLayout: 'Pages', layout: 'Auto', pair: 'Auto', fit: 'Whole', wide: 'Whole', borders: 'Keep', gap: 'Off', motion: 'Slide', taps: 'Margins', colors: 'Original', light: 100 };
// How bright a page is, in percent. The phone's own light is beyond a page's reach.
const LIGHTS = [100, 80, 60, 40, 25];
// look
// Reads what the reader chose, with the usual for the rest.
export const look = () => ({ ...CHOSEN, ...settings().reading });

// change
// Keeps what the reader chose for every book on this device, and shows it in the open one.
export function change(next) {
    saveSettings({ reading: { ...look(), ...next } });
    tell('looks');
}

// chips
// A choice as a line of buttons, so what it does shows behind the sheet while it stays open.
function chips(label, options, current, select) {
    const row = h('div', { className: 'chips' }, options.map(([value, name]) => h('button', {
        type: 'button', className: 'chip', 'aria-pressed': String(value === current), 'data-value': value,
        onclick: event => {
            [...row.children].forEach(chip => chip.setAttribute('aria-pressed', String(chip === event.currentTarget)));
            select(value);
        }
    }, name)));
    return h('section', { role: 'group', 'aria-label': label }, h('h3', {}, label), row);
}

// sizeRow
// The text size, with a button each way.
function sizeRow() {
    const number = h('b', { role: 'status' }, look().size + '%');
    const step = by => () => {
        change({ size: sizeBeside(look().size, by) });
        number.textContent = look().size + '%';
        [less.disabled, more.disabled] = [look().size <= SIZES[0], look().size >= SIZES.at(-1)];
    };
    const less = h('button', { type: 'button', className: 'chip', 'aria-label': t('SmallerText'), onclick: step(-1) }, h('span', { className: 'small' }, 'A'));
    const more = h('button', { type: 'button', className: 'chip', 'aria-label': t('LargerText'), onclick: step(1) }, h('span', { className: 'large' }, 'A'));
    [less.disabled, more.disabled] = [look().size <= SIZES[0], look().size >= SIZES.at(-1)];
    return h('section', { role: 'group', 'aria-label': t('TextSize') }, h('h3', {}, t('TextSize')), h('div', { className: 'chips sizes' }, less, number, more));
}

// lookSheet
// How books look on this device. An open book shows only what changes it.
//
// Inputs
// reading [object]: The open book, with rightToLeft, turnAround, and openKeys, or nothing.
export function lookSheet(reading) {
    const now = look();
    const { book } = reading || {};
    const named = (...names) => names.map(name => [name, t(name)]);
    const pick = key => value => change({ [key]: value });
    const text = !book || book.kind === 'text';
    const pages = !book || book.kind === 'pages';
    const comic = !book || book.format === 'comic';
    sheet(t('ReadingOptions'), () => h('div', { className: 'looks' }, shown([
        text && sizeRow(),
        chips(t('Background'), [['App', t('AsInApp')], ...named('Light', 'Sepia', 'Dark', 'Black')], now.paper, pick('paper')),
        text && chips(t('Font'), [['Book', t('FromBook')], ...named('Serif', 'Sans')], now.font, pick('font')),
        text && chips(t('LineSpacing'), [['Book', t('FromBook')], ...named('Tight', 'Medium', 'Loose')], now.line, pick('line')),
        text && chips(t('Margins'), named('Narrow', 'Medium', 'Wide'), now.margin, pick('margin')),
        text && chips(book ? t('Layout') : t('TextLayout'), named('Pages', 'Scroll'), now.textLayout, pick('textLayout')),
        pages && chips(book ? t('Layout') : t('PageLayout'), named('Auto', 'Pages', 'Scroll'), now.layout, pick('layout')),
        pages && chips(t('PageFit'), [['Whole', t('WholePage')], ['Fill', t('FillScreen')]], now.fit, pick('fit')),
        comic && chips(t('Borders'), [['Keep', t('KeepBorders')], ['Cut', t('CutBorders')]], now.borders, pick('borders')),
        pages && book?.format !== 'epub' && chips(t('WidePages'), [['Whole', t('WholePage')], ['Split', t('SplitPages')]], now.wide, pick('wide')),
        pages && chips(t('TwoPages'), [['Auto', t('Auto')], ['Shift', t('ShiftPages')], ['Off', t('Off')]], now.pair, pick('pair')),
        comic && chips(t('PageGap'), [['Off', t('Off')], ['On', t('On')]], now.gap, pick('gap')),
        // Text has no page to fold over.
        chips(t('PageTurn'), [['Slide', t('Slide')], pages && ['Flip', t('Flip')], ['None', t('NoMotion')]].filter(Boolean), !pages && now.motion === 'Flip' ? 'Slide' : now.motion, pick('motion')),
        chips(t('TapToTurn'), [['Margins', t('Margins')], ['Sides', t('WideSides')], ['Off', t('Off')]], now.taps, pick('taps')),
        pages && chips(t('PageColors'), [['Original', t('Original')], book?.format !== 'comic' && book?.format !== 'epub' && ['Dark', t('Dark')], ['Gray', t('Grayscale')], ['Warm', t('Warm')]].filter(Boolean), now.colors, pick('colors')),
        chips(t('Brightness'), LIGHTS.map(light => [light, light + '%']), now.light, pick('light')),
        book?.kind === 'pages' && chips(t('Direction'), [[false, t('LeftToRight')], [true, t('RightToLeft')]], reading.rightToLeft(), value => reading.turnAround(value)),
        book && HAS_KEYS && h('button', { type: 'button', className: 'button', onclick: reading.openKeys }, icon('keys'), t('Shortcuts'))
    ])), true);
}
