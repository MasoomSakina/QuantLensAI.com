import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isEmailMismatch } from '@/lib/welcomeEmail';
import { ensureWelcomeEmailForUser } from '@/lib/serverWelcomeEmail';

export const runtime = 'nodejs';

// Sends the welcome email exactly once per user, on first signup. The
// caller must present their own Supabase access token; the recipient is
// always the authenticated user, so this endpoint cannot be used to spam
// arbitrary addresses. Repeat calls (later logins, double callbacks) are
// harmless no-ops thanks to the atomic claim in lib/serverWelcomeEmail.
export async function POST(request: Request) {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.warn(
      '[welcome-email] Server env not configured; not sending welcome email.'
    );
    return NextResponse.json({ success: false, status: 'not_configured' });
  }

  const authHeader = (request.headers.get('authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: userRes, error: authErr } = await supabase.auth.getUser(token);
  const user = userRes?.user;
  if (authErr || !user?.id) {
    return NextResponse.json(
      { error: 'Invalid authentication token.' },
      { status: 401 }
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  if (isEmailMismatch(user.email, body.email)) {
    return NextResponse.json(
      { error: 'Email does not match the authenticated user.' },
      { status: 403 }
    );
  }

  const result = await ensureWelcomeEmailForUser({
    id: user.id,
    email: user.email,
    name:
      (user.user_metadata?.full_name as string | undefined) ||
      user.email?.split('@')[0],
  });

  if (result.status === 'send_failed') {
    console.error('[welcome-email] Send failed: ' + result.error);
    return NextResponse.json(
      { success: false, status: result.status },
      { status: 502 }
    );
  }
  return NextResponse.json({ success: true, status: result.status });
}
