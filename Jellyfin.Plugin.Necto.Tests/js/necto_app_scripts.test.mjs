// necto_app_scripts.test.mjs
// Every script a page loads parses, and what it takes from another script is there. A script that fails either leaves the page blank.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const folder = new URL('../../Jellyfin.Plugin.Necto/Web/', import.meta.url);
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
