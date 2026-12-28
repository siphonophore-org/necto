// necto_app_bookmarks.js
// The spots a listener marks in a book. They are kept on the device first, so one made away from the server is sent later.

import { HttpError, clock, go, h, icon, iconButton, newId, readJson, server, session, t } from './core.js?v={{VERSION}}';
import { TICKS } from './media.js?v={{VERSION}}';
import { fill } from './template.js?v={{VERSION}}';

const key = () => 'necto_apps_bookmarks_' + session.userId;
// The bookmarks by their ids, and what the server still has to hear about each: save or drop.
const read = () => ({ marks: {}, waiting: {}, ...readJson(key()) });
const write = kept => localStorage.setItem(key(), JSON.stringify(kept));

// bookmarksOf
// The bookmarks of a book on this device, in its order.
export const bookmarksOf = book => Object.values(read().marks).filter(mark => mark.BookId === book).sort((a, b) => a.Position - b.Position);

export const hasBookmarks = () => Object.keys(read().waiting).length > 0;

// syncBookmarks
// Sends what the server does not have, and then takes over everything it does.
export async function syncBookmarks() {
    for (const [id, what] of Object.entries(read().waiting)) {
        const mark = read().marks[id];
        try {
            if (what === 'drop' || !mark) await server.own('Necto/Books/Bookmarks/' + id, { method: 'DELETE' });
            else await server.own('Necto/Books/Bookmarks/' + id, { method: 'PUT', data: mark });
        } catch (error) {
            // A book that is gone takes its bookmarks with it.
            if (!(error instanceof HttpError) || error.status !== 404) throw error;
        }
        const kept = read();
        if (kept.waiting[id] === what) delete kept.waiting[id];
        write(kept);
    }
    const found = await server.own('Necto/Books/Bookmarks');
    const kept = read();
    const own = Object.keys(kept.waiting);
    const marks = Object.fromEntries(found.filter(mark => kept.waiting[mark.Id] !== 'drop').map(mark => [mark.Id, mark]));
    for (const id of own) if (kept.marks[id]) marks[id] = kept.marks[id];
    write({ marks, waiting: kept.waiting });
}

// saveBookmark
// Marks a spot in a book, or changes a mark.
//
// Inputs
// mark [object]: BookId, Position in ticks, Note, and Id for one that exists.
//
// Output
// [object]: The bookmark.
export function saveBookmark(mark) {
    const kept = read();
    const id = mark.Id || newId();
    kept.marks[id] = { At: new Date().toISOString(), Note: '', ...mark, Id: id };
    kept.waiting[id] = 'save';
    write(kept);
    syncBookmarks().catch(() => undefined);
    return kept.marks[id];
}

export function dropBookmark(id) {
    const kept = read();
    delete kept.marks[id];
    kept.waiting[id] = 'drop';
    write(kept);
    syncBookmarks().catch(() => undefined);
}

// readBookmarks
// Every bookmark with its book's title, the latest first.
export async function readBookmarks() {
    const [books] = await Promise.all([server.own('Necto/Books'), syncBookmarks()]);
    const titles = new Map(books.map(book => [book.Id, book.Title]));
    return Object.values(read().marks).filter(mark => titles.has(mark.BookId)).sort((a, b) => b.At.localeCompare(a.At)).map(mark => ({ ...mark, Title: titles.get(mark.BookId) }));
}

// bookmarkList
// Bookmarks under each other.
//
// Inputs
// marks [Array<object>]: The bookmarks.
// titled [boolean]: Whether each says which book it is in.
// changed [function]: Runs after one was deleted.
// select [function]: Takes the one that is tapped. Without it, its book opens there.
//
// Output
// [HTMLElement]: The list.
export function bookmarkList(marks, titled, changed, select = mark => go('#/book/' + mark.BookId)) {
    return h('div', { className: 'entries lines', role: 'list' }, marks.map(mark => h('div', { className: 'entry-row', role: 'listitem' },
        h('button', { type: 'button', className: 'open', onclick: () => select(mark) }, h('span', { className: 'emblem' }, icon('bookmark')),
            h('div', { className: 'text' }, h('b', {}, titled ? mark.Title : mark.Note || clock(mark.Position / TICKS)), h('span', { className: 'quiet small' }, [(titled || mark.Note) && clock(mark.Position / TICKS), titled && mark.Note, fill('{At|ago}', mark)].filter(Boolean).join(' · ')))),
        h('div', { className: 'row-tools' }, iconButton('trash', t('DeleteBookmark'), () => { dropBookmark(mark.Id); changed(); })))));
}
