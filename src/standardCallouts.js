// standardCallouts.js
// The canonical STAT / ASAP / Special Needs bullet text used on every
// non-OOS SCH card. Imported by both the editor (as defaults for empty fields)
// and the backfill scripts.
// The COVID STATUS callout was retired in Dec 2026 (no longer required to display).

export const STANDARD_STAT_BULLETS = [
  'Contact the department for approval to add to the schedule, then send an Add-On email to the DL.',
  '"STAT" must be on a valid order (5 criteria). Ask if it has STAT.',
  "If no open slot, obtain approval to double-book (except THAllen) or refer to another location. Document the approving person's name in RAD Notes.",
  'Inform the caller of potential delay. Send an Add-On email to the facility and call the radiology department for a heads-up.'
];

export const STANDARD_ASAP_BULLETS = [
  "For same-day scheduling, obtain department permission. Document the approving person's name in RAD Notes and send an Add-On email.",
  "If it's 2:00 p.m. or later and the caller wants the next day before 10:00 a.m., obtain department permission. Document approver in RAD Notes and send an Add-On email.",
  "If it's 2:00 p.m. or later and the caller wants the next day after 10:00 a.m., schedule the appointment, call the department, and send an Add-On email.",
  'Valid order (5 criteria) must be faxed in with NO failed MN, an Add-On email sent, and the procedure must not require authorization. For modalities requiring auth, ASAP is typically 48 business hours unless permission is granted.'
];

export const STANDARD_SPECIAL_NEEDS_BULLETS = [
  'If answered yes, note the required assistance in RAD Notes: wheelchair, lift, interpreter, limited range of motion, cane, etc.',
  'For lift or interpreter, send an Add-On email.'
];
