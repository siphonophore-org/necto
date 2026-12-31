// necto_app_places.js
// Where the listener is in each audiobook. This device keeps the place at once, and the server gets it when it answers.

import { HttpError, readJson, server, session } from './core.js?v={{VERSION}}';
import { laterPlace } from './media.js?v={{VERSION}}';

const placesKey = () => 'necto_apps_places_' + session.userId;

// placeOf
// Picks the later of the server's place in a book and this device's own.
export function placeOf(id, server) {
    return laterPlace((readJson(placesKey()) || {})[id], server);
}

// keepPlace
// Keeps a place in this browser, and notes whether the server still has to get it.
export function keepPlace(id, place, waiting) {
    localStorage.setItem(placesKey(), JSON.stringify({ ...readJson(placesKey()), [id]: { ...place, waiting } }));
}

export const clearPlaces = () => localStorage.removeItem(placesKey());

// syncPlaces
// Sends every place the server does not have yet. It keeps the later one, so listening on another device is never undone.
export async function syncPlaces() {
    for (const [id, place] of Object.entries(readJson(placesKey()) || {})) {
        if (!place.waiting) continue;
        const { waiting, late, ...body } = place;
        try {
            const kept = await server.own('Necto/Books/' + id + '/Place', { method: 'PUT', data: body, params: late ? { late } : undefined, ...server.last });
            if ((readJson(placesKey()) || {})[id]?.At === place.At) keepPlace(id, kept, false);
        } catch (error) {
            if (error instanceof HttpError && error.status === 404) keepPlace(id, body, false);
            else {
                // Jellyfin heard nothing of this listening, so the server passes it on once it is back.
                if ((readJson(placesKey()) || {})[id]?.At === place.At) keepPlace(id, { ...body, late: true }, true);
                return;
            }
        }
    }
}

// hasPlaces
// Tells whether the server still has to get a place.
export const hasPlaces = () => Object.values(readJson(placesKey()) || {}).some(place => place.waiting);
