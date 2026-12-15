'use client';
export const dynamic = 'force-dynamic';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabaseClient';

export default function ResetPasswordPage() {
  const router = useRouter();
  const supabase = createClient();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) {
        setErrorMsg('Your password reset link has expired or is invalid. Please request a new reset link.');
      }
      setCheckingSession(false);
    });
  }, [supabase]);

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (newPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;

      setInfoMsg('Password updated successfully! Redirecting to your portal...');
      setTimeout(() => {
        sessionStorage.setItem('ql_tab_active', '1');
        router.replace('/dashboard');
      }, 1400);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to update password';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center bg-[#060B13] px-4 py-12 text-[#FFFFFF]">
      <div className="w-full max-w-md">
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
            Set New Account Password
          </h2>
        </div>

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

          {checkingSession ? (
            <p className="text-center font-mono text-xs uppercase tracking-widest text-[#94A3B8] animate-pulse py-4">
              Verifying Recovery Link...
            </p>
          ) : (
            <form onSubmit={handlePasswordUpdate} className="space-y-4 text-xs">
              <div>
                <label className="mb-1.5 block font-medium text-[#94A3B8]">New Password</label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password (min 6 characters)"
                    className="w-full rounded-md border border-[#1E3A4C] bg-[#060B13] px-3 py-2 pr-10 text-[#FFFFFF] placeholder-[#64748B] focus:border-[#10D692] focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((prev) => !prev)}
                    aria-label={showNew ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 z-10 flex cursor-pointer items-center pr-3 text-[#94A3B8] transition hover:text-[#1AD1D7] focus:outline-none"
                  >
                    {showNew ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-[#94A3B8]">Confirm New Password</label>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-md border border-[#1E3A4C] bg-[#060B13] px-3 py-2 pr-10 text-[#FFFFFF] placeholder-[#64748B] focus:border-[#10D692] focus:outline-none [&::-ms-reveal]:hidden [&::-ms-clear]:hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={showConfirm ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 z-10 flex cursor-pointer items-center pr-3 text-[#94A3B8] transition hover:text-[#1AD1D7] focus:outline-none"
                  >
                    {showConfirm ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full rounded-lg bg-[#10D692] py-2.5 font-bold tracking-wide text-[#060B13] shadow-[0_0_15px_rgba(16,214,146,0.2)] transition hover:bg-[#1AD1D7] disabled:opacity-50"
              >
                {loading ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          )}

          <div className="mt-6 text-center text-xs text-[#94A3B8]">
            <Link href="/login" className="font-bold text-[#10D692] transition hover:text-[#1AD1D7] underline underline-offset-4">
              &larr; Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}