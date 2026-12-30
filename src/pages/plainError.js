// plainError.js — why a save failed, in words a supervisor can act on.
// Our own errors (audit.js) already read plainly and carry no code; database
// errors carry one. The original is always logged to the console by the caller.

const BY_CODE = {
  'permission-denied': 'The site was not allowed to make this change.',
  unavailable: 'The site could not reach the saved guidance. Check your connection and try again.',
  'deadline-exceeded': 'It took too long. Check your connection and try again.',
  'resource-exhausted': 'The site has reached its limit for now. Try again later.',
};

export const plainError = (e) => {
  const code = String(e?.code || '').replace(/^firestore\//, '');
  if (code) return BY_CODE[code] || 'Something went wrong. Try again.';
  return e?.message || 'Something went wrong. Try again.';
};
