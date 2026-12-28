// necto_app_buttons.js
// The buttons whose look an app chooses, wherever they are, and what they share.

import { ask, go, h, icon, layout, t } from './core.js?v={{VERSION}}';

// appButton
// A button in the look the app gives it. Its name is always there for a screen reader.
//
// Inputs
// kind [string]: Which button it is, by the name the app keeps.
// symbol [string]: Its icon.
// label [string]: Its name.
// act [function|string]: What it does, or the address it opens.
// look [string]: What it shows, over the app's own choice.
// text [string]: A shorter text to show in place of its name.
//
// Output
// [HTMLElement]: The button.
export function appButton(kind, symbol, label, act, look, text = label) {
    const own = layout.Buttons?.find(entry => entry.Button === kind) || { Narrow: 'Both', Wide: 'Both', Style: 'Secondary' };
    const asks = own.Style === 'Destructive' && symbol !== 'trash';
    const href = typeof act === 'string' && act;
    const outside = href && !href.startsWith('#');
    const open = href ? () => (outside ? window.open(href, '_blank', 'noopener') : go(href)) : act;
    const shared = { className: 'button ' + own.Style.toLowerCase() + ' narrow-' + (look || own.Narrow).toLowerCase() + ' wide-' + (look || own.Wide).toLowerCase(), title: label, 'aria-label': label };
    return href && !asks
        ? h('a', { ...shared, href, target: outside && '_blank', rel: outside && 'noopener' }, icon(symbol), h('span', {}, text))
        : h('button', { ...shared, type: 'button', onclick: asks ? asking(label, open) : open }, icon(symbol), h('span', {}, text));
}

// asking
// Has a button ask first. Deleting a download always asks by itself.
export function asking(label, act) {
    return act && (async event => { if (await ask(t('AskFirst', label), '', label)) act(event); });
}

// askDelete
// Asks before a download is deleted.
export async function askDelete(record, remove) {
    if (await ask(t('AskFirst', t('DeleteDownload')), record.item.Name, t('Delete'))) remove(record.id);
}

// filled
// Fills a button from its start as far as an item was played.
export function filled(button, share) {
    button.classList.add('filled');
    button.style.setProperty('--share', Math.round(Math.min(Math.max(share, 0), 1) * 100) + '%');
    return button;
}

// stackWhenTight
// Puts Play on a row of its own when the buttons do not fit on one, so none is left alone on the next.
export function stackWhenTight(actions) {
    if (document.documentElement.dataset.buttonRows !== 'Auto') return actions;
    const fit = () => {
        actions.classList.remove('stacked');
        const { firstElementChild: first, lastElementChild: last } = actions;
        actions.classList.toggle('stacked', !!first && last.offsetTop > first.offsetTop + first.offsetHeight / 2);
    };
    new ResizeObserver(fit).observe(actions);
    new MutationObserver(fit).observe(actions, { childList: true });
    return actions;
}
