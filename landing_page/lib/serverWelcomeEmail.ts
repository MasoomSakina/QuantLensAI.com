import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import {
  ensureWelcomeEmailOnce,
  welcomeEmailHtml,
  type WelcomeClaim,
  type WelcomeEmailResult,
} from '@/lib/welcomeEmail';

// Server-only wiring for the once-per-user welcome email. Callers must have
// already authenticated the user server-side (Bearer token verified with
// Supabase Auth, or the OAuth callback's exchanged session user). The
// recipient is always taken from the profile row, never from request input.
//
// Fail-closed rules:
// - Missing server env or missing welcome_email_sent_at column (migration
//   not run yet) => no email is sent, a warning is logged. Never fall back
//   to sending on every login.
// - Existing users are backfilled by the migration, so their claim fails
//   with already_sent and no email goes out on login.

function serviceClient(): SupabaseClient | null {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) return null;
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
}

export async function ensureWelcomeEmailForUser(user: {
  id: string;
  email?: string | null;
  name?: string | null;
}): Promise<WelcomeEmailResult> {
  const supabase = serviceClient();
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!supabase || !apiKey || apiKey === 'your_resend_api_key') {
    console.warn(
      '[welcome-email] Server email env not configured; not sending welcome email.'
    );
    return { status: 'not_configured' };
  }

  const claim = async (userId: string): Promise<WelcomeClaim> => {
    const claimToken = new Date().toISOString();
    // Atomic claim: only the caller that flips null -> timestamp wins.
    const { data, error } = await supabase
      .from('profiles')
      .update({ welcome_email_sent_at: claimToken })
      .eq('id', userId)
      .is('welcome_email_sent_at', null)
      .select('id, email, name')
      .maybeSingle();

    if (error) {
      // Most likely the migration has not been run yet (column missing).
      // Fail closed: send nothing rather than emailing on every login.
      console.warn(
        '[welcome-email] Claim failed (migration run?): ' + error.message
      );
      return { claimed: false, reason: 'not_configured' };
    }
    if (!data) {
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', userId)
        .maybeSingle();
      return {
        claimed: false,
        reason: existing ? 'already_sent' : 'profile_missing',
      };
    }
    const email = String(data.email || user.email || '').trim();
    if (!email) {
      await release(userId, claimToken);
      return { claimed: false, reason: 'profile_missing' };
    }
    return {
      claimed: true,
      claimToken,
      email,
      name: String(data.name || user.name || email.split('@')[0]),
    };
  };

  const release = async (userId: string, claimToken: string) => {
    await supabase
      .from('profiles')
      .update({ welcome_email_sent_at: null })
      .eq('id', userId)
      .eq('welcome_email_sent_at', claimToken);
  };

  const send = async (email: string, name: string) => {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
      from: 'QuantLensAI <onboarding@resend.dev>',
      to: email,
      subject: 'Welcome to QuantLensAI | Quantitative Client Portal Access',
      html: welcomeEmailHtml(name),
    });
    if (error) {
      throw new Error(error.message || 'Resend send failed');
    }
  };

  return ensureWelcomeEmailOnce(user.id, { claim, release, send });
}
