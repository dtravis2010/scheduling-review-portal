// oosDownload.js — the out-of-scope card as a file for SharePoint.
//
// Writes TWO items so both tabs of the SharePoint reference site show the list:
//   - OUT_OF_SCOPE_PROCEDURES_SCH  (Scheduling tab)
//   - OUT_OF_SCOPE_PROCEDURES_CR   (Clinical Review tab)
// Both carry the same card in Scheduling_x0020_Instructions (project
// convention: the _SCH / _CR ending on Procedure tells them apart, and
// Clinical_x0020_Review_x0020_Notes is always empty).

import { buildOOSCardHTML } from '../cardBuilder';

export const oosCardItems = (oosProcedures) => {
  const list = Object.values(oosProcedures || {})
    .map((p) => ({ name: p.name, modalityId: p.modalityId || 1 }));
  const baseItem = {
    Entity0Id: 24,
    ModalityId: 1,
    Scheduling_x0020_Instructions: buildOOSCardHTML(list),
    Clinical_x0020_Review_x0020_Notes: '',
  };
  return [
    { ...baseItem, Procedure: 'OUT_OF_SCOPE_PROCEDURES_SCH' },
    { ...baseItem, Procedure: 'OUT_OF_SCOPE_PROCEDURES_CR' },
  ];
};

// Returns the name of the file it downloaded.
export const downloadOosCard = (oosProcedures) => {
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `Update_OOS_Consolidated_${stamp}.json`;
  const blob = new Blob([JSON.stringify(oosCardItems(oosProcedures), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return fileName;
};
