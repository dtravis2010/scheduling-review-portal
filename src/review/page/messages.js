// src/review/page/messages.js — banner texts and shared element ids of the Edit exams page.

export const PANEL_ID = 'section-panel';
export const tabId = (page) => `section-tab-${page}`;

export const CONNECTION_ERROR_MSG = 'Lost the connection to the guidance. Reload the page to reconnect. If it keeps happening, tell the portal owner.';
export const LINKS_ERROR_MSG = 'Couldn\u2019t load the facility list. Saving cards, copying an answer to the matching card and \u201cRebuild every card\u201d under Facilities are off, because saving without that list would remove the facility links from the card. Reload the page. If it keeps happening, tell the portal owner.';
export const PUBLISH_ERROR_MSG = 'Couldn\u2019t load which cards are approved and sent to SharePoint. \u201cChanged since last sent\u201d, approvals and the file of approved changes may be wrong until you reload the page. If it keeps happening, tell the portal owner.';
export const BOT_STATE_ERROR_MSG = 'Couldn\u2019t load the record of what the bot already has, so Export for bot is off. Reload the page. If it keeps happening, tell the portal owner.';
export const OOS_ERROR_MSG = 'Couldn\u2019t load the out of scope list. Export for bot is off, because the file would leave that list out. Reload the page. If it keeps happening, tell the portal owner.';
