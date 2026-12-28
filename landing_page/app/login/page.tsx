'use client';
export const dynamic = 'force-dynamic';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabaseClient';

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [isSignUp, setIsSignUp] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    const handlePageShow = () => setLoading(false);
    window.addEventListener('pageshow', handlePageShow);

    const params = new URLSearchParams(window.location.search);
    const urlError = params.get('error_description') || params.get('error');
    if (urlError) {
      setErrorMsg(urlError);
    } else {
      const isTabActive = sessionStorage.getItem('ql_tab_active') === '1';
      supabase.auth.getSession().then(async ({ data }) => {
        if (data.session && isTabActive) {
          router.replace('/dashboard');
        } else if (data.session && !isTabActive) {
          await supabase.auth.signOut();
        }
      });
    }

    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [router, supabase]);

  // Welcome email is sent once, on first signup only. The server verifies
  // this access token and atomically claims the one email per user, so a
  // repeat call can never send a second one. Normal login never calls this.
  const triggerWelcomeEmail = async (accessToken: string) => {
    try {
      await fetch('/api/auth/welcome-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({}),
      });
    } catch (err) {
      console.error('Failed to dispatch welcome email:', err);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      sessionStorage.setItem('ql_tab_active', '1');
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
          },
        },
      });
      if (error) throw error;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google OAuth failed';
      setErrorMsg(msg);
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      if (isForgotPassword) {
        document.cookie = 'ql_pw_reset=1; path=/; max-age=3600; SameSite=Lax';
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (error) throw error;
        setInfoMsg('Password reset link sent! Please check your email inbox (and spam folder) to set a new password.');
      } else if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            // Email confirmation lands in /auth/callback, which sends the
            // one welcome email for the new user after confirmation.
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (error) throw error;

        // Only when signup immediately creates a session. If email
        // confirmation is required, the callback sends it after the user
        // confirms; either way the server claim allows exactly one.
        if (data.session?.access_token) {
          await triggerWelcomeEmail(data.session.access_token);
        }

        if (data.session) {
          sessionStorage.setItem('ql_tab_active', '1');
          router.push('/dashboard');
        } else {
          setInfoMsg('Registration successful! Please check your inbox for verification.');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        sessionStorage.setItem('ql_tab_active', '1');
        router.push('/dashboard');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Authentication failed';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center bg-[#060B13] px-4 py-12 text-[#FFFFFF]">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2.5 mb-3">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-transparent shadow-sm">
              <img src="/ql-circle-logo.png" alt="QuantLensAI Logo" className="h-full w-full object-cover" />
            </div>
            <span className="text-2xl font-black tracking-tight text-[#FFFFFF]">
              QuantLens<span className="text-[#10D692]">AI</span>
            </span>
          </Link>
          <h2 className="text-lg font-bold tracking-tight text-[#94A3B8]">
            {isForgotPassword
              ? 'Reset Account Password'
              : isSignUp
              ? 'Create Client Portal Access'
              : 'Institutional Client Portal Access'}
          </h2>
        </div>

        {/* Auth Card */}
        <div className="rounded-xl border border-[#1E3A4C] bg-[#0F1B29] p-8 shadow-2xl">
          {errorMsg && (
            <div className="mb-5 rounded-lg border border-rose-500/30 bg-rose-950/40 p-3 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="mb-5 rounded-lg border border-[#10D692]/30 bg-[#10D692]/10 p-3 text-xs text-[#10D692]">
              {infoMsg}
            </div>
          )}

          {!isForgotPassword && (
            <>
              {/* Google OAuth Button */}
              <button
                onClick={handleGoogleSignIn}
                disabled={loading}
                type="button"
                className="w-full flex items-center justify-center gap-3 rounded-lg border border-[#1E3A4C] bg-[#060B13] px-4 py-2.5 text-xs font-semibold text-[#FFFFFF] shadow-sm transition hover:border-[#1AD1D7] hover:bg-[#060B13]/80 disabled:opacity-50"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="#EA4335"
                    d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.8 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.4l3.7 2.9C6.5 7.4 9 5 12 5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.6 14.7c-.2-.7-.4-1.5-.4-2.7s.1-2 .4-2.7L1.9 6.4C.7 8.8 0 10.8 0 12s.7 3.2 1.9 5.6l3.7-2.9z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.4-6.4-5.3L1.9 16C3.7 19.8 7.5 23 12 23z"
                  />
                </svg>
                Continue with Google
              </button>

              <div className="relative my-6 flex items-center justify-center">
                <div className="w-full border-t border-[#1E3A4C]"></div>
                <span className="absolute bg-[#0F1B29] px-3 font-mono text-[10px] uppercase tracking-wider text-[#94A3B8]">
                  or standard auth
                </span>
              </div>
            </>
          )}

          {/* Email / Password / Recovery Form */}
          <form onSubmit={handleEmailAuth} className="space-y-4 text-xs">
            {isSignUp && !isForgotPassword && (
              <div>
                <label className="mb-1.5 block font-medium text-[#94A3B8]">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full rounded-md border border-[#1E3A4C] bg-[#060B13] px-3 py-2 text-[#FFFFFF] placeholder-[#64748B] focus:border-[#10D692] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-medium text-[#94A3B8]">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                className="w-full rounded-md border border-[#1E3A4C] bg-[#060B13] px-3 py-2 text-[#FFFFFF] placeholder-[#64748B] focus:border-[#10D692] focus:outline-none"
              />
            </div>

            {!isForgotPassword && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-[#94A3B8]">Password</label>
                  {!isSignUp && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsForgotPassword(true);
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-medium text-[#1AD1D7] transition hover:text-[#10D692]"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-md border border-[#1E3A4C] bg-[#060B13] px-3 py-2 pr-10 text-[#FFFFFF] placeholder-[#64748B] focus:border-[#10D692] focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 z-10 flex cursor-pointer items-center pr-3 text-[#94A3B8] transition hover:text-[#1AD1D7] focus:outline-none"
                  >
                    {showPassword ? (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                        />
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                        />
                      </svg>
                    ) : (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21"
                        />
                      </svg>
                    )}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full rounded-lg bg-[#10D692] py-2.5 font-bold tracking-wide text-[#060B13] shadow-[0_0_15px_rgba(16,214,146,0.2)] transition hover:bg-[#1AD1D7] disabled:opacity-50"
            >
              {loading
                ? 'Processing...'
                : isForgotPassword
                ? 'Send Reset Link'
                : isSignUp
                ? 'Sign Up & Request Access'
                : 'Sign In to Portal'}
            </button>
          </form>

          {/* Toggle Form Mode */}
          <div className="mt-6 text-center text-xs text-[#94A3B8]">
            {isForgotPassword ? (
              <button
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className="font-bold text-[#10D692] transition hover:text-[#1AD1D7] underline underline-offset-4"
              >
                &larr; Back to Sign In
              </button>
            ) : (
              <>
                {isSignUp ? 'Already registered?' : "Don't have an account?"}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsSignUp(!isSignUp);
                    setShowPassword(false);
                    setErrorMsg('');
                    setInfoMsg('');
                  }}
                  className="font-bold text-[#10D692] transition hover:text-[#1AD1D7] underline underline-offset-4 ml-1"
                >
                  {isSignUp ? 'Sign In' : 'Sign Up'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Back Link */}
        <div className="mt-6 text-center">
          <Link href="/" className="text-xs text-[#94A3B8] transition hover:text-[#FFFFFF]">
            &larr; Back to Landing Page
          </Link>
        </div>
      </div>
    </div>
  );
}