// Unit tests for lib/welcomeEmail.ts. Run: node scripts/test-welcome-email.mjs
// Uses in-memory fakes only — no real emails, no Supabase.
import assert from 'node:assert';
import {
  ensureWelcomeEmailOnce,
  isEmailMismatch,
  welcomeEmailHtml,
} from '../lib/welcomeEmail.ts';

// Fake profiles table with an atomic claim, mirroring
// update ... set welcome_email_sent_at = token where id = ? and
// welcome_email_sent_at is null.
function makeStore(initial) {
  const rows = new Map(Object.entries(initial));
  const sent = [];
  let failNextSend = false;
  const deps = {
    claim: async (userId) => {
      const row = rows.get(userId);
      if (!row) return { claimed: false, reason: 'profile_missing' };
      if (row.welcome_email_sent_at) {
        return { claimed: false, reason: 'already_sent' };
      }
      const claimToken = new Date().toISOString() + Math.random();
      row.welcome_email_sent_at = claimToken;
      return { claimed: true, claimToken, email: row.email, name: row.name };
    },
    release: async (userId, claimToken) => {
      const row = rows.get(userId);
      if (row && row.welcome_email_sent_at === claimToken) {
        row.welcome_email_sent_at = null;
      }
    },
    send: async (email, name) => {
      if (failNextSend) {
        failNextSend = false;
        throw new Error('provider down');
      }
      sent.push({ email, name });
    },
  };
  return { rows, sent, deps, failNext: () => (failNextSend = true) };
}

// 1. New signup: exactly one email, second call (later login) no email.
{
  const s = makeStore({
    u1: { email: 'new@example.com', name: 'New User', welcome_email_sent_at: null },
  });
  const first = await ensureWelcomeEmailOnce('u1', s.deps);
  const second = await ensureWelcomeEmailOnce('u1', s.deps);
  assert.equal(first.status, 'sent');
  assert.equal(second.status, 'already_sent');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].email, 'new@example.com');
}

// 2. Existing backfilled user/admin: never emailed again.
{
  const s = makeStore({
    admin: {
      email: 'admin@example.com',
      name: 'Admin',
      welcome_email_sent_at: '2026-12-28T00:00:00Z',
    },
  });
  const result = await ensureWelcomeEmailOnce('admin', s.deps);
  assert.equal(result.status, 'already_sent');
  assert.equal(s.sent.length, 0);
}

// 3. Race / double callback: concurrent calls send only once.
{
  const s = makeStore({
    u2: { email: 'race@example.com', name: 'Race', welcome_email_sent_at: null },
  });
  const results = await Promise.all([
    ensureWelcomeEmailOnce('u2', s.deps),
    ensureWelcomeEmailOnce('u2', s.deps),
    ensureWelcomeEmailOnce('u2', s.deps),
  ]);
  assert.equal(results.filter((r) => r.status === 'sent').length, 1);
  assert.equal(s.sent.length, 1);
}

// 4. Send failure releases the claim so a retry can succeed, still once.
{
  const s = makeStore({
    u3: { email: 'retry@example.com', name: 'Retry', welcome_email_sent_at: null },
  });
  s.failNext();
  const failed = await ensureWelcomeEmailOnce('u3', s.deps);
  assert.equal(failed.status, 'send_failed');
  assert.equal(s.rows.get('u3').welcome_email_sent_at, null);
  const retried = await ensureWelcomeEmailOnce('u3', s.deps);
  assert.equal(retried.status, 'sent');
  assert.equal(s.sent.length, 1);
}

// 5. Missing profile: no send.
{
  const s = makeStore({});
  const result = await ensureWelcomeEmailOnce('ghost', s.deps);
  assert.equal(result.status, 'profile_missing');
  assert.equal(s.sent.length, 0);
}

// 6. Authenticated-email mismatch checks (endpoint anti-spam guard).
assert.equal(isEmailMismatch('a@example.com', 'b@example.com'), true);
assert.equal(isEmailMismatch('a@example.com', 'A@example.com'), false);
assert.equal(isEmailMismatch('a@example.com', ''), false);
assert.equal(isEmailMismatch('a@example.com', undefined), false);
assert.equal(isEmailMismatch(null, 'b@example.com'), true);

// 7. Name is HTML-escaped in the email body.
assert.ok(welcomeEmailHtml('<script>x</script>').includes('&lt;script&gt;'));
assert.ok(!welcomeEmailHtml('<b>x</b>').includes('<strong><b>'));

console.log('welcome-email tests: all passed');
