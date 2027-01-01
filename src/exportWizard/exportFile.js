// exportFile.js — the files the panel downloads, and what they are called.
//
// The rows come from buildBotPayload (src/botExport.js); what goes in each
// file comes from mergeWithList (src/publish/botListMerge.js). Neither is
// repeated here.
import { heldToCsv } from '../publish/botListMerge.js';

export const exportFileNames = (exportDate) => ({
  upload: `Bot_Rows_${exportDate}.json`,
  undo: `Bot_Rows_${exportDate}_UNDO.json`,
  held: `Bot_Rows_${exportDate}_to_check.csv`,
  newRows: `Bot_Rows_${exportDate}_new_exams.json`,
  newRowsUndo: `Bot_Rows_${exportDate}_new_exams_UNDO.json`,
});

/** Every file, as [name, text, type], in the order they are offered. */
export const exportFiles = (merged, exportDate) => {
  const n = exportFileNames(exportDate);
  const json = (v) => JSON.stringify(v);
  return {
    upload: [n.upload, json(merged.payload), 'application/json'],
    undo: [n.undo, json(merged.rollback), 'application/json'],
    held: [n.held, heldToCsv(merged.held), 'text/csv'],
    newRows: [n.newRows, json(merged.newRows), 'application/json'],
    newRowsUndo: [n.newRowsUndo, json(merged.newRowsRollback), 'application/json'],
  };
};

export const downloadText = (text, fileName, type) => {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
