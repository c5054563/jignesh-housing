// Sends ONE real test email to the landlord notify address (LANDLORD_NOTIFY_EMAIL in .env), from jiggytalluri@gmail.com, through the same Gmail SMTP code the server uses.
// Needs GMAIL_APP_PASSWORD in the environment (never stored on disk). Usage: node scripts/send-test-email.js
const fs = require('fs'), path = require('path');
const emailer = require('../email');
if (emailer.status() === 'off') { console.log('GMAIL_APP_PASSWORD is not set: email is OFF, nothing sent.'); process.exit(0); }
if (emailer.status() === 'rejected') { console.log('Gmail already rejected this GMAIL_APP_PASSWORD (535): not retrying. Set a new app password first.'); process.exit(4); }
const pub = (() => { try { return fs.readFileSync(path.join(__dirname, '..', 'PUBLIC_URL.txt'), 'utf8').trim(); } catch { return ''; } })();
const conv = { id: 0, name: 'Test Tenant', email: 'jiggytalluri@gmail.com', phone: '+44 7923 471703' };
const prop = { title: 'Studio / one-bed flat, S3 9PE', postcode: 'S3 9PE', priceLabel: '£750 pcm' };
const msgs = [{ id: 0, sender: 'tenant', kind: 'viewing', meta: { availability: 'Example: weekday evenings after 6pm' }, body: 'This is a test email from your Khan Properties website. Email notifications are switched on and working. You can ignore this message.', created_at: new Date().toISOString() }];
const mail = emailer.buildLandlordEmail({ conv, prop, msgs, adminUrl: `${pub}/admin` });
mail.subject = '[Test] Khan Properties email notifications are on';
console.log('Sending test email to', mail.to, 'from jiggytalluri@gmail.com');
emailer.send(mail).then(info => {
  console.log('SMTP accepted:', JSON.stringify(info.accepted), 'rejected:', JSON.stringify(info.rejected));
  console.log('SMTP response:', info.response);
  console.log('Message-ID:', info.messageId);
}).catch(e => { console.error('SEND FAILED:', emailer.scrub(e.message), e.code || '', e.responseCode || ''); process.exit(1); });
