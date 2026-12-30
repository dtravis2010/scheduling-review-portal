// src/availability/AvailabilityOverview.jsx — "Where exams are offered": every
// exam against every facility, at a glance.
//
// Props (fixed; the Edit / Review page passes exactly these):
//   dbProcedures   array of card documents (Firestore `procedures`)
//   entityLinks    map of facility code -> { sch, cr } (the list of facilities)
//   ready          boolean: false while the cards or facilities are still loading
//   onEditExam     (baseName, page) => void: open that exam's card editor
//                  (page is 'SCH' or 'CR')
//
// PLACEHOLDER: the overview work replaces this body.
export default function AvailabilityOverview() {
  return null;
}
