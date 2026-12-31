// necto_app_scripts.test.mjs
// Every script a page loads parses, and what it takes from another script is there. A script that fails either leaves the page blank.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const folder = new URL('../../Jellyfin.Plugin.Necto/Web/', import.meta.url);
// What scripts/bundle.sh makes from Client/ and its packages.
const BUNDLES = ['server', 'engine', 'pdf', 'pdfworker', 'unpack'].map(name => 'necto_app_' + name + '.js');
const read = name => readFileSync(new URL(name, folder), 'utf8');

for (const name of readdirSync(folder).filter(n => /^necto_apps?(_.+)?\.js$/.test(n))) {
    test(name + ' parses', () => {
        const { status, stderr } = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: read(name), encoding: 'utf8' });
        assert.equal(status, 0, stderr);
    });

    test(name + ' only imports what the other script exports', () => {
        for (const [, names, from] of read(name).matchAll(/import \{([^}]+)\} from '\.\/(?:configurationpage\?name=)?(\w+)\.js/g)) {
            const other = read((from.startsWith('necto_') ? from : 'necto_app_' + from) + '.js');
            const listed = [...other.matchAll(/export ?\{([^}]+)\}/g)].flatMap(m => m[1].split(',').map(n => n.trim().split(' as ').at(-1)));
            for (const wanted of names.split(',').map(n => n.trim().split(' as ')[0]).filter(Boolean)) {
                assert.ok(listed.includes(wanted) || new RegExp('export (async )?(function|const|let|class) ' + wanted + '\\b').test(other), wanted + ' from ' + from);
            }
        }
    });
}

test('every script the page needs is linked by it, so the worker keeps it for a start without the server', () => {
    const linked = [...read('necto_app_page.html').matchAll(/href="(\w+\.js)\?v=/g)].map(m => m[1]).sort();
    const own = readdirSync(folder).filter(n => /^necto_app_\w+\.js$/.test(n)).map(n => n.slice(10)).filter(n => !['page.js', 'worker.js', 'engine.js', 'pdf.js', 'pdfworker.js', 'unpack.js'].includes(n)).sort();
    assert.deepEqual(linked, own);
});

test('every picture of an item goes through the shared frame', () => {
    // The fit script changes the pictures inside a book, which belong to no item.
    for (const name of readdirSync(folder).filter(n => /^necto_app_\w+\.js$/.test(n) && !['necto_app_poster.js', 'necto_app_fit.js'].includes(n) && !BUNDLES.includes(n))) {
        const found = read(name).match(/h\('img'|<img|createElement\('img'|new Image\(|backgroundImage|(?<!function )\bfillFrame\(/);
        assert.equal(found?.[0], undefined, name + ' draws a picture of its own. Use frame or art from necto_app_poster.js.');
    }
    assert.equal(read('necto_app_page.css').match(/object-fit: cover/g).length, 1, 'only .picture fills a frame');
});

test('a button with a look of its own takes it everywhere', () => {
    const model = read('necto_apps_model.js').match(/export const BUTTONS = \{([^}]+)\}/)[1];
    const scripts = readdirSync(folder).filter(n => /^necto_app_\w+\.js$/.test(n) && !BUNDLES.includes(n)).map(read).join('');
    for (const [, kind] of model.matchAll(/(\w+):/g)) assert.ok(scripts.includes("appButton('" + kind + "'") || ['Favorite', 'Played'].includes(kind), kind);
    assert.doesNotMatch(scripts, /className: 'button[^']*' ?[^}]*\}, (?:icon\('\w+'\), )?(?:h\('span', \{\}, )?t\('(?:Play|Resume|Details|Another|OpenInJellyfin)'\)/);
});

test('only the view scrolls, so the tab bar and the mini player cannot drift', () => {
    const css = read('necto_app_page.css');
    assert.match(css, /\nbody \{\s+position: fixed;\s+inset: 0 0 var\(--low\);/);
    for (const bar of ['#tabs', '#mini', '#toast']) assert.ok(css.includes('\n' + bar + ' { position: absolute;'), bar + ' is placed in the page');
    for (const name of ['page', 'items', 'blocks', 'player', 'core']) assert.doesNotMatch(read('necto_app_' + name + '.js'), /\bscrollY\b|(?<![.\w])scrollTo\(/, name + ' scrolls the page, not the view');
});

test('a wide screen gives the tabs the edge the style picks, and a view keeps clear of it', () => {
    const css = read('necto_app_page.css');
    const room = /@media \(min-width: 48rem\) \{\n( {4}:root[^@]+?)\n\}/.exec(css)[1];
    for (const [place, edge] of [['Rail', '--rail'], ['Sidebar', '--rail'], ['Top', '--bar']]) assert.match(room, new RegExp(`:root\\[data-wide-tabs="${place}"\\]:has\\(#tabs:not\\(\\[hidden\\]\\)\\) \\{ ${edge}: `), place);
    assert.match(room, /:root:not\(\[data-wide-tabs="Bottom"\]\):has\(#tabs:not\(\[hidden\]\)\) \{ --tabs: 0rem; \}/);
    assert.match(css, /--head: calc\(env\(safe-area-inset-top\) \+ var\(--bar\)\);/);
    for (const part of ['.page', '.top.pinned', '.letters']) assert.ok(css.split('\n').some(line => line.startsWith(part + ' {') && line.includes('var(--head)')), part + ' keeps clear of the tabs');
    const wide = css.replace(/^( *)@media \(min-width: 48rem\) \{[\s\S]*?\n\1\}/gm, '');
    assert.doesNotMatch(wide, /data-wide-tabs/, 'a narrow screen keeps the tabs at the bottom');
});

test('in a menu, the tabs open from a button that shows only with them', () => {
    const css = read('necto_app_page.css');
    const script = read('necto_app_page.js');
    assert.match(read('necto_app_page.html'), /<nav id="tabs" hidden><\/nav>\s+<!--[^>]+-->\s+<button id="screens" type="button" popovertarget="tabs">/);
    assert.ok(css.includes('\n#screens { display: none; }'));
    assert.ok(css.includes('[data-wide-tabs="Menu"] #tabs:not([hidden]) + #screens { position: absolute;'));
    assert.ok(css.includes('[data-wide-tabs="Menu"] #tabs:not(:popover-open) { display: none; }'));
    assert.match(script, /tabs\.popover = document\.documentElement\.dataset\.wideTabs === 'Menu' \? 'auto' : null;/);
    assert.match(script, /if \(tabs\.popover\) tabs\.hidePopover\(\);/);
});

test('an app on an iPhone home screen reaches the bottom of the screen', () => {
    const css = read('necto_app_page.css');
    assert.match(css, /@media \(display-mode: standalone\) \{\s+:root \{ --screen: 100lvh; --low: calc\(100% - 100lvh\); \}/);
    assert.match(css, /\nhtml \{ height: var\(--screen\);/);
    assert.deepEqual(css.match(/[^\n]*\b100dvh\b[^\n]*/g).map(line => line.trim()), ['--screen: 100dvh;']);
    for (const part of ['dialog', 'dialog::backdrop']) assert.ok(css.includes('\n' + part + ' { bottom: var(--low);'), part + ' ends at the bottom of the screen');
    assert.doesNotMatch(css, /position: fixed; inset: 0;/);
});
