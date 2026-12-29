// necto_app_style.js
// How an app looks: every setting with its choices or its range, looks to start from, and drawing a page in one.
// An app's page and the builder both load it, so it takes nothing from another script.

const FONT_NAMES = {
    System: 'AppsFontSystem', Rounded: 'AppsFontRounded', Humanist: 'AppsFontHumanist', Geometric: 'AppsFontGeometric',
    Condensed: 'AppsFontCondensed', Serif: 'AppsFontSerif', Slab: 'AppsFontSlab', Monospace: 'AppsFontMonospace'
};

// STYLE_CHOICES
// The settings with a list of choices, each with the key of its name. The first is a new app's.
export const STYLE_CHOICES = {
    Theme: { Dark: 'AppsThemeDark', Black: 'AppsThemeBlack', Light: 'AppsThemeLight', System: 'AppsThemeSystem', Custom: 'Custom' },
    Tint: { None: 'None', Soft: 'AppsValueSoft', Strong: 'AppsValueStrong' },
    Font: FONT_NAMES,
    HeadingFont: { Same: 'AppsFontSame', ...FONT_NAMES },
    HeadingWeight: { Bold: 'AppsWeightBold', Medium: 'AppsWeightMedium', Regular: 'AppsWeightRegular' },
    CardOutline: { None: 'None', Thin: 'AppsOutlineThin', Accent: 'AppsValueAppColor' },
    CardShadow: { None: 'None', Soft: 'AppsValueSoft', Strong: 'AppsValueStrong' },
    TitlePlace: { Under: 'AppsTitleUnder', Over: 'AppsTitleOver' },
    TitleAlign: { Left: 'AppsAlignLeft', Center: 'AppsAlignCenter' },
    Progress: { Bar: 'AppsProgressBar', Floating: 'AppsProgressFloating', Ring: 'AppsProgressRing', Percent: 'ScriptsLabelPercentage', None: 'None' },
    Watched: { Check: 'AppsWatchedCheck', Dot: 'AppsWatchedDot', Dim: 'AppsWatchedDim', None: 'None' },
    MarkPlace: { TopRight: 'AppsPlaceTopRight', TopLeft: 'AppsPlaceTopLeft', BottomRight: 'AppsPlaceBottomRight', BottomLeft: 'AppsPlaceBottomLeft' },
    ItemPage: { Simple: 'AppsItemSimple', Cinematic: 'AppsItemCinematic', CinematicPoster: 'AppsItemCinematicPoster', CinematicColors: 'AppsItemCinematicColors' },
    ButtonRows: { Auto: 'Auto', One: 'AppsRowsOne', Two: 'AppsRowsTwo' },
    TabContent: { Both: 'AppsTabsBoth', Icons: 'AppsTabsIcons', Names: 'AppsTabsNames' },
    TabBar: { Solid: 'AppsTabBarSolid', Glass: 'AppsTabBarGlass', Floating: 'AppsTabBarFloating' },
    WideTabs: { Rail: 'AppsWideTabsRail', Sidebar: 'AppsWideTabsSidebar', Top: 'AppsWideTabsTop', Bottom: 'AppsWideTabsBottom', Menu: 'Menu' },
    TabMark: { Color: 'AppsValueAppColor', Pill: 'AppsTabMarkPill', Line: 'AppsTabMarkLine' },
    PlayerBackground: { Plain: 'AppsStylePlain', Fade: 'AppsValueAppColor', Cover: 'AppsPlayerCover' }
};

// STYLE_RANGES
// The settings that are a number: the least, the most, a new app's, the step, and the unit.
export const STYLE_RANGES = {
    TextSize: [80, 140, 100, 5, '%'], CardCorners: [0, 32, 8, 1, ' px'], ButtonCorners: [0, 24, 8, 1, ' px'], PanelCorners: [0, 32, 16, 1, ' px'],
    CardSize: [70, 160, 100, 5, '%'], GridAcross: [2, 6, 3, 1, ''], CardGap: [2, 32, 12, 1, ' px'], ProgressSize: [2, 12, 4, 1, ' px'], MarkSize: [75, 175, 100, 5, '%']
};
const SWITCHES = ['ShowDetails', 'ShowCount', 'ShowCast', 'ShowSimilar'];
const COLORS = { Background: '#101010', MarkColor: '' };

// PRESETS
// Looks to start from, with the key of each one's name and what it changes from a new app's.
export const PRESETS = {
    Jellyfin: ['AppsPresetJellyfin', {}],
    Midnight: ['AppsPresetMidnight', { Theme: 'Black', Tint: 'Soft', CardCorners: 14, ButtonCorners: 14, PanelCorners: 24, Watched: 'Dot', TabBar: 'Glass', TabMark: 'Pill', PlayerBackground: 'Cover' }],
    Daylight: ['AppsPresetDaylight', { Theme: 'Light', CardCorners: 12, ButtonCorners: 12, PanelCorners: 20, CardShadow: 'Soft', TabMark: 'Pill' }],
    Cinema: ['AppsPresetCinema', { Theme: 'Black', HeadingFont: 'Condensed', CardCorners: 2, ButtonCorners: 2, PanelCorners: 4, CardSize: 120, CardGap: 6, TitlePlace: 'Over', Watched: 'Dim', ProgressSize: 3, ItemPage: 'Cinematic', TabMark: 'Line', PlayerBackground: 'Cover' }],
    Bubble: ['AppsPresetBubble', { Tint: 'Strong', Font: 'Rounded', CardCorners: 24, ButtonCorners: 24, PanelCorners: 32, TitleAlign: 'Center', Progress: 'Ring', TabBar: 'Floating', TabMark: 'Pill', PlayerBackground: 'Fade' }],
    Paper: ['AppsPresetPaper', { Theme: 'Custom', Background: '#f4ecd8', Font: 'Serif', HeadingWeight: 'Medium', CardCorners: 4, ButtonCorners: 4, PanelCorners: 8, CardOutline: 'Thin', CardShadow: 'Soft', TabMark: 'Line' }],
    Terminal: ['AppsPresetTerminal', { Theme: 'Black', Font: 'Monospace', CardCorners: 0, ButtonCorners: 0, PanelCorners: 0, CardOutline: 'Accent', Progress: 'Percent', TabContent: 'Names', TabMark: 'Line' }]
};

// Fonts a device already has, so an app reads none from elsewhere and looks the same away from home.
const FONTS = {
    System: '"Noto Sans", -apple-system, "Segoe UI", Roboto, sans-serif',
    Rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, "Arial Rounded MT Bold", Nunito, sans-serif',
    Humanist: 'Optima, Candara, "Gill Sans", "Noto Sans", source-sans-pro, sans-serif',
    Geometric: '"Avenir Next", Avenir, Futura, Montserrat, Corbel, "URW Gothic", sans-serif',
    Condensed: '"Avenir Next Condensed", "Roboto Condensed", "sans-serif-condensed", "Arial Narrow", "Bahnschrift SemiCondensed", sans-serif',
    Serif: 'ui-serif, "New York", "Iowan Old Style", Charter, "Noto Serif", Cambria, Georgia, serif',
    Slab: 'Rockwell, "Rockwell Nova", "Roboto Slab", "American Typewriter", "DejaVu Serif", "Sitka Small", serif',
    Monospace: 'ui-monospace, Menlo, "Cascadia Code", "Roboto Mono", "Droid Sans Mono", Consolas, monospace'
};
const WEIGHTS = { Bold: 700, Medium: 600, Regular: 400 };

// styleOf
// Reads a look from anywhere, with a new app's setting for each that is missing or not known.
//
// Inputs
// from [object]: The look, or none.
//
// Output
// [object]: Every setting, and nothing else.
export function styleOf(from) {
    const own = from && typeof from === 'object' ? from : {};
    const style = {};
    for (const [key, choices] of Object.entries(STYLE_CHOICES)) style[key] = Object.hasOwn(choices, own[key]) ? own[key] : Object.keys(choices)[0];
    for (const [key, [least, most, usual]] of Object.entries(STYLE_RANGES)) style[key] = Number.isFinite(own[key]) ? Math.round(Math.min(Math.max(own[key], least), most)) : usual;
    for (const key of SWITCHES) style[key] = typeof own[key] === 'boolean' ? own[key] : true;
    for (const [key, usual] of Object.entries(COLORS)) style[key] = /^#[0-9a-f]{6}$/i.test(own[key]) ? own[key].toLowerCase() : usual;
    return style;
}

// presetOf
// Finds the look a style is, or Custom when it is none of them.
export function presetOf(style) {
    const same = other => Object.keys(other).every(key => other[key] === style[key]);
    return Object.keys(PRESETS).find(name => same(styleOf(PRESETS[name][1]))) || 'Custom';
}

// deepOf
// Darkens a color only as far as white text needs to read on it, at 4.5 to 1.
export function deepOf(color) {
    let channels = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
    const lightness = () => channels.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (1.05 / (lightness() + 0.05) < 4.5) channels = channels.map(v => Math.floor(v * 0.98));
    return '#' + channels.map(v => v.toString(16).padStart(2, '0')).join('');
}

let light = null;
let redraw = null;

// applyStyle
// Draws the page in a look. The stylesheet reads the choices as data attributes and the rest as custom properties.
//
// Inputs
// from [object]: The look, or none for a new app's.
// color [string]: The app's color.
// textOn [function]: Finds black or white for text on a color.
export function applyStyle(from, color, textOn) {
    const style = styleOf(from);
    const root = document.documentElement;
    const set = (name, value) => root.style.setProperty(name, value);
    for (const key of Object.keys(STYLE_CHOICES)) root.dataset[key[0].toLowerCase() + key.slice(1)] = style[key];
    for (const key of SWITCHES) root.dataset[key[0].toLowerCase() + key.slice(1)] = style[key];
    if (!light && globalThis.matchMedia) {
        light = matchMedia('(prefers-color-scheme: light)');
        light.addEventListener('change', () => redraw());
    }
    const bright = { Light: true, System: !!light?.matches, Custom: textOn(style.Background) === '#000000' }[style.Theme] || false;
    root.dataset.tone = bright ? 'light' : 'dark';
    if (style.Theme === 'Custom') set('--bg', style.Background);
    else root.style.removeProperty('--bg');
    set('--accent', color);
    set('--on-accent', textOn(color));
    set('--accent-deep', deepOf(color));
    set('--mark', style.MarkColor || color);
    set('--on-mark', textOn(style.MarkColor || color));
    set('--font', FONTS[style.Font]);
    set('--heading-font', FONTS[style.HeadingFont] || FONTS[style.Font]);
    set('--heading-weight', WEIGHTS[style.HeadingWeight]);
    root.style.fontSize = style.TextSize + '%';
    set('--card-radius', style.CardCorners / 16 + 'rem');
    set('--radius', style.ButtonCorners / 16 + 'rem');
    set('--panel-radius', style.PanelCorners / 16 + 'rem');
    set('--card-size', style.CardSize / 100);
    // Wide images are easier to see with one less beside them.
    set('--across', style.GridAcross);
    set('--across-wide', style.GridAcross - 1);
    set('--gap', style.CardGap / 16 + 'rem');
    set('--progress', style.ProgressSize / 16 + 'rem');
    set('--mark-size', style.MarkSize / 100);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
    redraw = () => applyStyle(from, color, textOn);
}
