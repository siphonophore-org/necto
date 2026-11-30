// necto.js
// The page the menu opens. It builds Stolon's tool app with every Necto tool, the dashboard first.

import * as nectoModule from './configurationpage?name=necto_shared.js';

// default
// Builds the Necto page: the tool app with every tool in its sidebar.
//
// Inputs
// view [HTMLElement]: The Necto page.
export default function (view) {
    nectoModule.createNectoApp(view);
}
