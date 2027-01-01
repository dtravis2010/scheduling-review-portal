// uploadSteps.js — the hand-off after the download, as text. The page and the
// "Copy these steps" button both use it, so they can't drift apart.
import { plural } from './words.js';

export const FLOW_NAME = 'Load THR Scheduling Knowledge (upload JSON)';
export const LIST_NAME = 'THR Scheduling Knowledge';

export const uploadSteps = (fileName) => [
  `In Power Automate, open the flow named "${FLOW_NAME}".`,
  `Upload the file ${fileName} to it.`,
  'Keep the undo file. Uploading it to the same flow puts those rows back as they were.',
  'Send the site owner the list of things to check (and the new exams file, if there is one). They were not sent.',
];

export const willChange = (rowCount) => [
  `${plural(rowCount, 'row')} in the bot’s list get what the cards add: new names, and card text that keeps every line the list already has.`,
  'Nothing is removed from the list. Only the fields in the file are written.',
];

export const willNotChange = () => [
  'Where the cards and the list disagree (facilities, facility notes, text the card no longer has), the list stays as it is until the site owner decides.',
  'New exams are not in the file. Rules, reference terms and facility records are not touched.',
];

export const stepsAsText = ({ fileName, rowCount }) => [
  'Update the bot’s list',
  '',
  ...uploadSteps(fileName).map((s, i) => `${i + 1}. ${s}`),
  '',
  'What will change:',
  ...willChange(rowCount).map((s) => `- ${s}`),
  '',
  'What will not change:',
  ...willNotChange().map((s) => `- ${s}`),
].join('\n');
