// necto_app_prose.js
// Reads a description, which can be plain text, HTML, or markdown, into parts a page can draw. It touches no page, so the tests can run it alone.

const NAMES = 'a|abbr|address|article|b|big|blockquote|body|br|center|cite|code|dd|del|div|dl|dt|em|figcaption|figure|font|footer|h[1-6]|header|hr|html|i|img|ins|li|main|mark|ol|p|pre|q|s|section|small|span|strike|strong|sub|sup|table|tbody|td|tfoot|th|thead|tr|tt|u|ul|wbr';
// What stands in an attribute's quotes can hold the sign that ends a tag.
const TAG = new RegExp('<(/?)(' + NAMES + ')((?:\\s(?:"[^"]*"|\'[^\']*\'|[^"\'<>])*)?)/?>', 'gi');
const UNSEEN = /<!--[\s\S]*?-->|<(script|style|head|title|template|iframe|object|svg|noscript|textarea|select)\b[\s\S]*?<\/\1\s*>/gi;
const STRUCTURE = /<\/?(?:address|article|blockquote|center|dd|div|dl|dt|figure|h[1-6]|li|ol|p|pre|section|table|tr|ul)(?:\s[^>]*)?\/?>/i;
const ESCAPED = new RegExp('&lt;/?(?:' + NAMES + ')\\b[\\s\\S]*?&gt;', 'i');
const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi;
// How many marks stand inside each other before the rest are text.
const DEEPEST = 8;
// Marks inside a word are the word's own, as in M*A*S*H.
const MARKS = /\\([\\`*_[\]()#+\-.!>~])|`([^`\n]+)`|!\[[^\]\n]*\]\([^()\s]*\)|\[([^\]\n]+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)?)(?:\s+"[^"\n]*")?\)|<(https?:\/\/[^\s<>]+)>|(?<![\p{L}\p{N}*])(\*{1,3})(?=\S)(.+?)(?<=\S)\6(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_])(_{1,3})(?=\S)(.+?)(?<=\S)\8(?![\p{L}\p{N}_])|~~(?=\S)(.+?)(?<=\S)~~/gsu;
const BULLET = /^\s{0,3}[-*+]\s+(?=\S)/;
const NUMBER = /^\s{0,3}(\d{1,3})[.)]\s+(?=\S)/;

// marked
// Reads the marks of markdown in a run of text.
//
// Inputs
// text [string]: The text.
// look [object]: strong, em, code, and href, for those it already has.
// deep [number]: How many marks it stands in.
//
// Output
// [Array<object>]: Runs with text and their look, and br for a line that ends.
function marked(text, look, deep = 0) {
    const runs = [];
    let from = 0;
    const plain = part => part.split('\n').forEach((line, i) => {
        if (i) runs.push({ br: true });
        if (line) runs.push({ ...look, text: line });
    });
    for (const found of deep < DEEPEST ? text.matchAll(MARKS) : []) {
        const [all, sign, code, label, href, address, stars, starred, lines, lined, struck] = found;
        plain(text.slice(from, found.index));
        from = found.index + all.length;
        const mark = (stars || lines || '').length;
        if (sign) plain(sign);
        else if (code) runs.push({ ...look, text: code, code: true });
        else if (label) runs.push(...marked(label, { ...look, href }, deep + 1));
        else if (address) runs.push({ ...look, text: address, href: address });
        else if (mark) runs.push(...marked(starred ?? lined, { ...look, ...mark > 1 && { strong: true }, ...mark !== 2 && { em: true } }, deep + 1));
        else if (struck) runs.push(...marked(struck, look, deep + 1));
    }
    plain(text.slice(from));
    return runs;
}

// tidy
// Joins the spaces of a block's runs, and drops what is empty at its ends.
function tidy(runs) {
    const kept = [];
    for (const run of runs) {
        const last = kept.at(-1);
        if (run.br) {
            if (!last) continue;
            if (last.text) last.text = last.text.trimEnd();
            kept.push({ br: true });
            continue;
        }
        let text = run.text.replace(/\s+/g, ' ');
        if (!last || last.br || last.text.endsWith(' ')) text = text.trimStart();
        if (text) kept.push({ ...run, text });
    }
    while (kept.length && (kept.at(-1).br || !kept.at(-1).text.trim())) kept.pop();
    if (kept.length) kept.at(-1).text = kept.at(-1).text.trimEnd();
    return kept;
}

// proseOf
// Reads a description into blocks. Only what is listed here comes out of it, so nothing in it can run.
//
// Inputs
// source [string]: The description.
// decode [function]: Turns a named entity, such as &eacute;, into its letter.
//
// Output
// [Array<object>]: Blocks, each with a type: p, h, or quote with runs, ul or ol with items that are lists of runs, and hr.
export function proseOf(source, decode = entity => entity) {
    const entities = text => text.replace(ENTITY, entity => {
        const code = entity[1] === '#' ? Number(/x/i.test(entity[2]) ? '0' + entity.slice(2, -1) : entity.slice(2, -1)) : 0;
        if (code) return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
        return { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': '\'', '&nbsp;': ' ' }[entity.toLowerCase()] ?? decode(entity);
    });
    let text = String(source || '').replace(/\r\n?/g, '\n');
    // Some sources write their HTML as text.
    if (text.search(TAG) < 0 && ESCAPED.test(text)) text = entities(text);
    text = text.replace(UNSEEN, '');

    const blocks = [];
    const look = { strong: 0, em: 0, code: 0, links: [] };
    let runs = [];
    let type = 'p';
    let quoted = 0;
    let list = null;
    let depth = 0;
    const flush = () => {
        const done = tidy(runs);
        runs = [];
        if (!done.length) return;
        if (list) list.items.push(done);
        else blocks.push({ type: type === 'p' && quoted ? 'quote' : type, runs: done });
    };
    const write = part => {
        const href = look.links.findLast(Boolean);
        runs.push(...marked(entities(part), { ...look.strong > 0 && { strong: true }, ...look.em > 0 && { em: true }, ...look.code > 0 && { code: true }, ...href && { href } }));
    };

    // open
    // Follows a tag. One that is not known only loses its brackets.
    function open(name, ends, attributes) {
        const step = ends ? -1 : 1;
        if (name === 'br') runs.push({ br: true });
        else if (name === 'hr') { flush(); if (!list) blocks.push({ type: 'hr' }); }
        else if (['b', 'strong'].includes(name)) look.strong = Math.max(look.strong + step, 0);
        else if (['i', 'em', 'cite'].includes(name)) look.em = Math.max(look.em + step, 0);
        else if (['code', 'tt'].includes(name)) look.code = Math.max(look.code + step, 0);
        else if (name === 'a') {
            if (ends) look.links.pop();
            else look.links.push(entities(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attributes)?.slice(1).find(Boolean) || '').trim());
        } else if (['ul', 'ol'].includes(name)) {
            flush();
            depth = Math.max(depth + step, 0);
            // A list inside another goes on in it.
            if (!ends && !list) list = { type: name, items: [] };
            else if (!depth && list) {
                if (list.items.length) blocks.push(list);
                list = null;
            }
        } else if (/^h[1-6]$/.test(name)) {
            flush();
            type = ends ? 'p' : 'h';
        } else if (name === 'blockquote') {
            flush();
            quoted = Math.max(quoted + step, 0);
        } else if (['td', 'th'].includes(name)) runs.push({ text: ' ' });
        else if (name === 'li' || !list && STRUCTURE.test('<' + name + '>')) flush();
    }

    // read
    // Writes a run of text, following the tags in it.
    function read(part, words = write) {
        let from = 0;
        for (const found of part.matchAll(TAG)) {
            words(part.slice(from, found.index));
            from = found.index + found[0].length;
            open(found[2].toLowerCase(), !!found[1], found[3]);
        }
        words(part.slice(from));
    }

    if (STRUCTURE.test(text)) {
        // Lines mean nothing in HTML, but a blank one between its blocks still parts them.
        read(text, part => part.split(/\n[^\S\n]*\n/).forEach((piece, i) => {
            if (i && !list) flush();
            write(piece.replace(/\n/g, ' '));
        }));
        flush();
        if (list?.items.length) blocks.push(list);
        return parted(blocks);
    }

    const lines = text.replace(/<br\s*\/?>[^\S\n]*\n?/gi, '\n').split('\n');
    const nextLine = i => lines.slice(i + 1).find(line => line.trim());
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const bullet = BULLET.test(line);
        const number = NUMBER.exec(line)?.[1];
        const kind = bullet ? 'ul' : number ? 'ol' : null;
        const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
        const quote = /^\s{0,3}>\s?(.*)$/.exec(line);
        if (kind && list?.type === kind) {
            flush();
            read(line.replace(bullet ? BULLET : NUMBER, ''));
            continue;
        }
        // A list has two entries at least, and a numbered one counts from 1, so a dash or a year that starts a line stays.
        if (kind && (bullet ? BULLET : NUMBER).test(nextLine(i) || '') && (bullet || number === '1')) {
            flush();
            closeList();
            list = { type: kind, items: [] };
            read(line.replace(bullet ? BULLET : NUMBER, ''));
            continue;
        }
        if (!line.trim()) {
            flush();
            const next = nextLine(i) || '';
            if (list && !(list.type === 'ul' ? BULLET : NUMBER).test(next)) closeList();
            continue;
        }
        if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
            flush();
            closeList();
            blocks.push({ type: 'hr' });
        } else if (heading) {
            flush();
            closeList();
            type = 'h';
            read(heading[1]);
            flush();
            type = 'p';
        } else {
            if (!!quote !== quoted > 0) flush();
            quoted = quote ? 1 : 0;
            if (runs.length) runs.push(list ? { text: ' ' } : { br: true });
            read(quote ? quote[1] : line);
        }
    }
    flush();
    closeList();
    return parted(blocks);

    function closeList() {
        flush();
        if (list?.items.length) blocks.push(list);
        list = null;
    }
}

// parted
// Two line ends after each other start a paragraph, which is how many descriptions write one.
function parted(blocks) {
    return blocks.flatMap(block => {
        if (!['p', 'quote'].includes(block.type)) return [block];
        const parts = [[]];
        block.runs.forEach((run, i) => {
            if (run.br && block.runs[i + 1]?.br) { if (parts.at(-1).length) parts.push([]); }
            else if (!run.br || parts.at(-1).length) parts.at(-1).push(run);
        });
        return parts.map(tidy).filter(runs => runs.length).map(runs => ({ type: block.type, runs }));
    });
}

// plainOf
// Reads a description as one line of plain text, for where there is no room for more.
export function plainOf(source, decode) {
    const words = runs => runs.map(run => (run.br ? ' ' : run.text)).join('');
    return proseOf(source, decode).flatMap(block => (block.items ? block.items.map(words) : block.runs ? [words(block.runs)] : [])).join(' ');
}
