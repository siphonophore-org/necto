// necto_app_template.js
// Fills in the fields in braces that a block's texts hold, such as {name ?? record.name | upper}. The server fills in a
// call's texts by the same rules, and one list of examples tests both. It touches no page, so the tests can run it alone.

const FIELD = /\{([^{}]+)\}/g;
const WHOLE = /^\{([^{}]+)\}$/;
const CONDITION = /^(!)?((?:\{[^{}]*\}|[^{}=<>!])*)(?:(!=|>=|<=|=|>|<)([\s\S]*))?$/;
const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte', 'petabyte'];
const AGES = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];

// SHOWS
// The filters that only change how a value is shown, which the server leaves out.
export const SHOWS = ['percent', 'bytes', 'rate', 'duration', 'date', 'time', 'ago', 'round', 'map', 'file', 'guess', 'some', 'ending', 'folders', 'names'];

// FILTERS
// Every filter a field can go through.
export const FILTERS = ['lower', 'upper', 'trim', 'text', 'number', 'replace', 'lines', 'join', 'first', 'count', 'split', 'param', 'data', ...SHOWS];

let language;
// speak
// Sets the language that numbers and days are written in.
export function speak(next) {
    language = next || undefined;
}

// text
// Writes a value as text. No value is an empty one.
export function text(value) {
    if (value == null) return '';
    if (Array.isArray(value)) return value.map(text).join(', ');
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

// split
// Splits a text, but never inside single quotes.
function split(from, mark) {
    const parts = [''];
    let quoted = false;
    for (let i = 0; i < from.length; i++) {
        if (from[i] === "'") quoted = !quoted;
        if (!quoted && from.startsWith(mark, i)) {
            parts.push('');
            i += mark.length - 1;
        } else parts[parts.length - 1] += from[i];
    }
    return parts;
}

const unquote = word => word.trim().replace(/^'([\s\S]*)'$/, '$1');
const isThere = value => value != null && (typeof value === 'object' || text(value).length > 0);
const numberOf = value => { const plain = text(value).trim(); return plain && Number.isFinite(Number(plain)) ? Number(plain) : null; };
const write = (value, options) => new Intl.NumberFormat(language, options).format(value);
const unit = (value, name, digits = 0) => write(value, { style: 'unit', unit: name, unitDisplay: 'short', maximumFractionDigits: digits });

// at
// Finds a value inside another by its path, whose names are split by dots. A number is a place in a list.
export function at(from, path) {
    return text(path).split('.').map(name => name.trim()).filter(Boolean).reduce((inside, name) => (inside != null && typeof inside === 'object' && Object.hasOwn(inside, name) ? inside[name] : null), from);
}

// dayOf
// Reads a day from a text, or from seconds or milliseconds since 1970.
function dayOf(value) {
    const seconds = numberOf(value);
    const day = new Date(seconds === null ? text(value) : seconds < 1e11 ? seconds * 1000 : seconds);
    return Number.isNaN(day.getTime()) || seconds === 0 ? null : day;
}

const bytes = value => {
    const step = Math.min(Math.max(value > 0 ? Math.floor(Math.log10(value) / 3) : 1, 1), UNITS.length - 1);
    return unit(value / 1000 ** step, UNITS[step], step > 1 ? 1 : 0);
};

// lasting
// Writes seconds as the two largest units they hold, such as 3 hr 5 min.
function lasting(seconds) {
    const whole = Math.max(Math.round(seconds), 0);
    const parts = [['day', Math.floor(whole / 86400)], ['hour', Math.floor(whole / 3600) % 24], ['minute', Math.floor(whole / 60) % 60], ['second', whole % 60]];
    const first = parts.findIndex(([, count]) => count);
    return first < 0 ? unit(0, 'second') : parts.slice(first, first + 2).filter(([, count]) => count).map(([name, count]) => unit(count, name)).join(' ');
}

// apply
// Runs a value through one filter.
function apply(name, words, value) {
    // Nothing stays nothing, though it can still be counted, and take the name for the rest.
    if (value == null && !['count', 'map'].includes(name)) return null;
    const plain = text(value);
    const count = numberOf(value);
    const shown = show => (count === null ? '' : show(count));
    switch (name) {
        case 'lower': return plain.toLowerCase();
        case 'upper': return plain.toUpperCase();
        case 'trim': return plain.trim();
        case 'text': return plain;
        case 'number': return count;
        case 'replace': return words[0] ? plain.replaceAll(words[0], () => words[1] || '') : value;
        case 'lines': return plain.split('\n').map(line => line.trim()).filter(Boolean);
        case 'join': return Array.isArray(value) ? value.map(text).join(words[0] || '') : plain;
        case 'first': return Array.isArray(value) ? value[0] ?? null : value;
        case 'count': return value == null ? 0 : typeof value === 'object' ? Object.keys(value).length : 1;
        case 'split': {
            if (words.length < 2) return plain.split(words[0] || ' ').map(part => part.trim()).filter(Boolean);
            const found = plain.split(words[0] || ' ').at(Number(words[1]) || 0);
            return found == null ? null : found.trim();
        }
        case 'param': {
            const found = plain.slice(plain.indexOf('?') + 1).split('&').find(part => part.startsWith(words[0] + '='));
            return found == null ? null : safely(() => decodeURIComponent(found.slice(words[0].length + 1).replaceAll('+', ' ')));
        }
        case 'data': return plain.replace(/^data:[^,]*,/, '');
        case 'percent': return shown(n => write(n, { style: 'percent', maximumFractionDigits: Number(words[0]) || 0 }));
        case 'bytes': return shown(n => bytes(n));
        case 'rate': return shown(n => bytes(n) + '/s');
        case 'duration': return shown(n => (n < 0 ? '' : lasting(n)));
        case 'round': return shown(n => write(n, { maximumFractionDigits: Number(words[0]) || 0 }));
        case 'date': return dayOf(value)?.toLocaleDateString(language, { year: 'numeric', month: 'short', day: 'numeric' }) ?? '';
        case 'time': return dayOf(value)?.toLocaleTimeString(language, { hour: 'numeric', minute: '2-digit' }) ?? '';
        case 'ago': return agoOf(dayOf(value));
        case 'map': return words.length ? mapped(plain, words) : value;
        case 'file': return plain.split(/[\\/]/).pop();
        case 'ending': return listOf(value).filter(entry => words.some(word => word && entry.toLowerCase().endsWith(word.toLowerCase())));
        case 'folders': return once(listOf(value).filter(entry => /[\\/]/.test(entry)).map(entry => entry.replace(/[\\/][^\\/]*$/, '')));
        case 'names': return once(listOf(value).map(entry => entry.split(/[\\/]/).pop().replace(/(?:\.part\d+)?\.[^.]*$/i, '').toLowerCase()));
        case 'some': return count === 0 ? null : value;
        case 'guess': return guess(plain)[words[0]] ?? '';
        default: return value;
    }
}

const listOf = value => (Array.isArray(value) ? value : [value]).map(text);
const once = entries => [...new Set(entries)];

// mapped
// Finds a value's name in words such as 4=Downloading, where the one without a sign stands for every other value.
function mapped(plain, words) {
    const pairs = words.flatMap(word => split(word, ',')).map(pair => split(pair, '=').map(unquote));
    return (pairs.find(pair => pair.length > 1 && pair[0] === plain) || pairs.find(pair => pair.length === 1))?.at(-1) ?? plain;
}

// guess
// Reads a title, an author, and a year out of the name of a file or a folder, such as Ada Marsh - Glass Harbor (1998).
function guess(name) {
    const year = /[([]\s*(1\d{3}|20\d{2})\s*[)\]]/.exec(name);
    const plain = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(year?.[0] ?? '', ' ')
        .replace(/[([][^()[\]]*\b(?:unabridged|abridged|full cast|retail|m4b|mp3|epub|audiobook)\b[^()[\]]*[)\]]/gi, ' ')
        .replace(/\b(?:unabridged|abridged|audiobook|retail|m4b|mp3|epub|64k|128k)\b/gi, ' ')
        .replace(/[._\s]+/g, ' ').trim();
    const [by, dash] = [plain.toLowerCase().indexOf(' by '), plain.indexOf(' - ')];
    const [title, author] = by > 0 ? [plain.slice(0, by), plain.slice(by + 4)] : dash > 0 ? [plain.slice(dash + 3), plain.slice(0, dash)] : [plain, ''];
    return { title: title.trim(), author: author.trim(), year: year?.[1] ?? '' };
}

function agoOf(day) {
    if (!day) return '';
    const seconds = (day - Date.now()) / 1000;
    const [name, size] = AGES.find(age => Math.abs(seconds) >= age[1]) || ['second', 1];
    return new Intl.RelativeTimeFormat(language, { numeric: 'auto', style: 'short' }).format(name === 'second' ? 0 : Math.round(seconds / size), name);
}

function safely(read) {
    try {
        return read();
    } catch {
        return null;
    }
}

// evaluate
// Reads one field: the first of its choices that is there, and then its filters.
function evaluate(expression, scope) {
    const [choices, ...steps] = split(expression, '|');
    const found = split(choices, '??').map(choice => choice.trim()).map(choice => (choice.startsWith("'") ? unquote(choice) : choice ? at(scope, choice) : null)).find(isThere) ?? null;
    return steps.reduce((value, step) => {
        const [name, ...words] = split(step, ':').map(unquote);
        return apply(name, words, value);
    }, found);
}

// fill
// Fills in a text. A field that is not there leaves nothing.
//
// Inputs
// template [string]: The text with its fields.
// scope [object]: What the fields are read from.
//
// Output
// [string]: The text.
export function fill(template, scope) {
    return text(template).replace(FIELD, (_, expression) => text(evaluate(expression, scope)));
}

// fillLine
// Fills in a line whose parts stand between dots, such as {size} · {left}, and leaves out the parts that are empty.
export const fillLine = (template, scope) => fill(template, scope).split(' · ').map(part => part.trim()).filter(Boolean).join(' · ');

// valueOf
// Reads a text that is one field as the value itself, such as a number or a list. Any other text is filled in.
export function valueOf(template, scope) {
    const whole = WHOLE.exec(text(template));
    return whole ? evaluate(whole[1], scope) : fill(template, scope);
}

// holds
// Tells whether a condition holds, such as {status} = 6 and {gone}. An empty one always does.
export function holds(condition, scope) {
    return !text(condition).trim() || condition.split(' and ').every(part => {
        const [, not, left, sign, right] = CONDITION.exec(part.trim()) || [];
        if (left === undefined) return false;
        const value = valueOf(left.trim(), scope);
        if (!sign) return (Array.isArray(value) ? value.length > 0 : value !== null && typeof value === 'object' ? true : !['', '0', 'false'].includes(text(value))) !== !!not;
        const [one, other] = [text(value), fill(right.trim(), scope)];
        const [a, b] = [numberOf(one), numberOf(other)];
        const both = a !== null && b !== null;
        const same = one.toLowerCase() === other.toLowerCase();
        return { '=': same || (both && a === b), '!=': both ? a !== b : !same, '>': both && a > b, '<': both && a < b, '>=': both && a >= b, '<=': both && a <= b }[sign];
    });
}

// shareOf
// Reads how full a bar is, from 0 to 1, or null for no bar.
export function shareOf(share, most, scope) {
    if (!share) return null;
    const [value, whole] = [numberOf(fill(share, scope)), most ? numberOf(fill(most, scope)) : 1];
    return value === null || !whole ? null : Math.min(Math.max(value / whole, 0), 1);
}
