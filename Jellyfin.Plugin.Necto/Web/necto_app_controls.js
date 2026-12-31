// necto_app_controls.js
// The buttons and sliders that both players and the reader share, and the list of their keys.

import { h, icon, iconButton, isStill, pop, saveSettings, settings, sheet, t } from './core.js?v={{VERSION}}';

// paintSlider
// Fills a slider up to its value.
export function paintSlider(slider) {
    slider.style.setProperty('--fill', (slider.max > 0 ? slider.value / slider.max * 100 : 0) + '%');
}

// swapIcon
// Gives a button another symbol and name, and leaves it alone when they are the ones it has.
export function swapIcon(button, name, label) {
    if (button.title === label) return;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.replaceChildren(icon(name));
    pop(button.firstChild);
}

// skipButton
// A round arrow with the seconds it skips inside it.
export function skipButton(name, label, seconds, onclick) {
    const button = iconButton(name, label, () => {
        onclick();
        if (!isStill()) button.querySelector('svg').animate([{ rotate: (name === 'back' ? -50 : 50) + 'deg' }, { rotate: '0deg' }], { duration: 350, easing: 'ease-out' });
    }, 'skip');
    button.append(h('small', { 'aria-hidden': 'true' }, String(seconds)));
    return button;
}

const POINTER_RESTS = 2500;

// loudness
// How loud this device plays, from 0 to 1.
export const loudness = () => settings().volume ?? 1;

// volumeOf
// The button that mutes what plays, and the slider beside it.
//
// Inputs
// media [HTMLMediaElement]: What plays.
//
// Output
// [object]: mute and slider, which follow the sound, and turnUp, which takes a step.
export function volumeOf(media) {
    const mute = iconButton('volume', t('Mute'), () => { media.muted = !media.muted; });
    const slider = h('input', { type: 'range', min: 0, max: 1, step: 0.05, className: 'volume', 'aria-label': t('Volume'), oninput: () => set(Number(slider.value)) });
    function set(volume) {
        saveSettings({ volume });
        media.muted = false;
        media.volume = volume;
    }
    function draw() {
        const level = media.muted ? 0 : loudness();
        swapIcon(mute, level ? 'volume' : 'muted', t(level ? 'Mute' : 'Unmute'));
        slider.value = level;
        paintSlider(slider);
    }
    media.addEventListener('volumechange', draw);
    draw();
    return { mute, slider, turnUp: by => set(Math.min(Math.max(loudness() + by, 0), 1)) };
}

// hidesPointer
// Hides the mouse once it rests, so it never lies over what is read. It shows again as it moves.
//
// Inputs
// target [EventTarget]: Where the mouse moves.
// element [HTMLElement]: What takes the pointer's look.
export function hidesPointer(target, element) {
    let resting = 0;
    target.addEventListener('pointermove', event => {
        if (event.pointerType !== 'mouse') return;
        element.classList.remove('resting');
        clearTimeout(resting);
        resting = setTimeout(() => element.classList.add('resting'), POINTER_RESTS);
    }, { passive: true });
}

// Whether the device has a mouse, and so most likely keys.
export const HAS_KEYS = matchMedia('(hover: hover) and (pointer: fine)').matches;

// keySheet
// Lists what the keys do.
//
// Inputs
// rows [Array<Array<string>>]: What happens, and then the keys that do it.
export function keySheet(rows) {
    sheet(t('Shortcuts'), () => h('dl', { className: 'fact-list keys' }, rows.map(([does, ...keys]) => h('div', {}, h('dt', {}, does), h('dd', {}, keys.map(key => h('kbd', {}, key)))))), true);
}
