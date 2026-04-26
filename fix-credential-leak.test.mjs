const CREDENTIAL_KEYS = ['opencodePassword', 'opencodeUsername', 'opencodeToken'];

function sanitizeNotes(notes) {
  if (!notes) return notes;
  return Object.fromEntries(
    Object.entries(notes).filter(([k]) => !CREDENTIAL_KEYS.includes(k))
  );
}

const notes = { opencodePassword: 'secret', opencodeUsername: 'user', opencodeToken: 'tok', other: 'keep' };
const sanitized = sanitizeNotes(notes);
const leaks = CREDENTIAL_KEYS.filter(k => k in sanitized);
if (leaks.length !== 0) {
  console.error('FAIL (post-fix): credentials still leak —', leaks.join(', '));
  process.exit(1);
}
if (sanitized.other !== 'keep') {
  console.error('FAIL (post-fix): non-sensitive keys were stripped');
  process.exit(1);
}
if (sanitizeNotes(null) !== null) {
  console.error('FAIL (post-fix): null notes not preserved');
  process.exit(1);
}
console.log('PASS (post-fix): credentials stripped, other keys preserved, null preserved');
