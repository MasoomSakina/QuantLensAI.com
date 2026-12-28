// Welcome email must be sent exactly once per user (first signup), never
// on every login. The database claim is the gate: profiles.welcome_email_sent_at
// is atomically set only where it is still null (see
// supabase/migrations/20261228_welcome_email_once.sql, which backfills all
// existing profiles so existing users/admin never receive it again).
// This module is the pure orchestration so it can be unit-tested with fakes;
// the Supabase/Resend wiring lives in lib/serverWelcomeEmail.ts.

export type WelcomeClaim =
  | { claimed: true; claimToken: string; email: string; name: string }
  | {
      claimed: false;
      reason: 'already_sent' | 'not_configured' | 'profile_missing';
    };

export interface WelcomeEmailDeps {
  // Atomically claim the one welcome email for this user. Implementations
  // must only succeed for one caller, even under concurrent calls.
  claim: (userId: string) => Promise<WelcomeClaim>;
  // Undo a claim (only the claim identified by claimToken) so a later
  // attempt can retry after a send failure.
  release: (userId: string, claimToken: string) => Promise<void>;
  send: (email: string, name: string) => Promise<void>;
}

export type WelcomeEmailResult =
  | { status: 'sent' }
  | { status: 'already_sent' | 'not_configured' | 'profile_missing' }
  | { status: 'send_failed'; error: string };

export async function ensureWelcomeEmailOnce(
  userId: string,
  deps: WelcomeEmailDeps
): Promise<WelcomeEmailResult> {
  const claim = await deps.claim(userId);
  if (!claim.claimed) {
    return { status: claim.reason };
  }
  try {
    await deps.send(claim.email, claim.name);
    return { status: 'sent' };
  } catch (err) {
    // Release our claim so the next signup/confirmation attempt can retry,
    // instead of marking the user as welcomed when no email went out.
    try {
      await deps.release(userId, claim.claimToken);
    } catch {
      // If release also fails the claim stays set; that fails closed
      // (no duplicate emails) rather than spamming on every login.
    }
    return {
      status: 'send_failed',
      error: err instanceof Error ? err.message : 'Welcome email send failed',
    };
  }
}

// The endpoint must only ever email the authenticated caller. A body email
// that differs from the authenticated user's email is a mismatch.
export function isEmailMismatch(
  authenticatedEmail: string | null | undefined,
  requestedEmail: unknown
): boolean {
  if (typeof requestedEmail !== 'string' || !requestedEmail.trim()) {
    return false;
  }
  if (!authenticatedEmail) return true;
  return requestedEmail.trim().toLowerCase() !== authenticatedEmail.trim().toLowerCase();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function welcomeEmailHtml(displayName: string): string {
  const safeName = escapeHtml(displayName || 'Investor');
  return `
        <div style="background-color: #060B13; color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; border-radius: 8px; max-width: 600px; margin: auto; border: 1px solid #1E3A4C;">
          <h2 style="color: #10D692; margin-top: 0;">QuantLensAI Access Granted</h2>
          <p style="font-size: 15px; color: #94A3B8;">Hello <strong>${safeName}</strong>,</p>
          <p style="font-size: 14px; line-height: 1.6; color: #E2E8F0;">
            Your institutional portal credentials have been successfully authenticated. You now have real-time visibility into active capital governance, rolling FIFO execution ledgers, and dynamic drawdown stress metrics.
          </p>
          <div style="margin: 30px 0; padding: 20px; background-color: #0F1B29; border-radius: 6px; border: 1px solid #1E3A4C;">
            <p style="margin: 0; font-size: 12px; color: #1AD1D7; font-family: monospace; text-transform: uppercase;">Portal Security Notice</p>
            <p style="margin: 5px 0 0 0; font-size: 13px; color: #94A3B8;">Account authenticated with strict UTC audit logging and isolated session parameters.</p>
          </div>
          <p style="font-size: 12px; color: #64748B; border-top: 1px solid #1E3A4C; padding-top: 20px;">
            &copy; 2026 QuantLensAI Research Team. All rights reserved.
          </p>
        </div>
      `;
}
