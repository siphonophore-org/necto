// necto_apps_style.js
// The style fields and the live preview that Settings and the Apps tool share.

import { createCheckboxField, createColorPicker, createPart, createSelectField, createSliderField, debounce, h } from './configurationpage?name=necto_shared.js';
import { PRESETS, STYLE_CHOICES, STYLE_RANGES, presetOf, styleOf } from './configurationpage?name=necto_app_style.js';

// How wide a page the wide preview is, which is shrunk to the room it has.
const WIDE = 1024;

// createStyleFields
// Builds a style's settings in folds, under a style to start from. A choice that needs a color shows its picker.
//
// Inputs
// o [object]: t, the strings, value, the style, color, a function that gives the app's color, and onChange, called
// with the style after each edit.
//
// Output
// [object]: { element, getValue, setValue, destroy }.
export function createStyleFields(o) {
    const { t } = o;
    const element = h('div', { class: 'stolon-stack' });
    let handles = [];
    let style = styleOf(o.value);

    function destroy() {
        handles.splice(0).forEach(handle => handle.destroy?.());
        element.innerHTML = '';
    }

    function draw() {
        destroy();
        const keep = field => {
            handles.push(field);
            return field.element;
        };
        const settled = () => {
            preset.input.value = presetOf(style);
            background.classList.toggle('stolon-hidden', style.Theme !== 'Custom');
            thickness.classList.toggle('stolon-hidden', !['Bar', 'Floating'].includes(style.Progress));
            markColor.classList.toggle('stolon-hidden', !style.MarkColor);
        };
        const set = (key, value) => {
            style[key] = value;
            settled();
            o.onChange?.(style);
        };
        const labeled = (label, field) => h('div', { class: 'necto-apps-field' }, [h('div', { class: 'necto-apps-label', text: label }), keep(field)]);
        const pick = (key, label) => {
            const field = createSelectField({ label: t.tr(label), options: Object.entries(STYLE_CHOICES[key]).map(([value, name]) => ({ value, text: t.tr(name) })), value: style[key] });
            field.input.addEventListener('change', () => set(key, field.input.value));
            return keep(field);
        };
        const slide = (key, label) => {
            const [min, max, , step, suffix] = STYLE_RANGES[key];
            return labeled(t.tr(label), createSliderField({ min, max, step, suffix, value: style[key], label: t.tr(label), onChange: value => set(key, value) }));
        };
        const tint = (key, label, shown) => labeled(t.tr(label), createColorPicker({
            value: shown, label: t.tr(label), onChange: value => /^#[0-9a-f]{6}$/i.test(value) && set(key, value.toLowerCase())
        }));
        const check = (label, checked, change, help) => {
            const field = createCheckboxField({ label: t.tr(label), help, checked });
            field.input.addEventListener('change', () => change(field.input.checked));
            return keep(field);
        };

        const preset = createSelectField({
            label: t.tr('AppsLabelPreset'), help: t.tr('AppsHelpPreset'), value: presetOf(style),
            options: [...Object.entries(PRESETS).map(([value, [key]]) => ({ value, text: t.tr(key) })), { value: 'Custom', text: t.tr('Custom') }]
        });
        preset.input.addEventListener('change', () => {
            if (preset.input.value === 'Custom') return;
            style = styleOf(PRESETS[preset.input.value][1]);
            draw();
            o.onChange?.(style);
            element.querySelector('select').focus();
        });
        const background = tint('Background', 'AppsLabelBackground', style.Background);
        const thickness = slide('ProgressSize', 'AppsLabelProgressSize');
        const markColor = tint('MarkColor', 'AppsLabelMarkColor', style.MarkColor || o.color());
        const parts = [
            ['AppsHeaderColors', 'palette', [pick('Theme', 'AppsLabelTheme'), background, pick('Tint', 'AppsLabelTint')]],
            ['AppsHeaderText', 'text_fields', [pick('Font', 'AppsLabelFont'), pick('HeadingFont', 'AppsLabelHeadingFont'), pick('HeadingWeight', 'AppsLabelHeadingWeight'), slide('TextSize', 'AppsLabelTextSize')]],
            ['AppsHeaderCorners', 'rounded_corner', [slide('CardCorners', 'AppsLabelCardCorners'), slide('ButtonCorners', 'AppsLabelButtonCorners'), slide('PanelCorners', 'AppsLabelPanelCorners')]],
            ['AppsHeaderCards', 'grid_view', [
                slide('CardSize', 'AppsLabelCardSize'), slide('GridAcross', 'AppsLabelGridAcross'), slide('CardGap', 'AppsLabelCardGap'), pick('CardOutline', 'AppsLabelCardOutline'), pick('CardShadow', 'AppsLabelCardShadow'),
                pick('TitlePlace', 'AppsLabelTitlePlace'), pick('TitleAlign', 'AppsLabelTitleAlign'), check('AppsLabelShowDetails', style.ShowDetails, value => set('ShowDetails', value), t.tr('AppsHelpShowDetails'))
            ]],
            ['AppsHeaderIndicators', 'check_circle', [
                pick('Progress', 'AppsLabelProgress'), thickness, pick('Watched', 'AppsLabelWatched'), check('AppsLabelShowCount', style.ShowCount, value => set('ShowCount', value)),
                pick('MarkPlace', 'AppsLabelMarkPlace'), slide('MarkSize', 'AppsLabelMarkSize'), check('AppsLabelOwnMarkColor', !!style.MarkColor, value => set('MarkColor', value ? o.color() : '')), markColor
            ]],
            ['AppsHeaderItemPage', 'wallpaper', [pick('ItemPage', 'AppsLabelItemPage'), pick('ButtonRows', 'AppsLabelButtonRows'), check('AppsLabelShowCast', style.ShowCast, value => set('ShowCast', value)), check('AppsLabelShowSimilar', style.ShowSimilar, value => set('ShowSimilar', value))]],
            ['AppsHeaderTabBar', 'tab', [pick('TabBar', 'AppsLabelTabBar'), pick('WideTabs', 'AppsLabelWideTabs'), pick('TabContent', 'AppsLabelTabContent'), pick('TabMark', 'AppsLabelTabMark')]],
            ['AppsHeaderPlayer', 'smart_display', [pick('PlayerBackground', 'AppsLabelPlayerBackground')]]
        ];
        handles.push(preset);
        element.appendChild(preset.element);
        parts.forEach(([title, icon, nodes]) => element.appendChild(createPart(t, title, icon, nodes)));
        settled();
    }

    draw();
    return {
        element,
        getValue: () => ({ ...style }),
        setValue: value => {
            style = styleOf(value);
            draw();
        },
        destroy
    };
}

// createAppPreview
// Builds the live preview: an app drawn from what is being edited, as a narrow or a wide screen.
//
// Inputs
// o [object]: t, the strings, address, the preview page's address, and read, a function that gives what to show as
// { app, screenId, blockId }, or nothing.
//
// Output
// [object]: { element, open, update, destroy }. open loads the page once, and update shows an edit soon after it.
export function createAppPreview(o) {
    const { t } = o;
    const frame = h('iframe', { title: t.tr('AppsHeaderLivePreview'), loading: 'lazy' });
    const holder = h('div', { class: 'necto-apps-screen' }, [frame]);
    const size = createSelectField({ label: t.tr('AppsLabelScreenSize'), options: [{ value: 'narrow', text: t.tr('AppsLabelNarrow') }, { value: 'wide', text: t.tr('AppsShapeWide') }], value: 'narrow' });
    const send = () => {
        const shown = frame.contentWindow && o.read();
        if (shown) frame.contentWindow.postMessage({ nectoApp: shown }, location.origin);
    };
    const fit = () => {
        const wide = size.input.value === 'wide';
        holder.classList.toggle('necto-apps-wide', wide);
        frame.style.transform = wide ? 'scale(' + holder.clientWidth / WIDE + ')' : '';
    };
    const onMessage = event => {
        if (event.origin === location.origin && event.source === frame.contentWindow && event.data?.nectoReady) send();
    };
    // The size of the preview is not a setting, so a page that watches its fields never sees it change.
    size.element.addEventListener('change', event => event.stopPropagation());
    size.input.addEventListener('change', fit);
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    watcher?.observe(holder);
    window.addEventListener('message', onMessage);
    return {
        element: h('div', {}, [size.element, holder]),
        open: () => { if (!frame.getAttribute('src')) frame.setAttribute('src', o.address); },
        update: debounce(send, 300),
        destroy: () => {
            watcher?.disconnect();
            window.removeEventListener('message', onMessage);
        }
    };
}
