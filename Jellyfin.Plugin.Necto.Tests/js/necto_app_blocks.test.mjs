// necto_app_blocks.test.mjs
// Checks what the live blocks work out before they draw: the parts of a ring, the drives of a server, days, and order.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_' + file + '.js', import.meta.url), 'utf8');
const load = text => import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'));
// The page's own modules need a page, so only the parts that do not are loaded.
const alone = text => text.replace(/^import .*$/gm, '');
const template = alone(read('template')).replace(/^export /gm, '');
const { partsOf } = await load(alone(read('charts')));
const { daysUntil, drivesOf } = await load(alone(read('system')));
const { keysOf, sorted } = await load(template + alone(read('services')).replace(/^export (?!function (?:sorted|keysOf))/gm, '').replace(/^bus\..*$/gm, '').replace(/^const text = .*$/gm, ''));

const { stateOfAll } = await load(/export function stateOfAll[\s\S]*?\n\}/.exec(read('blocks'))[0]);

test('rows that share an id, or have none, each keep a name of their own', () => {
    const keys = keysOf([{ id: 1 }, { id: 1 }, { id: '' }, { id: '' }, {}, { id: 2 }]);
    assert.equal(new Set(keys).size, 6);
    // A row keeps its name when another one comes before it.
    assert.equal(keysOf([{ id: 3 }, { id: 2 }])[1], keys[5]);
});

test('a component is empty only when every piece in it is', () => {
    assert.equal(stateOfAll(['empty', 'empty']), 'empty');
    assert.equal(stateOfAll(['empty', 'shown']), 'shown');
    assert.equal(stateOfAll(['failed', 'empty']), 'failed');
    assert.equal(stateOfAll(['failed', 'waiting']), 'waiting');
});

test('a ring names its largest parts and puts the rest together', () => {
    const points = [1, 0, 9, 2, 3, 4, 5, 6].map(value => ({ label: String(value), value }));
    const parts = partsOf(points, 'Other');
    assert.equal(parts[0].label, '9');
    assert.equal(parts.at(-1).label, 'Other');
    assert.equal(parts.reduce((sum, part) => sum + part.value, 0), 30);
    assert.deepEqual(partsOf([{ label: 'a', value: 0 }], 'Other'), []);
});

test('libraries on one drive are one drive', () => {
    const folder = (DeviceId, Path) => ({ DeviceId, Path, FreeSpace: 10, UsedSpace: 30 });
    const drives = drivesOf({ ProgramDataFolder: folder('1', '/a'), Libraries: [{ Name: 'Films', Folders: [folder('2', '/f'), folder('2', '/g')] }, { Name: 'Shows', Folders: [folder('2', '/s')] }] });
    assert.deepEqual(drives.map(drive => drive.names), [['Films', 'Shows'], ['Jellyfin']]);
    assert.deepEqual(drivesOf(null), []);
});

test('days are counted by the calendar, not by hours', () => {
    assert.equal(daysUntil('2026-03-30', new Date(2026, 2, 28, 23, 59)), 2);
    assert.equal(daysUntil('2026-03-28', new Date(2026, 2, 28, 0, 1)), 0);
});

test('rows stand in the order of a number or a name', () => {
    const rows = [{ n: '10' }, { n: '9' }, { n: 'b' }, { n: 'a' }];
    assert.deepEqual(sorted(rows.slice(0, 2), { Sort: '{n}' }).map(row => row.n), ['9', '10']);
    assert.deepEqual(sorted(rows.slice(2), { Sort: '{n}', Descending: true }).map(row => row.n), ['b', 'a']);
    assert.equal(sorted(rows, {}), rows);
});
