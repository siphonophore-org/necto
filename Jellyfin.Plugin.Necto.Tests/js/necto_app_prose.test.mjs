// necto_app_prose.test.mjs
// Checks how a description in HTML, markdown, or plain text is read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainOf, proseOf } from '../../Jellyfin.Plugin.Necto/Web/necto_app_prose.js';

// sketch
// Writes blocks in short, so a test reads at a glance.
const sketch = (source, decode) => {
    const run = r => (r.br ? '/' : (r.strong ? 'b:' : '') + (r.em ? 'i:' : '') + (r.code ? 'c:' : '') + (r.href ? 'a(' + r.href + '):' : '') + r.text);
    const line = runs => runs.map(run).join('|');
    return proseOf(source, decode).map(b => b.type + ' ' + (b.items ? b.items.map(line).join(' ; ') : b.runs ? line(b.runs) : '')).map(s => s.trim());
};

test('the HTML a book store writes becomes headings, paragraphs, and lists', () => {
    const source = '<div><h3>Review</h3><p>Readers  beware.\nThe <em>end</em> is <strong>here <em>now</em></strong>. </p><p><strong>Begin</strong>  </p><p>Hardcover <br>Paperback</p><ul><li>     A first trip.    </li> <li>\n  The hat.  </li></ul></div>';
    assert.deepEqual(sketch(source), ['h Review', 'p Readers beware. The |i:end| is |b:here |b:i:now|.', 'p b:Begin', 'p Hardcover|/|Paperback', 'ul A first trip. ; The hat.']);
});

test('markdown becomes the same', () => {
    assert.deepEqual(sketch('# Review\n\nThe *end* is **here** and ***now***.\nNext line.\n\n- One\n- Two **b**\n\n1. First\n2. Second\n\n> Said\n\n---\nLast'),
        ['h Review', 'p The |i:end| is |b:here| and |b:i:now|.|/|Next line.', 'ul One ; Two |b:b', 'ol First ; Second', 'quote Said', 'hr', 'p Last']);
    assert.deepEqual(sketch('See [the site](https://example.com/a_(b)) and <https://example.com> ![cover](x.png)`code` \\*as is\\*'),
        ['p See |a(https://example.com/a_(b)):the site| and |a(https://example.com):https://example.com| |c:code| |*|as is|*']);
});

test('plain text keeps its lines, and marks that are its own', () => {
    assert.deepEqual(sketch('One.\nTwo.\n\nThree.'), ['p One.|/|Two.', 'p Three.']);
    for (const own of ['M*A*S*H is a show', 'a snake_case_name', '2 * 3 * 4', 'f**k and s**t', 'I <3 you', 'Tom & Jerry', 'x < y > z', 'The <Unknown> one', '#1 bestseller', '- One newspaper', '1984. A year.']) assert.deepEqual(sketch(own), ['p ' + own]);
    assert.deepEqual(proseOf(''), []);
    assert.deepEqual(proseOf(null), []);
});

test('line breaks part paragraphs, with or without lines of their own', () => {
    assert.deepEqual(sketch('One<br><br>Two<br/>\nThree'), ['p One', 'p Two|/|Three']);
    assert.deepEqual(sketch('<p>One<br> <br />Two</p>\n\nThree'), ['p One', 'p Two', 'p Three']);
    assert.deepEqual(sketch('<i>One</i>\n\nTwo'), ['p i:One', 'p Two']);
});

test('letters written as entities are read, and HTML written as text too', () => {
    assert.deepEqual(sketch('Caf&eacute; &amp; bar &#8212; &#x2014;', entity => (entity === '&eacute;' ? 'é' : entity)), ['p Café & bar — —']);
    assert.deepEqual(sketch('&lt;p&gt;One&lt;/p&gt;&lt;p&gt;Two&lt;/p&gt;'), ['p One', 'p Two']);
});

test('nothing in a description can run or load', () => {
    assert.deepEqual(sketch('<p onclick="x()">A<script>alert("<p>1</p>")</script><style>p{}</style><img src=x onerror="alert(1)">B</p><!-- <p>C</p> -->'), ['p A|B']);
    for (const block of proseOf('<a href="javascript:alert(1)">x</a><iframe src="https://example.com"></iframe>')) assert.deepEqual(Object.keys(block).sort(), ['runs', 'type']);
});

test('broken HTML still reads', () => {
    assert.deepEqual(sketch('<p>One<p>Two <b>bold</p><ul><li>a<li>b'), ['p One', 'p Two |b:bold', 'ul b:a ; b:b']);
    assert.deepEqual(sketch('</ul></b></a><p>Fine'), ['p Fine']);
    const started = performance.now();
    proseOf('<a '.repeat(20000) + '**'.repeat(20000));
    assert.ok(performance.now() - started < 3000);
});

test('a short place gets one line of plain text', () => {
    assert.equal(plainOf('<h3>Review</h3><p>The <em>end</em>.<br>Now</p><ul><li>One</li></ul>'), 'Review The end. Now One');
});
