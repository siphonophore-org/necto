// necto_app_report.js
// Tells the phone's own controls and Jellyfin what plays, for both players.

import { server } from './core.js?v={{VERSION}}';
import { artworkOf } from './poster.js?v={{VERSION}}';

// send
// Tells Jellyfin what is playing, so its dashboard and other apps follow along. One is told after the other, since a
// place that arrives after the end would have Jellyfin count on. A page that closes cannot wait for its turn.
//
// Inputs
// kind [string]: Started, Progress, or Stopped.
// body [object]: What plays and where.
// closing [boolean]: Whether the page may be gone in a moment.
//
// Output
// [Promise]: Settles once the server answered.
export function send(kind, body, closing = false) {
    const to = server;
    if (!to) return Promise.reject(new Error('No session'));
    const tellIt = () => ({ Started: to.started, Progress: to.progress, Stopped: to.stopped })[kind]({ CanSeek: true, ...line.body });
    // Of the places that wait their turn, only the last one matters.
    if (kind === 'Progress' && waiting && !closing) {
        waiting.body = body;
        return waiting.told;
    }
    const line = { body };
    if (closing && waiting) waiting.dropped = true;
    waiting = kind === 'Progress' && !closing ? line : null;
    line.told = closing ? tellIt() : lastTold.then(() => {
        if (waiting === line) waiting = null;
        if (line.dropped) throw new Error('Told already');
        return tellIt();
    });
    lastTold = Promise.allSettled([lastTold, line.told]);
    return line.told;
}
let waiting = null;
let lastTold = Promise.resolve();

// allTold
// Waits until the server heard everything about what played.
export const allTold = () => lastTold;

let artwork = {};
export const forgetArtwork = () => { artwork = {}; };

// announce
// Gives the lock screen what plays and its cover, which follows once it is ready.
export function announce(details, source) {
    const show = () => { navigator.mediaSession.metadata = new MediaMetadata({ ...details, artwork: artwork.address ? [{ src: artwork.address }] : [] }); };
    if (artwork.source !== source) {
        artwork = { source };
        const mine = artwork;
        if (source) artworkOf(source).then(address => { mine.address = address; if (artwork === mine) mine.show(); });
    }
    artwork.show = show;
    show();
}

// The phone's own controls, with nothing for them to do.
export const NO_CONTROLS = { play: null, pause: null, seekbackward: null, seekforward: null, seekto: null, previoustrack: null, nexttrack: null };

// setHandlers
// Connects the phone's own controls.
export function setHandlers(handlers) {
    for (const [action, handler] of Object.entries(handlers)) {
        try {
            navigator.mediaSession?.setActionHandler(action, handler);
        } catch {
            // The browser does not know this action.
        }
    }
}
