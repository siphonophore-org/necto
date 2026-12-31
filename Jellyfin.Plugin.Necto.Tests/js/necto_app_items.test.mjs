// necto_app_items.test.mjs
// Checks that a part of a page that is drawn again keeps the buttons that were on it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../../Jellyfin.Plugin.Necto/Web/necto_app_items.js', import.meta.url), 'utf8');
const settle = /const settled = [\s\S]*?\nexport (function settle[\s\S]*?\n})/.exec(text);

// Part
// An element with only what settling needs. Like in a page, a child that is put in one element leaves the one it was in.
class Part {
    constructor(name) {
        this.name = name;
        this.childNodes = [];
    }

    get outerHTML() { return '<' + this.name + '>' + this.childNodes.map(child => child.outerHTML).join('') + '</' + this.name + '>'; }
    get innerHTML() { return this.childNodes.map(child => child.outerHTML).join(''); }

    replaceChildren(...children) {
        this.childNodes.forEach(child => { child.parent = null; });
        this.childNodes = [];
        children.forEach(child => {
            if (child.parent) child.parent.childNodes = child.parent.childNodes.filter(other => other !== child);
            child.parent = this;
            this.childNodes.push(child);
        });
    }
}

const h = (name, props, children) => {
    const made = new Part(name);
    made.replaceChildren(...[children].flat(Infinity).filter(Boolean));
    return made;
};
const fill = new Function('h', 'const settled = new WeakMap();\n' + settle[1] + '\nreturn settle;')(h);
const names = host => host.childNodes.map(child => child.name);

test('buttons that are used again stay when nothing changed', () => {
    const host = new Part('div');
    const marks = [new Part('favorite'), new Part('played')];
    for (let i = 0; i < 3; i++) {
        fill(host, [new Part('read'), null, marks]);
        assert.deepEqual(names(host), ['read', 'favorite', 'played']);
    }
    assert.equal(host.childNodes[1], marks[0]);
});

test('a button is not replaced when nothing changed, and is when something did', () => {
    const host = new Part('div');
    fill(host, [new Part('read')]);
    const [first] = host.childNodes;
    fill(host, [new Part('read')]);
    assert.equal(host.childNodes[0], first);
    fill(host, [new Part('resume')]);
    assert.deepEqual(names(host), ['resume']);
});
