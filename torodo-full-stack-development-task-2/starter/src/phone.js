// Indian mobile numbers. booking-rules.md section 4.
// Customers type the same number in many ways; we always store 10 digits.

/** Returns the 10-digit mobile number, or null if the text is not a valid Indian mobile number. */
export function normalisePhone(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.replace(/[ -]/g, '');
  if (s.startsWith('+91')) {
    s = s.slice(3);
  } else if (s.length === 12 && s.startsWith('91')) {
    s = s.slice(2);
  } else if (s.length === 11 && s.startsWith('0')) {
    s = s.slice(1);
  }
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}
