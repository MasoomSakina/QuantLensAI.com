import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { ensureWelcomeEmailForUser } from '@/lib/serverWelcomeEmail';

function getPublicOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https';

  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  const host = request.headers.get('host');
  if (host && !host.includes('localhost') && !host.startsWith('127.0.0.1')) {
    return `https://${host}`;
  }

  return requestUrl.origin;
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const nextParam = requestUrl.searchParams.get('next');
  const oauthError =
    requestUrl.searchParams.get('error_description') ||
    requestUrl.searchParams.get('error');
  const origin = getPublicOrigin(request);

  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/login?error_description=${encodeURIComponent(oauthError)}`
    );
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login`);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    '';

  const cookieStore = await cookies();
  const isPasswordReset =
    nextParam === '/reset-password' ||
    cookieStore.get('ql_pw_reset')?.value === '1';

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Ignored if called outside a mutable cookie context
        }
      },
    },
  });

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(
      `${origin}/login?error_description=${encodeURIComponent(error.message)}`
    );
  }

  if (isPasswordReset) {
    const response = NextResponse.redirect(`${origin}/reset-password`);
    response.cookies.set('ql_pw_reset', '', { path: '/', maxAge: 0 });
    return response;
  }

  // Welcome email exactly once per user: the atomic claim inside
  // ensureWelcomeEmailForUser makes this a no-op for existing users
  // (backfilled by the migration) on every later OAuth/email-confirmation
  // login, and sends only for a genuinely new signup. Password reset
  // returned above and never reaches here.
  if (data?.user?.id) {
    try {
      await ensureWelcomeEmailForUser({
        id: data.user.id,
        email: data.user.email,
        name:
          data.user.user_metadata?.full_name ||
          data.user.email?.split('@')[0],
      });
    } catch (err) {
      console.error('Failed to trigger welcome email on OAuth callback:', err);
    }
  }

  return NextResponse.redirect(`${origin}/dashboard?auth=callback`);
}