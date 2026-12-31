// necto_app_splash.js
// Shows the app's icon over the page while it opens or comes back, so nothing is seen loading.

import { PREVIEW, isStill } from './core.js?v={{VERSION}}';

// How long the icon shows at least, so its movement is never cut short, and at most, so a slow server never keeps it up.
const LEAST = { open: 900, back: 600 };
const MOST = { open: 3000, back: 1500 };
const LEAVES = 380;

const element = document.getElementById('splash');
const pause = time => new Promise(resolve => { setTimeout(resolve, time); });
// Counts what the splash was asked to do, so only the last wish is followed.
let asked = 0;
let raised = true;

// raiseSplash
// Covers the page as the app is put away, so a phone's own picture of the app shows the icon too.
export function raiseSplash() {
    // A window among others on a computer is looked away from all the time.
    if (PREVIEW || !matchMedia('(pointer: coarse), (display-mode: standalone)').matches) return;
    asked++;
    raised = true;
    element.className = 'still';
    element.hidden = false;
    // It lies over an open sheet too.
    element.popover = 'manual';
    element.showPopover?.();
}

// lowerSplash
// Uncovers the page once it is ready.
//
// Inputs
// ready [Promise]: Settles when there is something to see.
// kind [string]: open for a page that starts, or back for an app that was put away.
//
// Output
// [Promise]: Settles once the page shows.
export async function lowerSplash(ready, kind) {
    if (!raised) return;
    const mine = ++asked;
    if (!PREVIEW) {
        element.className = kind;
        const least = isStill() ? 0 : kind === 'open' ? LEAST.open - performance.now() : LEAST.back;
        await Promise.all([pause(Math.max(least, 0)), Promise.race([Promise.resolve(ready).catch(() => undefined), pause(MOST[kind])])]);
        if (mine !== asked) return;
        element.className = 'leaving';
        await pause(isStill() ? 0 : LEAVES);
        if (mine !== asked) return;
    }
    raised = false;
    element.hidden = true;
    if (element.popover) element.hidePopover?.();
}
