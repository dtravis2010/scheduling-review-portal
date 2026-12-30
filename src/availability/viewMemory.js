// src/availability/viewMemory.js: keeps the choices made on this page while
// the site stays open, so going to a card to fix it and coming back does not
// lose the place in the list.
import { NO_FILTERS } from './overviewData';

const START = { layout: 'all', page: 'SCH', facility: '', filters: NO_FILTERS };
let saved = START;

export const recallView = () => saved;
export const rememberView = (view) => { saved = view; };
export const forgetView = () => { saved = START; };
