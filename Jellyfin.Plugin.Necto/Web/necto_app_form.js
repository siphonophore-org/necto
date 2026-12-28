// necto_app_form.js
// The form of a button or a Form block: its fields, what they start with, and what was entered.

import { h, icon, iconButton, t } from './core.js?v={{VERSION}}';
import { frame, readPicture } from './poster.js?v={{VERSION}}';
import { fill, holds, text, valueOf } from './template.js?v={{VERSION}}';

let made = 0;

// createForm
// Draws the fields of a form.
//
// Inputs
// fields [Array<object>]: The fields, as the app keeps them.
// scope [object]: What the fields they start with are read from, such as a row.
// rowsOf [function]: Reads the rows of a call, for a choice or a list that is made from them.
//
// Output
// [object]: The element, values, which answers with what was entered or null when something is missing, drop, and clear.
export function createForm(fields, scope, rowsOf) {
    const parts = fields.map(field => ({ field, asked: true, ...drawField(field, scope, rowsOf) }));
    const waiting = parts.filter(part => part.field.More);
    const more = waiting.length > 0 && h('details', {}, h('summary', {}, t('MoreOptions'), icon('down')), h('div', { className: 'form' }, waiting.map(part => part.element)));
    const element = h('div', { className: 'form' },
        parts.filter(part => !part.field.More).map(part => part.element),
        more);
    // A field that is not asked for takes no room, is never missing, and sends nothing.
    function follow() {
        const entered = { ...scope, ...Object.fromEntries(parts.map(part => [part.field.Key, part.read()])) };
        for (const part of parts) {
            part.asked = holds(part.field.When, entered);
            if (!part.asked) entered[part.field.Key] = null;
            if (part.element) part.element.hidden = !part.asked;
            part.follow?.(entered);
        }
        if (more) more.hidden = !waiting.some(part => part.asked && part.element);
    }
    if (fields.some(field => field.When || field.Kind === 'Note')) element.addEventListener('input', follow);
    follow();
    return {
        element,
        values: () => {
            const missing = parts.filter(part => part.asked && !part.check());
            if (missing.length) {
                missing[0].element.closest('details')?.setAttribute('open', '');
                missing[0].focus();
                return null;
            }
            return Object.fromEntries(parts.filter(part => !part.shows).map(part => [part.field.Key, part.asked ? part.read() : null]));
        },
        // What already went through is taken out of a list of lines, so sending again only sends the rest.
        drop: sent => parts.forEach(part => part.drop?.(sent)),
        clear: () => { parts.forEach(part => part.reset()); follow(); }
    };
}

// drawField
// Draws one field with its label, its help, and what is wrong with it.
function drawField(field, scope, rowsOf) {
    const id = 'field-' + ++made;
    const start = valueOf(field.Value, scope);
    if (field.Kind === 'Hidden') return { element: null, read: () => start, check: () => true, focus: () => undefined, reset: () => undefined };
    if (field.Kind === 'Note') return noteField(field, scope);
    if (field.Kind === 'List') return listField(field, rowsOf);
    const wrong = h('p', { className: 'wrong small', id: id + '-wrong', hidden: true, role: 'alert' });
    const input = control(field, id, start, rowsOf);
    const label = h('label', { htmlFor: id }, field.Label || field.Key, field.Required && h('span', { className: 'quiet', 'aria-hidden': 'true' }, ' *'));
    const help = field.Help && h('p', { className: 'quiet small', id: id + '-help' }, fill(field.Help, scope));
    input.main.setAttribute('aria-describedby', [help && id + '-help', id + '-wrong'].filter(Boolean).join(' '));
    const tell = problem => {
        wrong.hidden = !problem;
        wrong.textContent = problem || '';
        input.main.setAttribute('aria-invalid', String(!!problem));
    };
    const element = h('div', { className: 'entry ' + field.Kind.toLowerCase() }, field.Kind === 'Switch' ? [input.element, label] : [label, input.element], help, wrong);
    element.addEventListener('input', () => tell(''));
    return {
        element,
        read: input.read,
        drop: input.drop,
        check: () => {
            const value = input.read();
            tell(field.Required && (value === null || value === '' || value === false) ? t('FieldNeeded') : '');
            return wrong.hidden;
        },
        focus: () => input.main.focus(),
        reset: () => { input.reset(); tell(''); }
    };
}

const shownOnly = { shows: true, check: () => true, focus: () => undefined, reset: () => undefined };

// noteField
// Words that follow what is entered around them.
function noteField(field, scope) {
    const words = h('span', {}, fill(field.Value, scope));
    return { ...shownOnly, element: h('p', { className: 'hint small', role: 'status' }, icon('info'), words), read: () => null, follow: entered => { words.textContent = fill(field.Value, entered); } };
}

// listField
// What a call answers with, one line for each row. The fields after it can count and sort through the lines.
function listField(field, rowsOf) {
    const pattern = field.Options[0]?.Value || '{name}';
    const count = h('span', { className: 'quiet' });
    const lines = h('ul', { className: 'lines quiet small' });
    const element = h('details', {}, h('summary', {}, h('span', {}, field.Label || field.Key, ' ', count), icon('down')), lines);
    let read = null;
    if (field.CallId && rowsOf) {
        rowsOf(field.CallId).then(rows => {
            read = rows.map(row => fill(pattern, row)).filter(Boolean);
            count.textContent = read.length;
            lines.replaceChildren(...read.map(line => h('li', {}, line)));
        }, error => {
            lines.replaceChildren(h('li', {}, error.message || t('LoadFailed')));
            element.open = true;
        }).finally(() => element.dispatchEvent(new Event('input', { bubbles: true })));
    }
    return { ...shownOnly, element, read: () => read };
}

// control
// The part of a field a viewer uses. An empty one reads as null, so the call leaves it out.
function control(field, id, start, rowsOf) {
    const shared = { id, name: field.Key, required: field.Required, className: 'field' };
    const plain = (element, read = () => element.value.trim() || null) => ({ element, main: element, read, reset: () => { element.value = first; } });
    const first = text(start);
    switch (field.Kind) {
        case 'LongText': {
            const element = h('textarea', { ...shared, rows: 4, value: first, spellcheck: false });
            const drop = sent => { element.value = element.value.split('\n').filter(line => !sent.includes(line.trim())).join('\n'); };
            return { ...plain(element), drop };
        }
        case 'Number': {
            const element = h('input', { ...shared, type: 'number', step: 'any', inputMode: 'decimal', value: first });
            return plain(element, () => (element.value === '' ? null : Number(element.value)));
        }
        case 'Date': return plain(h('input', { ...shared, type: 'date', value: first.slice(0, 10) }));
        case 'Choice': return choiceField(field, shared, first, rowsOf);
        case 'Switch': {
            const on = start === true || first === 'true' || first === '1';
            const element = h('input', { ...shared, className: 'switch', type: 'checkbox', role: 'switch', checked: on });
            return { element, main: element, read: () => element.checked, reset: () => { element.checked = on; } };
        }
        case 'Picture': return pictureField(shared);
        default: return plain(h('input', { ...shared, type: 'text', value: first, autocomplete: 'off' }));
    }
}

// choiceField
// A choice from a list, or from the rows a call answers with. A needed one with a single option starts with it.
function choiceField(field, shared, first, rowsOf) {
    const element = h('select', shared);
    const fillIn = options => {
        const start = options.some(option => option.Key === first) ? first : field.Required && options.length === 1 ? options[0].Key : '';
        element.replaceChildren(...[...start ? [] : [{ Key: '', Value: '–' }], ...options].map(option => h('option', { value: option.Key }, option.Value || option.Key)));
        element.value = start;
    };
    let options = field.CallId ? [] : field.Options;
    fillIn(options);
    if (field.CallId && rowsOf) {
        const patterns = field.Options.length ? field.Options : [{ Key: '{id}', Value: '{name}' }];
        element.disabled = true;
        rowsOf(field.CallId).then(rows => {
            options = rows.flatMap(row => patterns.map(option => ({ Key: fill(option.Key, row), Value: fill(option.Value, row) }))).filter(option => option.Key);
            fillIn(options);
        }, () => fillIn([{ Key: '', Value: t('LoadFailed') }])).finally(() => {
            element.disabled = false;
            element.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    return { element, main: element, read: () => element.value || null, reset: () => fillIn(options) };
}

// pictureField
// Takes a picture that is picked, dropped, or pasted, and makes it small enough to send.
function pictureField({ id, name, required }) {
    let picture = null;
    const shown = h('div', { className: 'art' });
    const remove = iconButton('close', t('Clear'), event => { event.preventDefault(); take(null); });
    const input = h('input', { id, name, type: 'file', accept: 'image/*', 'aria-required': String(!!required), onchange: () => take(input.files[0]) });
    const element = h('div', { className: 'picker' }, shown, h('div', { className: 'words' }, input, h('p', { className: 'quiet small' }, t('PictureHint'))), remove);
    let turn = 0;
    async function take(file) {
        const mine = ++turn;
        input.value = '';
        const read = file ? await readPicture(file).catch(() => null) : null;
        if (mine !== turn) return;
        picture = read;
        remove.hidden = !picture;
        shown.hidden = !picture;
        if (picture) frame(shown, {}, picture, { colors: false, loading: 'eager' });
        element.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const isPicture = list => [...list || []].find(file => file.type.startsWith('image/'));
    element.addEventListener('dragover', event => { event.preventDefault(); element.classList.add('over'); });
    element.addEventListener('dragleave', () => element.classList.remove('over'));
    element.addEventListener('drop', event => { event.preventDefault(); element.classList.remove('over'); if (isPicture(event.dataTransfer.files)) take(isPicture(event.dataTransfer.files)); });
    // A picture pasted anywhere in the form goes into its picture field.
    const pasted = event => {
        if (!element.isConnected) document.removeEventListener('paste', pasted);
        else if (isPicture(event.clipboardData?.files)) { event.preventDefault(); take(isPicture(event.clipboardData.files)); }
    };
    document.addEventListener('paste', pasted);
    shown.hidden = remove.hidden = true;
    return { element, main: input, read: () => picture, reset: () => take(null) };
}
