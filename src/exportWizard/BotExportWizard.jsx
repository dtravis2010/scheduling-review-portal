// src/exportWizard/BotExportWizard.jsx — the guided "Export for bot" panel.
//
// Props (fixed; the Edit / Review page passes exactly these):
//   open              boolean: show the panel
//   onClose           () => void
//   dbProcedures      array of card documents (Firestore `procedures`)
//   oosProcedures     map of out-of-scope documents (Firestore `oosProcedures`)
//   botPublishState   map of { publishedHash } by bot row key (Firestore `botPublishState`)
//   ready             boolean: false while the cards are still loading
//
// PLACEHOLDER: the export work replaces this body.
export default function BotExportWizard({ open }) {
  if (!open) return null;
  return null;
}
