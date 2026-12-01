// Prints the email configuration status WITHOUT revealing the password. Usage: node scripts/email-status.js
const e = require('../email');
const set = !!(process.env.GMAIL_APP_PASSWORD || '').trim();
console.log('GMAIL_APP_PASSWORD in this environment:', set ? 'set' : 'NOT set');
if (set) {
  console.log('looks like a Gmail app password (16 letters, spaces ignored):', e.looksLikeAppPassword() ? 'yes' : 'NO');
  console.log('previously rejected by Gmail (535):', e.isRejected() ? 'YES (same value, will not be retried)' : 'no');
}
console.log('status:', e.status(), '| sends from jiggytalluri@gmail.com | landlord alerts to', e.landlordEmail());
process.exit(e.status() === 'on' ? 0 : e.status() === 'off' ? 3 : 4);
