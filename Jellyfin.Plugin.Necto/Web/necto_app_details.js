// necto_app_details.js
// The page of one item, someone in a cast, or an audiobook: what it is, what can be done with it, and what is inside it.

import { PREVIEW, ROOT, HttpError, appear, go, h, icon, length, pop, progressBar, server, session, shown as present, t, tell, toast } from './core.js?v={{VERSION}}';
import { bookmarkList, bookmarksOf } from './bookmarks.js?v={{VERSION}}';
import { appButton, askDelete, filled, stackWhenTight } from './buttons.js?v={{VERSION}}';
import { coverOf, deleteDownload, download, filmJob, isRunning, isWaiting, openFiles, percentOf, readJob, resumeDownload, saved, withMark, workJob } from './downloads.js?v={{VERSION}}';
import { learnPosters } from './fade.js?v={{VERSION}}';
import { card, descriptionOf, failed, loading, personCard, placeIn, placeName, portrait, readBook, readItem, setOffline, settle, targetOf } from './items.js?v={{VERSION}}';
import { TICKS, bookItem, isFilm, isRead, musicWork, shuffled, startOf } from './media.js?v={{VERSION}}';
import { placeOf } from './places.js?v={{VERSION}}';
import { chapterList, has, isPlaying, markBook, playWork, queueWork } from './player.js?v={{VERSION}}';
import { art, frame, logoOf } from './poster.js?v={{VERSION}}';
import { IMAGES, authorsOf, backdropOf, blockOf, captionOf, fittedShape, imageOf, progressOf } from './query.js?v={{VERSION}}';
import { readBookNow } from './reader.js?v={{VERSION}}';
import { keepReader } from './shelf.js?v={{VERSION}}';
import { still, top, view } from './view.js?v={{VERSION}}';
import { jellyfinLink, playFilm, prepareFilm, readOwnFile } from './watch.js?v={{VERSION}}';

const MOST_PEOPLE = 24;
const HAS_SIMILAR = ['Movie', 'Series', 'MusicAlbum'];

// personView
// Someone in a cast: their picture, their life, and what they are in on this server.
export function personView(id) {
    const body = h('div', {}, loading());
    let drawn = false;
    async function refresh() {
        try {
            const [person, films] = await Promise.all([server.item(id), server.items({ personIds: [id], recursive: true, includeItemTypes: ['Movie', 'Series', 'Book'], sortBy: ['PremiereDate', 'SortName'], sortOrder: ['Descending'], fields: ['PrimaryImageAspectRatio'], enableImageTypes: IMAGES, limit: 200 })]);
            const day = date => new Date(date).toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
            const dates = [person.PremiereDate && t('Born', day(person.PremiereDate)), person.EndDate && t('Died', day(person.EndDate)), person.ProductionLocations?.[0]].filter(Boolean);
            learnPosters(films.Items);
            body.replaceChildren(...present([
                h('div', { className: 'about someone' }, portrait({ Id: person.Id, Name: person.Name, PrimaryImageTag: person.ImageTags?.Primary }), h('div', { className: 'facts' }, h('h1', {}, person.Name), dates.map(line => h('p', { className: 'quiet small' }, line))),
                    person.Overview && descriptionOf(person.Overview)),
                films.Items.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('AppearsIn'))), h('div', { className: 'grid poster' }, films.Items.map(film => card(film, 'poster', true))))]));
            if (!drawn) appear(body);
            drawn = true;
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!drawn) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element: h('div', { className: 'page' }, top('', true), body), refresh };
}

// itemView
// One item: its images, facts, what is inside it, and what it can do here. A download opens without the server.
export function itemView(id) {
    const body = h('div', {}, loading());
    const element = h('div', { className: 'page' }, top('', true), body);
    const more = h('div', {});
    let update = () => undefined;
    let drawn = false;
    function draw(item, found) {
        const first = !drawn;
        drawn = true;
        const actions = stackWhenTight(h('div', { className: 'actions' }));
        const inside = h('section', { className: 'block', hidden: true });
        const target = targetOf(item, found);
        const marks = marksOf(item, server.setFavorite, server.setPlayed);
        update = () => {
            settle(actions, [playButtons(item, target), downloadButtons(item, target, found), marks].flat(2));
            fillInside(item, found, inside, target);
        };
        update();
        body.replaceChildren(...present([...itemParts(item, actions), inside, more]));
        if (first) appear(body);
    }
    // drawMore
    // The cast and what is like the item, which only the server knows.
    async function drawMore(item) {
        await still();
        const shows = document.documentElement.dataset;
        const people = shows.showCast === 'false' ? [] : (item.People || []).slice(0, MOST_PEOPLE);
        const cast = people.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t(isRead(item) ? 'Authors' : 'Cast'))), h('div', { className: 'row people' }, people.map(personCard)));
        const similar = h('section', { className: 'block', hidden: true });
        more.replaceChildren(...present([cast, similar]));
        if (shows.showSimilar === 'false' || !HAS_SIMILAR.includes(item.Type)) return;
        const found = await server.similar(item.Id, 12).catch(() => []);
        if (!found.length) return;
        const shape = item.Type === 'MusicAlbum' ? 'square' : 'poster';
        learnPosters(found);
        similar.replaceChildren(h('div', { className: 'head' }, h('h2', {}, t('Similar'))), h('div', { className: 'row ' + shape }, found.map(other => card(other, shape, true))));
        similar.hidden = false;
        appear(similar);
    }
    async function refresh() {
        const record = saved.get(id);
        if (record?.complete) {
            await openFiles(id);
            if (!drawn) draw(withMark(record.item), null);
        }
        try {
            const { item, found } = await readItem(id);
            if (item.Type === 'AudioBook') {
                if (history.state?.inside) sessionStorage.setItem('necto_apps_inside', '1');
                location.replace('#/book/' + id);
                return;
            }
            if (item.Type === 'Person') {
                location.replace('#/person/' + id);
                return;
            }
            draw(withMark(item), found);
            drawMore(item);
            if (isFilm(item) && item.PartCount !== undefined) prepareFilm(withMark(item)).catch(() => undefined);
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!drawn) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element, refresh, update: () => update() };
}

// itemParts
// An item's image, title, facts, buttons, and description.
function itemParts(item, actions) {
    const [title, line] = item.Type === 'Episode' || item.Type === 'Season' ? [item.Name, item.SeriesName] : captionOf(item);
    const writers = isRead(item) ? authorsOf(item) : [];
    const wide = ['Episode', 'Video', 'MusicVideo'].includes(item.Type);
    const shape = wide ? 'wide' : ['MusicAlbum', 'Audio', 'Playlist'].includes(item.Type) ? 'square' : 'poster';
    const facts = [placeName(item), item.Type !== 'Episode' && line !== String(item.ProductionYear) && item.ProductionYear, item.RunTimeTicks && !item.IsFolder && !isRead(item) && length(item.RunTimeTicks / TICKS), item.OfficialRating, item.CommunityRating && '★ ' + item.CommunityRating.toFixed(1)].filter(Boolean);
    const named = writers.length ? h('p', {}, writers.flatMap((person, i) => [i > 0 && ', ', h('a', { href: '#/person/' + person.Id }, person.Name)])) : line && h('p', {}, line);
    const lines = [named, h('p', { className: 'quiet small' }, facts.join(' · ')), item.Genres?.length > 0 && h('p', { className: 'quiet small' }, item.Genres.join(', '))];
    return about(item, shape, title, lines, actions, item.Overview);
}

// about
// The head of an item's page, in the layout the style gives it.
//
// Inputs
// item [object]: The item.
// shape [string]: The shape of its image.
// title [string]: Its title.
// lines [Array<HTMLElement>]: What stands under the title.
// actions [HTMLElement]: Its buttons.
// overview [string]: Its description, or nothing.
//
// Output
// [Array<HTMLElement>]: What the page starts with.
function about(item, shape, title, lines, actions, overview) {
    const text = overview && descriptionOf(overview);
    if (document.documentElement.dataset.itemPage?.startsWith('Cinematic')) return [cinema(item, shape, title, lines, actions, text)];
    const backdrop = backdropOf(item) && frame(h('div', { className: 'backdrop' }), item, ROOT + backdropOf(item), { loading: 'eager', colors: false });
    return [backdrop, h('div', { className: 'about' }, art(item, shape), h('div', { className: 'facts' }, h('h1', {}, title), lines), actions, text)];
}

// cinema
// The cinematic head: the artwork across the top, fading into the page under the title. An item without a picture
// behind it, such as a book, fills the top with its cover, and has the cover beside the title on a wide screen. The
// layouts with a poster stand it over the artwork, or over nothing but its colors.
function cinema(item, shape, title, lines, actions, text) {
    const cover = coverOf(item.Id);
    const own = imageOf(item, shape, shape === 'wide' ? 1920 : 1000);
    const colors = document.documentElement.dataset.itemPage === 'CinematicColors';
    const scene = !colors && (shape === 'wide' ? own : backdropOf(item));
    // A wide image is already the artwork, so it is not shown twice.
    const posed = colors || (document.documentElement.dataset.itemPage === 'CinematicPoster' && shape !== 'wide');
    const sources = colors ? [] : scene ? [ROOT + scene, cover] : [cover, own && ROOT + own];
    const heard = progressOf(item);
    const logo = document.documentElement.dataset.tone !== 'light' && logoOf(item, title);
    const element = h('div', { className: 'cinema ' + (scene ? 'scene' : 'cover') + (posed ? ' posed' : '') + (colors ? ' colors' : '') },
        // The top takes the shape of a cover, so it shows whole on a phone.
        frame(h('div', { className: 'hero' }), item, sources, { loading: 'eager', onShape: shape => !scene && element.style.setProperty('--own', shape) }),
        (posed || !scene) && art(item, shape),
        h('div', { className: 'words' },
            h('div', { className: 'facts' }, h('h1', {}, logo || title), lines),
            heard > 0 && h('div', { className: 'heard' }, progressBar(heard)),
            actions, text));
    if (item.PrimaryImageAspectRatio) element.style.setProperty('--own', item.PrimaryImageAspectRatio);
    return element;
}

// playButtons
// The buttons on an item's page, in the order the app keeps them.
function playButtons(item, target) {
    if (!target) return item.IsFolder ? null : jellyfinLink(item);
    if (target.film) {
        const film = withMark(target.film);
        const at = startOf(film);
        const label = t(at > 0 ? 'Resume' : 'Play') + (target.named && placeName(film) ? ' ' + placeName(film) : '');
        const play = appButton('Play', 'play', label, () => playFilm(film, at, [...target.queue]));
        return [
            at > 0 ? filled(play, progressOf(film)) : play,
            at > 0 && appButton('StartOver', 'replay', t('StartOver'), () => playFilm(film, 0, [...target.queue]))
        ];
    }
    if (target.book) {
        const { UserData } = withMark(item);
        const going = !UserData?.Played && UserData?.PlaybackPositionTicks > 0;
        const read = appButton('Play', 'book', t(going ? 'Resume' : 'Read'), () => readBookNow(item.Id));
        return [
            going ? filled(read, progressOf(withMark(item))) : read,
            going && appButton('StartOver', 'replay', t('StartOver'), () => readBookNow(item.Id, true))
        ];
    }
    const { work, songs } = target;
    return [
        appButton('Play', 'play', t('Play'), () => { playWork(work, isPlaying(work.id) ? undefined : 0); go('#/player'); }),
        songs?.length > 1 && appButton('Shuffle', 'shuffle', t('Shuffle'), () => { playWork(musicWork(item, shuffled(songs), work.image), 0); go('#/player'); }),
        queueButton(work)
    ];
}

// queueButton
// Puts a book or an album after the one that plays. Nothing plays before it when there is none, or when this is it.
function queueButton(work) {
    return isPlaying() && !isPlaying(work.id) && has('Queue') && appButton('Queue', 'queue', t('AddToQueue'), () => queueWork(work));
}

// downloadButtons
// Starts, follows, or deletes the download of a film, an album, a book, or a season's episodes.
function downloadButtons(item, target, found) {
    const record = saved.get(item.Id);
    if (isRunning(item.Id) || isWaiting(item.Id)) {
        // How far it is shows whatever the look.
        const progress = appButton('Download', 'download', isRunning(item.Id) ? t('Downloading', percentOf(record)) : t('DownloadWaiting'), null, 'text', (isRunning(item.Id) ? percentOf(record) : 0) + '%');
        progress.classList.add('count');
        progress.disabled = true;
        return progress;
    }
    if (record) {
        return [
            !record.complete && appButton('Download', 'download', t('ResumeDownload'), () => resumeDownload(item.Id), 'both'),
            appButton('Download', 'trash', t('DeleteDownload'), () => askDelete(record, deleteDownload))
        ];
    }
    if (!session.canDownload || !target) return null;
    const button = onclick => appButton('Download', 'download', t('Download'), PREVIEW ? () => toast(t('DownloadInPreview')) : onclick);
    if (target.work) {
        return button(() => {
            download([workJob(target.work, item)]);
            toast(t('KeepOpen'));
        });
    }
    if (target.book) {
        return button(() => {
            download([readJob(item, imageOf(item, 'poster'))]);
            keepReader();
            toast(t('KeepOpen'));
        });
    }
    if (item.Type === 'Season') {
        const episodes = found.filter(i => isFilm(i) && !saved.has(i.Id) && !isWaiting(i.Id));
        return episodes.length ? button(() => downloadFilms(episodes)) : null;
    }
    // A film in several files would be kept without its later parts.
    return isFilm(item) && !(item.PartCount > 1) ? button(() => downloadFilms([item])) : null;
}

// downloadFilms
// Puts films in line, and says when one of them is converted first.
async function downloadFilms(films) {
    const jobs = [];
    for (const film of films) {
        try {
            const [item, { source }] = await Promise.all([server.item(film.Id), readOwnFile(film)]);
            jobs.push(filmJob(item, source, imageOf(item, 'wide')));
        } catch {
            toast(t('LoadFailed'));
            return;
        }
    }
    download(jobs);
    const other = jobs.find(job => !job.plays);
    toast(other ? t('Converts', other.item.Name) : t('KeepOpen'));
}

// mark
// A button that turns one of the viewer's marks on an item on or off.
function mark(item, kind, set, on, name, label) {
    const button = appButton(kind, name(on), label(on), async () => {
        button.disabled = true;
        try {
            await set(item.Id, !on);
            on = !on;
            draw();
            // A view that drew itself again has a new button in its place.
            pop(view.querySelector('.toggle[data-mark="' + kind + '"] svg'));
            tell('marked');
        } catch {
            if (session) toast(t('SaveFailed'));
        }
        button.disabled = false;
    });
    button.classList.add('toggle');
    button.dataset.mark = kind;
    function draw() {
        button.classList.toggle('on', !!on);
        button.title = label(on);
        button.setAttribute('aria-label', label(on));
        button.replaceChildren(icon(name(on)), h('span', {}, label(on)));
    }
    draw();
    return button;
}

// marksOf
// The buttons that make an item a favorite and mark it as played.
//
// Inputs
// item [object]: The item.
// setFavorite [function]: Saves whether it is a favorite, from its id and the new answer.
// setPlayed [function]: Saves whether it was played, in the same way.
//
// Output
// [Array<HTMLElement>]: The buttons.
function marksOf(item, setFavorite, setPlayed) {
    return [
        mark(item, 'Favorite', setFavorite, item.UserData?.IsFavorite, on => on ? 'favorite' : 'heart', on => t(on ? 'RemoveFavorite' : 'AddFavorite')),
        mark(item, 'Played', setPlayed, item.UserData?.Played, () => 'done', on => t(on ? 'MarkUnplayed' : 'MarkPlayed'))
    ];
}

// fillInside
// Shows what is inside an item: songs as a list that plays from the one tapped, and everything else as cards.
function fillInside(item, found, section, target) {
    if (target?.work) {
        section.hidden = target.work.parts.length < 2;
        settle(section, chapterList(target.work, at => { playWork(target.work, at); go('#/player'); }));
        return;
    }
    // The cards never change with what plays, so they are drawn once.
    if (!found?.length || section.childElementCount) return;
    section.hidden = false;
    const shape = item.Type === 'Season' ? 'wide' : 'poster';
    section.replaceChildren(h('div', { className: 'grid ' + shape }, found.map(i => card(item.Type === 'Season' ? { ...i, SeriesName: null } : i, shape, true))));
}

// bookView
// One audiobook, with the listener's place and marks, its chapters, and its download.
export function bookView(id) {
    const body = h('div', {}, loading());
    const more = h('div', {});
    const element = h('div', { className: 'page' }, top('', true), body, more);
    let work = null;
    // drawMore
    // The other books of the same author.
    async function drawMore() {
        if (!work.line || document.documentElement.dataset.showSimilar === 'false') return;
        const books = await server.own('Necto/Books').catch(() => []);
        await still();
        const others = books.filter(book => book.Author === work.line && book.Id !== work.id).map(book => bookItem({ ...book, Place: placeOf(book.Id, book.Place) }));
        if (!others.length) return;
        const shape = fittedShape(blockOf({ ItemTypes: ['AudioBook'] }), others);
        more.replaceChildren(h('section', { className: 'block' }, h('a', { className: 'head', href: '#/author/' + encodeURIComponent(work.line) }, h('h2', {}, t('MoreBy', work.line)), icon('right')),
            h('div', { className: 'row ' + shape }, others.slice(0, 20).map(book => card(book, shape, true)))));
    }
    async function setFavorite(book, on) {
        await server.own('Necto/Books/' + book + '/Favorite', { method: on ? 'PUT' : 'DELETE' });
        work.item = { ...work.item, UserData: { ...work.item.UserData, IsFavorite: on } };
        update();
    }
    async function setPlayed(book, on) {
        work.place = await markBook(book, on);
        update();
    }
    function update() {
        if (!work) return;
        const place = placeOf(work.id, work.place);
        const own = isPlaying(work.id);
        const at = placeIn(work);
        const marks = bookmarksOf(work.id);
        const whole = work.ticks / TICKS;
        const item = { ...work.item, UserData: { ...work.item.UserData, Played: !own && !!place?.Finished, PlayedPercentage: at / whole * 100 } };
        const listen = to => {
            playWork(work, to);
            go('#/player');
        };
        const play = appButton('Play', 'play', t(at > 0 ? 'Resume' : 'Play'), () => listen(isPlaying(work.id) ? undefined : placeIn(work)));
        settle(body, [
            ...about(item, 'square', work.title, [
                work.line && h('p', {}, h('a', { href: '#/author/' + encodeURIComponent(work.line) }, work.line)), work.narrator && h('p', { className: 'quiet' }, t('ReadBy', work.narrator)),
                h('p', { className: 'quiet small' }, [work.year, length(whole), item.UserData.Played ? t('Finished') : at > 0 && t('Left', length(whole - at))].filter(Boolean).join(' · '))],
                stackWhenTight(h('div', { className: 'actions' },
                    at > 0 ? filled(play, at / whole) : play,
                    at > 0 && appButton('StartOver', 'replay', t('StartOver'), () => listen(0)),
                    queueButton(work),
                    downloadButtons({ ...work.item, Id: work.id }, { work }),
                    marksOf(item, setFavorite, setPlayed))), work.overview),
            marks.length > 0 && h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('Bookmarks'))), bookmarkList(marks, false, update, mark => listen(mark.Position / TICKS))),
            h('section', { className: 'block' }, h('div', { className: 'head' }, h('h2', {}, t('Chapters'))), chapterList(work, listen, at || null))]);
    }
    async function refresh() {
        const record = saved.get(id);
        if (record?.complete) {
            await openFiles(id);
            work ??= { ...record.work, item: record.item };
            update();
        }
        try {
            const first = !work;
            work = await readBook(id);
            await openFiles(work.id);
            update();
            if (first) appear(body);
            drawMore();
        } catch (error) {
            if (!session) return;
            if (!(error instanceof HttpError)) setOffline(true);
            if (!work) body.replaceChildren(failed(error, refresh));
        }
    }
    return { element, refresh, update };
}
