// necto_apps_live.js
// The parts of the Apps tool that set up services, and the lists, values, forms, and buttons that use them.

import { SECRET_KEPT, confirmDialog, createChipSelect, createCollapsibleSection, createOverflowMenu, createRepeater, createSecretField, createSortableCardList, createTextareaField, openSidecar } from './configurationpage?name=necto_shared.js';
import { BLOCK_TYPES, GROUPS, STYLES } from './configurationpage?name=necto_apps_model.js';
import {
    AUDIENCES, CHARTS, DOES, FIELDS, INTROS, LOGINS, METHODS, MOST_PARTS, MOST_SERVICES, NEXTS, RECORDS, SESSIONS, TOOLS, VIEWS, WIDTHS,
    callsOf, guessRow, listsOf, newAction, newCall, newField, newRecords, newTile, pathsOf, readServiceText, readsOnly, serviceText
} from './configurationpage?name=necto_apps_services.js';

const MOST_CHIPS = 40;
const WEB = /^https?:\/\/\S+$/i;
const STORE = /^[a-z0-9]([a-z0-9-]{0,18}[a-z0-9])?$/;
// A field that only a row or a form can fill.
const NEEDS = /\{(?!user\.)[^{}"]+\}/;

// createLiveEditors
// Builds the editors for services and for the blocks that use them.
//
// Inputs
// kit [object]: The builder's own fields and helpers, app, which gives the open app, and tryCall, which runs a call for real.
//
// Output
// [object]: serviceFields, describeService, liveFields, blockEnds, playerFields, and pickBlock.
export function createLiveEditors(kit) {
    const { t, element, labeled, button, choices } = kit;
    // A row or an answer of each call that was run while the page is open, for its fields to be picked from.
    const samples = new Map();

    const callOf = id => callsOf(kit.app().Services).find(entry => entry.call.Id === id)?.call;
    const callChoices = (empty = 'None') => [{ value: '', text: t.tr(empty) }, ...callsOf(kit.app().Services).map(({ service, call }) => ({ value: call.Id, text: t.format('RequestsTagValue', service.Name, call.Name) }))];

    // area
    // A text area bound to one of a record's settings.
    function area(handles, record, key, options, after) {
        const field = createTextareaField({ rows: 3, ...options, value: record[key] || '' });
        field.input.addEventListener('input', () => {
            record[key] = field.input.value;
            after?.();
            kit.changed();
        });
        return kit.keep(handles, field);
    }

    // fold
    // Settings few need, closed until asked for. It starts open when one of them is set.
    function fold(handles, title, icon, open, ...content) {
        const made = createCollapsibleSection({ title: t.tr(title), icon, collapsed: !open, content: element('div', 'stolon-stack', ...content) });
        return kit.keep(handles, made);
    }

    // pairs
    // A list of names with a value each.
    function pairs(handles, record, key, label, names, help) {
        const field = createRepeater({
            fields: [{ key: 'Key', label: names[0], required: true }, { key: 'Value', label: names[1], width: '2fr' }],
            value: record[key], addText: t.tr('Add'), reorder: true, maxRows: MOST_PARTS,
            onChange: value => {
                record[key] = value.map(pair => ({ Key: pair.Key || '', Value: pair.Value || '' }));
                kit.changed();
            }
        });
        return labeled(label, kit.keep(handles, field), help);
    }

    // parts
    // A list of cards inside another card's settings, each opening its own.
    //
    // Inputs
    // handles [Array<object>]: Where its handle is kept.
    // o [object]: items, the list it changes, label, help, add, the add button's text, most, render, which writes a card, make, which starts
    // one, fields, called with an item, its handles, a function that writes its card again, and one that draws its settings again, and after.
    //
    // Output
    // [HTMLElement]: The list.
    function parts(handles, o) {
        const inside = [];
        const host = element('div');
        const editor = element('div', 'stolon-stack');
        const place = element('div', 'necto-apps-add');
        const holder = element('div', '', host, place);
        const settled = () => {
            o.after?.();
            kit.changed();
        };
        const cards = createSortableCardList(host, { items: o.items, editor, render: o.render, onSelect: open, onMove: settled });
        const add = button('add', o.add, 'stolon-secondary', () => {
            o.items.push(o.make());
            draw(o.items.length - 1);
            settled();
        });
        function open(index) {
            const item = o.items[index];
            kit.clear(inside, editor);
            const remove = button('close', t.tr('ButtonRemove'), 'stolon-destructive', () => {
                o.items.splice(o.items.indexOf(item), 1);
                draw(-1);
                settled();
            });
            const copy = button('content_copy', t.tr('ScriptsButtonDuplicate'), 'stolon-secondary', () => {
                o.items.splice(o.items.indexOf(item) + 1, 0, { ...structuredClone(item), ...item.Id && { Id: kit.newId() } });
                draw(o.items.indexOf(item) + 1);
                settled();
            });
            copy.disabled = o.items.length >= o.most;
            editor.append(...o.fields(item, inside, () => kit.patchCard(host, o.render(item)), () => open(o.items.indexOf(item))), element('div', 'necto-apps-row', copy, remove));
        }
        function draw(index) {
            kit.clear(inside, editor);
            cards.setSelected(null);
            cards.setItems(o.items);
            cards.setSelected(index);
            add.disabled = o.items.length >= o.most;
        }
        handles.push({ destroy: () => { kit.clear(inside, editor); cards.destroy(); } });
        place.append(add);
        draw(-1);
        return labeled(o.label, holder, o.help);
    }

    // ---- Trying a call

    // run
    // Runs a call and keeps what it answered, for its fields.
    async function run(call) {
        const answer = await kit.tryCall(call.Id);
        if (answer.Ok) samples.set(call.Id, answer);
        return answer;
    }

    // rowIn and scopeIn give what the texts of a row and of a tile are read from.
    const rowIn = answer => answer?.Items?.[0] ?? (Array.isArray(answer?.Data) ? answer.Data[0] : answer?.Data) ?? null;
    const scopeIn = answer => (answer?.Items ? { count: answer.Items.length, first: answer.Items[0] } : answer?.Data ?? null);

    // fieldPicker
    // Lists the fields of a call's answer. Selecting one writes it into the text box that was used last.
    //
    // Inputs
    // id [function]: Gives the call's id.
    // read [function]: Picks what the fields are read from out of the answer.
    // host [HTMLElement]: What holds the text boxes.
    function fieldPicker(id, read, host) {
        let last = null;
        const list = element('div', 'necto-apps-chips');
        const said = element('div', 'fieldDescription');
        said.setAttribute('role', 'status');
        host.addEventListener('focusin', event => { if (event.target.matches('input[type="text"], textarea')) last = event.target; });
        const load = button('refresh', t.tr('AppsButtonReadFields'), 'stolon-secondary', async () => {
            const call = callOf(id());
            if (!call) return;
            load.disabled = true;
            const answer = await run(call);
            load.disabled = false;
            if (answer.Ok) draw();
            else said.textContent = answer.Error;
        });
        function insert(path) {
            if (!last?.isConnected) {
                said.textContent = t.tr('AppsHelpPickBox');
                return;
            }
            const at = last.selectionStart ?? last.value.length;
            last.setRangeText('{' + path + '}', at, last.selectionEnd ?? at, 'end');
            last.dispatchEvent(new Event('input', { bubbles: true }));
            last.focus();
        }
        function draw() {
            const from = read(samples.get(id()));
            const found = from === null ? [] : pathsOf(from, MOST_CHIPS);
            load.disabled = !id();
            said.textContent = t.tr(found.length ? 'AppsHelpFields' : samples.has(id()) ? 'AppsHelpFieldsNone' : 'AppsHelpReadFields');
            list.replaceChildren(...found.map(({ path, value }) => {
                const chip = element('button', 'necto-apps-chip', element('b', '', path), element('span', '', String(value === null || typeof value === 'object' ? JSON.stringify(value) : value).slice(0, 40)));
                chip.type = 'button';
                // The text box keeps its place while a field is picked.
                chip.addEventListener('mousedown', event => event.preventDefault());
                chip.addEventListener('click', () => insert(path));
                return chip;
            }));
        }
        draw();
        return { element: labeled(t.tr('AppsLabelFields'), element('div', 'stolon-stack', load, list, said)), draw };
    }

    // ---- Services

    function describeService(service) {
        // One that only keeps records needs no address.
        const asks = service.Calls.some(call => !call.Records || call.Path || call.Body);
        return { icon: service.Url || asks ? 'webhook' : 'checklist', title: service.Name || t.tr('AppsLabelService'), subtitle: service.Url ? service.Url.replace(/^https?:\/\//i, '') : t.tr(asks ? 'TextNoAddress' : 'AppsPresetRecords') };
    }

    // serviceFields
    // Where a service is, how to sign in to it, and its calls.
    function serviceFields(service, handles, patch, redraw) {
        const secret = createSecretField({ label: t.tr('LabelPassword'), stored: !!service.Secret, allowExpose: true, clearText: t.tr('ButtonClear') });
        const before = service.Secret;
        const readSecret = () => {
            const typed = secret.getValue();
            // A field left alone keeps what the service had.
            service.Secret = typed === SECRET_KEPT ? before : typed || '';
            kit.changed();
        };
        secret.input.addEventListener('input', readSecret);
        secret.clear?.addEventListener('click', () => setTimeout(readSecret));
        const user = kit.text(handles, service, 'Username', { label: t.tr('InvitesLabelUsername') });
        const header = kit.text(handles, service, 'Header', { label: t.tr('AppsLabelHeader'), placeholder: 'X-Api-Key' });
        const secretField = kit.keep(handles, secret);
        const follow = () => {
            user.classList.toggle('stolon-hidden', service.Login !== 'Password');
            header.classList.toggle('stolon-hidden', service.Login !== 'Header');
            secretField.classList.toggle('stolon-hidden', service.Login === 'None');
        };
        follow();
        return [
            kit.text(handles, service, 'Name', { label: t.tr('Name'), required: true, maxLength: 80 }, patch),
            kit.text(handles, service, 'Url', { label: t.tr('LabelAddress'), placeholder: 'http://localhost:8080', help: t.tr('AppsHelpServiceBlank'), validate: value => (!value || WEB.test(value) ? null : t.tr('AppsErrorServiceAddress')) }, patch),
            kit.select(handles, service, 'Login', t.tr('GuideProviderLogin'), choices(LOGINS), follow), user, header, secretField,
            parts(handles, {
                items: service.Calls, label: t.tr('AppsLabelCalls'), help: t.tr('AppsHelpCalls'), add: t.tr('AppsButtonAddCall'), most: MOST_SERVICES,
                make: () => newCall(t.format('AppsNewCallName', service.Calls.length + 1)),
                render: call => ({ icon: call.Records ? 'checklist' : readsOnly(call) ? 'south' : 'north', title: call.Name, subtitle: call.Records ? t.tr(RECORDS[call.Records.Use]) : call.Method.toUpperCase() + ' ' + (call.Path || '/') }),
                fields: (call, inside, write) => callFields(service, call, inside, write)
            }),
            fold(handles, 'TabAdvanced', 'tune', !!service.SessionHeader, kit.text(handles, service, 'SessionHeader', { label: t.tr('AppsLabelSessionHeader'), placeholder: 'X-Transmission-Session-Id', help: t.tr('AppsHelpSessionHeader') })),
            asText(service, handles, redraw)
        ];
    }

    // asText
    // The whole service as text, to write or paste by hand.
    function asText(service, handles, redraw) {
        const field = kit.keep(handles, createTextareaField({ label: t.tr('AppsLabelService'), rows: 16, value: serviceText(service), help: t.tr('AppsHelpServiceText') }));
        const input = field.querySelector('textarea');
        input.classList.add('necto-apps-code');
        input.spellcheck = false;
        const told = element('div', 'necto-apps-bad');
        told.setAttribute('role', 'alert');
        const made = createCollapsibleSection({ title: t.tr('AppsButtonEditAsText'), icon: 'code', collapsed: true, content: element('div', 'stolon-stack', field, told, element('div', 'necto-apps-row', button('done', t.tr('ButtonApply'), 'stolon-secondary', () => {
            try {
                readServiceText(service, input.value);
            } catch (error) {
                told.textContent = t.format('AppsErrorServiceText', error.message);
                return;
            }
            kit.changed();
            redraw();
        }))) });
        // What was changed above shows once it opens, unless something was typed here.
        let typed = false;
        input.addEventListener('input', () => { typed = true; });
        made.element.addEventListener('click', () => {
            const now = serviceText(service);
            if (!typed && input.value !== now) input.value = now;
        }, true);
        return kit.keep(handles, made);
    }

    function callFields(service, call, handles, patch) {
        const place = kit.text(handles, call, 'ItemsAt', { label: t.tr('AppsLabelItemsAt'), placeholder: 'data.items', help: t.tr('AppsHelpItemsAt') });
        const body = area(handles, call, 'Body', { label: t.tr('LabelBody'), placeholder: '{ "name": "{title}" }', help: t.tr('AppsHelpCallBody') }, () => checkTest());
        const follow = () => body.classList.toggle('stolon-hidden', call.Method === 'Get');
        const told = element('div', 'stolon-stack');
        told.setAttribute('role', 'status');
        const test = button('play_arrow', t.tr('ButtonTest'), 'stolon-secondary', async () => {
            if (!readsOnly(call) && !await confirmDialog(t.tr('AppsConfirmTest'), { title: t.format('AppsPageRunTask', call.Name), confirmText: t.tr('ButtonTest') })) return;
            test.disabled = true;
            told.textContent = t.tr('AppsStateAsking');
            const answer = await run(call);
            test.disabled = false;
            showAnswer(answer);
        });
        const why = element('div', 'fieldDescription');
        // A call that a row or a form fills in has nothing to send here.
        function checkTest() {
            const needs = [call.Path, call.Body, call.Each, call.Records?.Match || ''].some(text => NEEDS.test(text));
            test.disabled = needs;
            why.textContent = needs ? t.tr('AppsHelpTestNeeds') : '';
        }
        function showAnswer(answer) {
            if (!answer.Ok) {
                told.replaceChildren(element('div', 'necto-apps-bad', answer.Error || t.tr('AppsErrorServiceUnreachable')));
                return;
            }
            const lists = answer.Items ? [] : listsOf(answer.Data);
            const fields = pathsOf(answer.Items ? answer.Items[0] ?? null : answer.Data, MOST_CHIPS);
            told.replaceChildren(
                element('div', '', answer.Items ? t.format('AppsStateRows', answer.Items.length) : t.tr('AppsStateAnswered')),
                ...lists.length ? [element('div', 'fieldDescription', t.tr('AppsHelpPickList')), element('div', 'necto-apps-chips', ...lists.map(({ path, count }) => {
                    const chip = element('button', 'necto-apps-chip', element('b', '', path || t.tr('AppsValueWholeAnswer')), element('span', '', String(count)));
                    chip.type = 'button';
                    chip.addEventListener('click', () => {
                        const input = place.querySelector('input');
                        input.value = path;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        test.click();
                    });
                    return chip;
                }))] : [],
                element('dl', 'necto-apps-answer', ...fields.flatMap(({ path, value }) => [element('dt', '', path), element('dd', '', String(value === null || typeof value === 'object' ? JSON.stringify(value) : value).slice(0, 120))])));
        }
        follow();
        checkTest();
        return [
            kit.text(handles, call, 'Name', { label: t.tr('Name'), required: true, maxLength: 80 }, patch),
            element('div', 'necto-apps-pair',
                kit.select(handles, call, 'Method', t.tr('ScriptsLabelMethod'), METHODS.map(value => ({ value, text: value.toUpperCase() })), () => { follow(); patch(); }),
                kit.text(handles, call, 'Path', { label: t.tr('LabelPath'), placeholder: 'api/items/{id}', help: t.tr('AppsHelpPath') }, () => { patch(); checkTest(); })),
            body, place,
            element('div', 'necto-apps-row', test, why), told,
            fold(handles, 'AppsHeaderAnswer', 'rule', !!(call.Success || call.ErrorAt || call.Each),
                kit.text(handles, call, 'Success', { label: t.tr('AppsLabelSuccess'), placeholder: '{result} = success', help: t.tr('AppsHelpSuccess') }),
                kit.text(handles, call, 'ErrorAt', { label: t.tr('AppsLabelErrorAt'), placeholder: 'errors.0' }),
                kit.text(handles, call, 'Each', { label: t.tr('AppsLabelEach'), placeholder: '{links|lines}', help: t.tr('AppsHelpEach') }, checkTest)),
            recordFields(service, call, handles, patch)
        ];
    }

    // recordFields
    // How a call uses the records people keep on this server.
    function recordFields(service, call, handles, patch) {
        const host = element('div', 'stolon-stack');
        const inside = [];
        handles.push({ destroy: () => kit.clear(inside, host) });
        const use = { Use: call.Records?.Use || '' };
        function draw() {
            kit.clear(inside, host);
            const { Records: records } = call;
            if (!records) return;
            const saves = records.Use === 'Save';
            host.append(...[
                kit.text(inside, records, 'Store', { label: t.tr('AppsLabelStore'), required: true, placeholder: 'downloads', help: t.tr('AppsHelpStore'), validate: value => (STORE.test(value) ? null : t.tr('AppsErrorRecordsName')) }),
                kit.check(inside, records, 'Shared', t.tr('AppsLabelStoreShared'), null, t.tr('AppsHelpStoreShared')),
                records.Use !== 'Read' && kit.text(inside, records, 'Key', { label: t.tr('AppsLabelRecordKey'), placeholder: 'id', help: t.tr('AppsHelpRecordKey') }),
                ['Join', 'Own', 'Remove'].includes(records.Use) && kit.text(inside, records, 'Match', { label: t.tr('AppsLabelRecordMatch'), placeholder: '{id}', help: t.tr('AppsHelpRecordMatch') }),
                saves && kit.text(inside, records, 'Label', { label: t.tr('DdnsLabelRecordName'), placeholder: '{name}' }),
                saves && pairs(inside, records, 'Data', t.tr('AppsLabelRecordData'), [t.tr('Name'), t.tr('LabelValue')], t.tr('AppsHelpRecordData'))
            ].filter(Boolean));
        }
        draw();
        return fold(handles, 'LabelRecords', 'checklist', !!call.Records,
            kit.select(handles, use, 'Use', t.tr('AppsLabelRecords'), [{ value: '', text: t.tr('ScriptsOptionNothing') }, ...choices(RECORDS)], () => {
                call.Records = use.Use ? newRecords({ Store: service.Calls.find(other => other.Records)?.Records.Store || 'list', Key: 'id', ...call.Records, Use: use.Use }) : null;
                draw();
                patch();
            }), host);
    }

    // ---- Blocks

    // callSelect
    // Which call a block or a tile reads, with a way to add a service when there is none.
    function callSelect(handles, record, label, after, help) {
        const some = callsOf(kit.app().Services).length > 0;
        const field = kit.select(handles, record, 'CallId', t.tr(label), callChoices(), after);
        if (help) field.append(element('div', 'fieldDescription', t.tr(help)));
        return some ? field : element('div', '', field, element('div', 'fieldDescription', t.tr('AppsHelpNoServices')));
    }

    const template = (handles, record, key, label, placeholder, help, after) => kit.text(handles, record, key, { label: t.tr(label), placeholder, help: help && t.tr(help) }, after);

    // symbolField
    // Picks a symbol or none.
    function symbolField(record, after) {
        const picker = kit.symbolPicker(record.Symbol, symbol => {
            record.Symbol = symbol;
            after?.();
            kit.changed();
        });
        return stack(labeled(t.tr('AppsLabelSymbol'), picker.element), button('close', t.tr('AppsButtonNoSymbol'), 'stolon-secondary', () => {
            record.Symbol = '';
            picker.setValue('');
            after?.();
            kit.changed();
        }));
    }
    const stack = (...nodes) => element('div', 'stolon-stack', ...nodes);

    function rowFields(block, handles, redraw) {
        const { Row: row } = block;
        const box = element('div', 'stolon-stack');
        const chart = block.Type === 'Chart';
        const picker = fieldPicker(() => block.CallId, rowIn, box);
        const guess = button('auto_fix_high', t.tr('AppsButtonGuess'), 'stolon-secondary', async () => {
            const call = callOf(block.CallId);
            if (!call) return;
            guess.disabled = true;
            const answer = samples.get(call.Id) || await run(call);
            guess.disabled = false;
            const sample = rowIn(answer);
            if (sample === null || typeof sample !== 'object') {
                said.textContent = answer.Error || t.tr('AppsHelpFieldsNone');
                return;
            }
            const look = guessRow(sample);
            block.Row = chart ? { ...look, Line: '', Badge: '', Facts: [] } : { ...look, Symbol: row.Symbol };
            kit.changed();
            redraw();
        });
        const said = element('div', 'fieldDescription');
        guess.disabled = !block.CallId;
        box.append(...[
            element('div', 'necto-apps-row', guess, said),
            picker.element,
            template(handles, row, 'Title', 'AppsLabelRowTitle', '{name}'),
            template(handles, row, 'Share', chart ? 'WireGuardLabelAmount' : 'AppsLabelShare', chart ? '{size}' : '{progress}', chart ? undefined : 'AppsHelpShare'),
            chart ? template(handles, row, 'Note', 'AppsLabelAmountText', '{size|bytes}') : template(handles, row, 'Line', 'AppsLabelRowLine', '{size|bytes} · {added|ago}', 'AppsHelpFilters'),
            !chart && template(handles, row, 'Badge', 'AppsLabelBadge', '{status|map:4=Busy:Waiting}'),
            !chart && element('div', 'necto-apps-pair', template(handles, row, 'Good', 'AppsLabelGood', '{status} = 6'), template(handles, row, 'Bad', 'AppsLabelBad', '{error}')),
            fold(handles, 'AppsHeaderMoreRow', 'tune', false, ...[
                !chart && template(handles, row, 'Note', 'AppsLabelRowNote', '{message}'),
                template(handles, row, 'Most', 'AppsLabelMost', '100', 'AppsHelpMost'),
                template(handles, row, 'When', 'AppsLabelRowWhen', '{status} != 0', 'AppsHelpWhen'),
                template(handles, row, 'Sort', 'LabelSortBy', '{added}'),
                kit.check(handles, row, 'Descending', t.tr('Descending'), null, t.tr('AppsHelpDescending')),
                !chart && symbolField(row)
            ].filter(Boolean)),
            !chart && pairs(handles, row, 'Facts', t.tr('LabelDetails'), [t.tr('Name'), t.tr('LabelValue')], t.tr('AppsHelpFacts'))
        ].filter(Boolean));
        return { element: box, draw: () => { guess.disabled = !block.CallId; picker.draw(); }, guess };
    }

    function tileFields(block, handles, after) {
        const lights = block.Type === 'Lights';
        return parts(handles, {
            items: block.Tiles, label: t.tr(lights ? 'AppsBlockLights' : 'AppsBlockValues'), add: t.tr(lights ? 'AppsButtonAddLight' : 'AppsButtonAddValue'), most: MOST_PARTS, after,
            make: () => newTile('', { CallId: block.Tiles.at(-1)?.CallId || callsOf(kit.app().Services)[0]?.call.Id || null }),
            render: tile => ({ icon: lights ? 'circle' : 'speed', title: tile.Label || t.tr('Name'), subtitle: tile.Value || callOf(tile.CallId)?.Name || t.tr('None') }),
            fields: (tile, inside, patch) => {
                const box = element('div', 'stolon-stack');
                const picker = fieldPicker(() => tile.CallId, scopeIn, box);
                box.append(...[
                    kit.text(inside, tile, 'Label', { label: t.tr('Name'), maxLength: 80 }, patch),
                    callSelect(inside, tile, 'AppsLabelReads', () => { patch(); picker.draw(); }), picker.element,
                    template(inside, tile, 'Value', 'LabelValue', '{free|bytes}', lights ? 'AppsHelpLightValue' : 'AppsHelpFilters', patch),
                    element('div', 'necto-apps-pair', template(inside, tile, 'Good', 'AppsLabelGood', '{state} = ok'), template(inside, tile, 'Bad', 'AppsLabelBad', '{errors} > 0')),
                    !lights && element('div', 'necto-apps-pair', template(inside, tile, 'Share', 'AppsLabelShare', '{used}'), template(inside, tile, 'Most', 'AppsLabelMost', '{total}')),
                    symbolField(tile)
                ].filter(Boolean));
                return [box];
            }
        });
    }

    // formFields
    // The fields of a form, each with its kind and what it starts with.
    function formFields(action, handles) {
        return parts(handles, {
            items: action.Fields, label: t.tr('AppsLabelFormFields'), help: t.tr('AppsHelpFormFields'), add: t.tr('AppsButtonAddField'), most: MOST_PARTS,
            make: () => newField('field' + (action.Fields.length + 1), t.format('AppsNewFieldName', action.Fields.length + 1)),
            render: field => ({ icon: { LongText: 'notes', Number: 'pin', Choice: 'arrow_drop_down_circle', Switch: 'toggle_on', Picture: 'image', Date: 'event', Hidden: 'visibility_off', Note: 'info', List: 'list' }[field.Kind] || 'text_fields', title: field.Label || field.Key, subtitle: '{' + field.Key + '} · ' + t.tr(FIELDS[field.Kind]) }),
            fields: (field, inside, patch) => {
                const options = pairs(inside, field, 'Options', t.tr('AppsLabelOptions'), [t.tr('LabelValue'), t.tr('Name')]);
                const from = callSelect(inside, field, 'AppsLabelChoicesFrom', null, 'AppsHelpChoicesFrom');
                const value = kit.text(inside, field, 'Value', { label: t.tr('AppsLabelStartsAs'), placeholder: '{name}', help: t.tr('AppsHelpStartsAs') });
                const help = kit.text(inside, field, 'Help', { label: t.tr('AppsLabelHelp') });
                const needed = kit.check(inside, field, 'Required', t.tr('AppsLabelRequired'));
                const follow = () => {
                    const [note, list] = [field.Kind === 'Note', field.Kind === 'List'];
                    [[options, list || field.Kind === 'Choice'], [from, list || field.Kind === 'Choice'], [value, !list], [help, !note && !list], [needed, !note && !list]].forEach(([part, on]) => part.classList.toggle('stolon-hidden', !on));
                };
                follow();
                return [
                    element('div', 'necto-apps-pair',
                        kit.text(inside, field, 'Label', { label: t.tr('Name'), maxLength: 80 }, patch),
                        kit.text(inside, field, 'Key', { label: t.tr('DdnsLabelKey'), required: true, maxLength: 80, help: t.tr('AppsHelpFieldKey'), validate: value => (/^[A-Za-z0-9_-]+$/.test(value) ? null : t.tr('AppsErrorFieldKey')) }, patch)),
                    kit.select(inside, field, 'Kind', t.tr('ProxyColumnType'), choices(FIELDS), () => { follow(); patch(); }), from, options,
                    value, help,
                    kit.text(inside, field, 'When', { label: t.tr('AppsLabelFieldWhen'), placeholder: '{type} = book', help: t.tr('AppsHelpFieldWhen') }),
                    needed, kit.check(inside, field, 'More', t.tr('AppsLabelMoreOptions'), null, t.tr('AppsHelpMoreOptions'))
                ];
            }
        });
    }

    function oneAction(action, handles, patch, onRow) {
        const call = callSelect(handles, action, 'AppsLabelRuns', patch);
        const place = kit.select(handles, action, 'ScreenId', t.tr('AppsLabelScreen'), [{ value: '', text: t.tr('None') }, ...kit.app().Screens.map(screen => ({ value: screen.Id, text: screen.Title }))]);
        const link = kit.text(handles, action, 'Url', { label: t.tr('LabelAddress'), placeholder: 'https://example.com/{id}' });
        const talk = stack(
            formFields(action, handles),
            kit.text(handles, action, 'Ask', { label: t.tr('AppsLabelAsk'), placeholder: t.tr('AppsPlaceholderAsk'), help: t.tr('AppsHelpAsk') }),
            kit.text(handles, action, 'Done', { label: t.tr('AppsLabelDone'), help: t.tr('AppsHelpDone') }));
        const follow = () => {
            [[call, 'Call'], [talk, 'Call'], [place, 'Screen'], [link, 'Link']].forEach(([field, does]) => field.classList.toggle('stolon-hidden', action.Does !== does));
            patch();
        };
        const kinds = kit.select(handles, action, 'Does', t.tr('AppsLabelDoes'), choices(DOES), follow);
        [[call, 'Call'], [talk, 'Call'], [place, 'Screen'], [link, 'Link']].forEach(([field, does]) => field.classList.toggle('stolon-hidden', action.Does !== does));
        return [
            kit.text(handles, action, 'Label', { label: t.tr('Name'), required: true, maxLength: 80 }, patch), kinds, call, place, link, talk,
            element('div', 'necto-apps-pair', kit.select(handles, action, 'Style', t.tr('AppsHeaderStyle'), choices(STYLES)), kit.select(handles, action, 'Audience', t.tr('AppsLabelAudience'), choices(AUDIENCES))),
            ...onRow ? [kit.text(handles, action, 'When', { label: t.tr('AppsLabelActionWhen'), placeholder: '{status} = 6', help: t.tr('AppsHelpWhen') })] : [],
            symbolField(action)
        ];
    }

    function actionList(block, handles, after) {
        const onRow = block.Type === 'Rows';
        return parts(handles, {
            items: block.Actions, label: t.tr(onRow ? 'AppsLabelRowActions' : 'AppsHeaderButtons'), add: t.tr('AppsButtonAddButton'), most: MOST_PARTS, after,
            make: () => newAction(t.format('AppsNewButtonName', block.Actions.length + 1)),
            render: action => ({ icon: 'smart_button', title: action.Label, subtitle: action.Does === 'Call' ? callOf(action.CallId)?.Name || t.tr('None') : t.tr(DOES[action.Does]) }),
            fields: (action, inside, patch) => oneAction(action, inside, patch, onRow)
        });
    }

    // liveFields
    // The settings of a block that shows more than media.
    //
    // Inputs
    // block [object]: The block, which each field changes.
    // handles [Array<object>]: Where the fields' handles are kept.
    // patch [function]: Writes the block's card again.
    // redraw [function]: Draws the block's settings again.
    //
    // Output
    // [Array<HTMLElement>]: The fields.
    function liveFields(block, handles, patch, redraw) {
        const refresh = () => kit.text(handles, block, 'Refresh', { label: t.tr('AppsLabelRefresh'), type: 'number', min: 0, max: 3600, step: 1, empty: 0, help: t.tr('AppsHelpRefresh') });
        const limit = () => kit.text(handles, block, 'Limit', { label: t.tr('AppsLabelLimit'), type: 'number', min: 1, max: 60, step: 1, required: true, empty: 12 });
        const empty = () => kit.text(handles, block, 'Text', { label: t.tr('AppsLabelEmptyText'), help: t.tr('AppsHelpEmptyText') });
        switch (block.Type) {
            case 'Rows':
            case 'Chart': {
                const row = rowFields(block, handles, redraw);
                const call = callSelect(handles, block, 'AppsLabelReads', () => {
                    patch();
                    row.draw();
                    // A list with no look yet takes one from the first row at once.
                    const picked = callOf(block.CallId);
                    if (picked && !block.Row.Title && (readsOnly(picked) || picked.ItemsAt)) row.guess.click();
                });
                return block.Type === 'Chart' ? [call, kit.select(handles, block, 'Chart', t.tr('AppsLabelChart'), choices(CHARTS)), row.element, refresh()] : [
                    call, kit.select(handles, block, 'View', t.tr('AppsLabelItemPage'), choices(VIEWS)), row.element, actionList(block, handles, patch),
                    kit.check(handles, block, 'Searchable', t.tr('AppsLabelSearchable')), kit.check(handles, block, 'Finds', t.tr('AppsLabelFinds'), null, t.tr('AppsHelpFinds')), empty(), refresh()
                ];
            }
            case 'Lights':
            case 'Values':
                return [tileFields(block, handles, patch), refresh()];
            case 'Actions':
                return [actionList(block, handles, patch)];
            case 'Form': {
                if (!block.Actions.length) block.Actions.push(newAction(t.tr('ButtonSend'), { Style: 'Primary' }));
                return [area(handles, block, 'Text', { label: t.tr('AppsLabelIntro'), rows: 2 }, patch), ...oneAction(block.Actions[0], handles, patch, false)];
            }
            case 'Sessions':
                return [kit.select(handles, block, 'Show', t.tr('LabelShow'), choices(SESSIONS), patch), element('div', 'fieldDescription', t.tr('AppsHelpSessions')), refresh()];
            case 'Activity':
            case 'Bookmarks':
                return [limit(), ...block.Type === 'Activity' ? [refresh()] : []];
            case 'Server':
            case 'Tasks':
                return [refresh()];
            case 'Clock': {
                const until = kit.dateField(handles, block, 'Until', t.tr('AppsLabelUntil'), t.tr('AppsHelpUntil'));
                return [until, kit.text(handles, block, 'Text', { label: t.tr('LabelTypeText'), maxLength: 80 })];
            }
            default:
                return [];
        }
    }

    // blockEnds
    // The settings every block has: how wide it is and who sees it.
    function blockEnds(block, handles, adminOnly) {
        const width = kit.select(handles, block, 'Width', t.tr('AppsLabelWidth'), choices(WIDTHS));
        return [element('div', 'necto-apps-pair', width, ...adminOnly ? [] : [kit.select(handles, block, 'Audience', t.tr('AppsLabelAudience'), choices(AUDIENCES))]), element('div', 'fieldDescription', t.tr(adminOnly ? 'AppsHelpAdminBlock' : 'AppsHelpWidth'))];
    }

    // playerFields
    // How the player behaves, and which of its controls it leaves out.
    function playerFields(app, handles) {
        const hidden = createChipSelect({
            value: app.Player.Hidden.map(tool => ({ value: tool, label: t.tr(TOOLS[tool]) })), options: choices(TOOLS).map(option => ({ value: option.value, label: option.text })), placeholder: t.tr('Search'), removeText: t.tr('ButtonRemove'),
            onChange: values => {
                app.Player.Hidden = values.map(String);
                kit.changed();
            }
        });
        return [
            kit.check(handles, app.Player, 'Rewind', t.tr('AppsLabelRewind'), null, t.tr('AppsHelpRewind')),
            element('div', 'necto-apps-pair', kit.select(handles, app.Player, 'Intros', t.tr('AppsLabelIntros'), choices(INTROS)), kit.select(handles, app.Player, 'Next', t.tr('HeaderNextEpisode'), choices(NEXTS))),
            labeled(t.tr('AppsLabelHiddenTools'), kit.keep(handles, hidden))
        ];
    }

    // pickBlock
    // Shows every block with what it is for, and gives the one selected.
    //
    // Inputs
    // more [Array<Array>]: The components that can be added, as groups of a title and its tiles, each { value, label, icon, about, disabled }, with a remove of { value, label } on one that can be deleted.
    //
    // Output
    // [Promise<string>]: The block's kind or the component's value, or null.
    function pickBlock(more) {
        return new Promise(resolve => {
            const { field, host, draw } = blockTiles(more, value => {
                picked = value;
                panel.close();
            });
            let picked = null;
            draw();
            const panel = openSidecar({ title: t.tr('AppsButtonAddBlock'), body: element('div', 'stolon-stack', field, host), size: 'large', autofocus: field.querySelector('input'), onClose: () => resolve(picked) });
        });
    }

    function blockTiles(more, pick) {
        const search = kit.searchField(t.tr('Search'));
        const host = element('div', 'stolon-stack');
        const kinds = Object.entries(GROUPS).map(([title, types]) => [t.tr(title), types.map(type => {
            const kind = BLOCK_TYPES.find(entry => entry.type === type);
            return { value: type, label: t.tr(kind.name), icon: kind.icon, about: t.tr(`AppsAbout${type}`) };
        })]);
        kinds.push(...more);
        function draw() {
            const term = search.input.value.trim().toLowerCase();
            const groups = kinds.map(([title, tiles]) => [title, tiles.filter(tile => (tile.label + ' ' + (tile.about || '')).toLowerCase().includes(term))]).filter(([, tiles]) => tiles.length);
            host.replaceChildren(...groups.length ? groups.map(([title, tiles]) => {
                const group = element('div', 'necto-apps-field', element('div', 'necto-apps-label', title), element('div', 'necto-apps-kinds', ...tiles.map(tile => {
                    const icon = element('span', 'material-icons', tile.icon);
                    icon.setAttribute('aria-hidden', 'true');
                    const made = element('button', 'necto-apps-kind', icon, element('span', '', element('b', '', tile.label), ...tile.about ? [element('span', 'fieldDescription', tile.about)] : []));
                    Object.assign(made, { type: 'button', disabled: !!tile.disabled });
                    made.addEventListener('click', () => pick(tile.value));
                    if (!tile.remove) return made;
                    const symbol = element('span', 'material-icons', 'delete');
                    symbol.setAttribute('aria-hidden', 'true');
                    const remove = element('button', 'necto-apps-kind-remove', symbol);
                    Object.assign(remove, { type: 'button', title: tile.remove.label, ariaLabel: tile.remove.label });
                    remove.addEventListener('click', () => pick(tile.remove.value));
                    return element('div', 'necto-apps-kind-pair', made, remove);
                })));
                group.setAttribute('role', 'group');
                group.setAttribute('aria-label', title);
                return group;
            }) : [element('div', 'stolon-empty-section', t.tr('AppsEmptyKinds'))]);
        }
        search.input.addEventListener('input', draw);
        return { field: search.element, host, draw };
    }

    // serviceMenu
    // The button that adds a service: an empty one, a shared list, or the services in a file.
    function serviceMenu(onPick) {
        return createOverflowMenu({
            text: t.tr('AppsButtonAddService'), label: t.tr('AppsButtonAddService'), align: 'start', onSelect: onPick,
            items: [{ value: 'New', label: t.tr('AppsButtonNewService'), icon: 'webhook' }, { value: 'List', label: t.tr('AppsPresetRecords'), icon: 'checklist' }, { value: 'File', label: t.tr('AppsButtonFromFile'), icon: 'upload_file' }]
        });
    }

    return { describeService, serviceFields, liveFields, blockEnds, playerFields, pickBlock, serviceMenu };
}
