// necto_app_view.js
// The part of the page a view is shown in, and what every view starts with.

import { goBack, h, iconButton, t } from './core.js?v={{VERSION}}';

export const view = document.getElementById('view');

// moving
// The change from one view to the next while it is shown, or null.
export let moving = null;
export function setMoving(next) {
    moving = next;
}

// still
// Waits until the page stands still, so what is under the fold never slows its opening.
export const still = () => moving?.finished.catch(() => undefined);

// top
// A view's title bar, with a way back unless it is a screen. The way back stays in reach while the view scrolls.
//
// Inputs
// title [string]: The view's title, or nothing.
// back [boolean]: Whether it has a way back.
// beside [HTMLElement]: What stands at its end, or nothing.
export function top(title, back, beside) {
    return h('header', { className: 'top' + (back ? ' pinned' : '') + (back && title ? ' solid' : '') },
        back && iconButton('left', t('Back'), goBack),
        h('h1', {}, title),
        beside);
}
