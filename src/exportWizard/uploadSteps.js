// uploadSteps.js — the hand-off after the download, as text. The page and the
// "Copy these steps" button both use it, so they can't drift apart.
import { plural } from './words.js';

export const FLOW_NAME = 'Load THR Scheduling Knowledge (upload JSON)';

export const uploadSteps = (fileName) => [
  `In Power Automate, open the flow named "${FLOW_NAME}".`,
  `Upload the file ${fileName} to it.`,
  'Tell the site owner the file is uploaded, so the site’s record of the bot’s list can be updated. Keep the file: the site owner needs it for that.',
];

export const willChange = (rowCount) => [
  `${plural(rowCount, 'row')} in the file: each one replaces the matching row in the bot’s list, field for field.`,
  'Every field that is in the file is written over, including anything changed there by hand since the last upload.',
];

export const willNotChange = () => [
  'Rows that are not in the file stay as they are. An exam you deleted from this site stays in the bot’s list.',
  'Rules, reference terms and facility records are not in the file, so they are not touched.',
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
