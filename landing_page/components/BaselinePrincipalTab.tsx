'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';
import {
  EFFECTIVE_DATE_NOTE,
  INVESTMENT_LOCK_MONTHS,
  MIN_BASELINE_INVESTMENT_USD,
  PROOF_ACCEPT,
  REQUEST_RECEIVED_NOTE,
  effectiveDateNextMonthFirst,
  formatDisplayDate,
  todayIsoUTC,
  uploadProofFile,
  validateProofFile,
} from '@/lib/roles';

interface BaselineRequestRow {
  id: string;
  amount: number | string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  created_at: string;
  effective_date?: string | null;
  proof_file_name?: string | null;
  is_initial?: boolean | null;
}

interface BaselinePrincipalTabProps {
  userId: string;
  userEmail: string;
  userName?: string;
  /** Current strategy unit price, used to record the entry price. */
  unitPrice?: number;
  latestTradeNum?: number;
  onCapitalUpdated?: () => void;
}

function formatCurrency(val: number): string {
  return `$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function BaselinePrincipalTab({
  userId,
  userEmail,
  userName,
  unitPrice,
  latestTradeNum,
  onCapitalUpdated,
}: BaselinePrincipalTabProps) {
  const supabase = useMemo(() => createClient(), []);
  const [amountInput, setAmountInput] = useState<string>(String(MIN_BASELINE_INVESTMENT_USD));
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [lockAcknowledged, setLockAcknowledged] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [latestRequest, setLatestRequest] = useState<BaselineRequestRow | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);

  const receivedDate = todayIsoUTC();
  const effectiveDate = effectiveDateNextMonthFirst();
  const displayName = userName?.trim() || userEmail.split('@')[0] || 'Investor';

  const loadLatestRequest = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('capital_requests')
      .select('*')
      .eq('user_id', userId)
      .eq('request_type', 'deposit')
      .order('created_at', { ascending: false })
      .limit(10);
    if (!error && Array.isArray(data)) {
      const rows = data as BaselineRequestRow[];
      setLatestRequest(rows.find((r) => r.is_initial) || rows[0] || null);
    }
    setLoadingStatus(false);
  }, [supabase, userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase
      .from('capital_requests')
      .select('*')
      .eq('user_id', userId)
      .eq('request_type', 'deposit')
      .order('created_at', { ascending: false })
      .limit(10)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (!error && Array.isArray(data)) {
          const rows = data as BaselineRequestRow[];
          setLatestRequest(rows.find((r) => r.is_initial) || rows[0] || null);
        }
        setLoadingStatus(false);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, userId]);

  const hasPendingRequest = latestRequest?.status === 'pending';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const amount = Number(amountInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(amount) || amount < MIN_BASELINE_INVESTMENT_USD) {
      setNotice({
        kind: 'error',
        text: `Minimum baseline investment is ${formatCurrency(MIN_BASELINE_INVESTMENT_USD)}. Please enter ${formatCurrency(MIN_BASELINE_INVESTMENT_USD)} or more.`,
      });
      return;
    }
    if (!lockAcknowledged) {
      setNotice({
        kind: 'error',
        text: `Please tick the box: I understand my baseline investment is locked for ${INVESTMENT_LOCK_MONTHS} months.`,
      });
      return;
    }
    if (!proofFile) {
      setNotice({
        kind: 'error',
        text: 'Please upload proof of your investment (PNG, JPG, or PDF only).',
      });
      return;
    }
    const proofError = validateProofFile(proofFile);
    if (proofError) {
      setNotice({ kind: 'error', text: proofError });
      return;
    }
    if (!userId) {
      setNotice({ kind: 'error', text: 'Your session is still loading. Please try again.' });
      return;
    }

    setSubmitting(true);
    try {
      const proof = await uploadProofFile(supabase, userId, proofFile);
      const { error } = await supabase.from('capital_requests').insert({
        user_id: userId,
        user_email: userEmail,
        request_type: 'deposit',
        amount: Math.round(amount * 100) / 100,
        replay_date: receivedDate,
        unit_price: Number((unitPrice && unitPrice > 0 ? unitPrice : 1).toFixed(8)),
        after_trade_num: latestTradeNum || 0,
        status: 'pending',
        is_initial: true,
        effective_date: effectiveDate,
        ...proof,
      });

      if (error) {
        const migrationHint =
          error.code === '42703' || error.code === 'PGRST204'
            ? ' The Supabase migration for proof/effective-date columns may still need to be run.'
            : '';
        setNotice({ kind: 'error', text: `Request failed: ${error.message}.${migrationHint}` });
        return;
      }

      setProofFile(null);
      setLockAcknowledged(false);
      await loadLatestRequest();
      onCapitalUpdated?.();
      setNotice({
        kind: 'success',
        text: `${REQUEST_RECEIVED_NOTE} Your ${formatCurrency(amount)} baseline investment will be added to your account from ${formatDisplayDate(effectiveDate)} after approval.`,
      });
    } catch (err: unknown) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Request failed. Please try again.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <p className="text-sm font-bold text-slate-900">Baseline Principal Investment</p>
        <p className="mt-0.5 text-xs text-slate-500">
          This is your first investment. Minimum {formatCurrency(MIN_BASELINE_INVESTMENT_USD)},
          locked for {INVESTMENT_LOCK_MONTHS} months. After admin approval you become an Investor.
        </p>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-bold opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Latest request status */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-bold text-slate-900">Your Baseline Request Status</h3>
        {loadingStatus ? (
          <p className="mt-2 text-xs text-slate-500">Loading status...</p>
        ) : !latestRequest ? (
          <p className="mt-2 text-xs text-slate-500">
            No baseline investment request yet. Fill the form below to send your first request.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                latestRequest.status === 'approved'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : latestRequest.status === 'rejected'
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              }`}
            >
              {latestRequest.status}
            </span>
            <span className="font-mono font-bold text-slate-900">
              {formatCurrency(Number(latestRequest.amount) || 0)}
            </span>
            {latestRequest.effective_date && (
              <span className="text-slate-600">
                Added to your account from {formatDisplayDate(latestRequest.effective_date)}
              </span>
            )}
            {latestRequest.proof_file_name && (
              <span className="text-slate-500">Proof: {latestRequest.proof_file_name}</span>
            )}
            {latestRequest.status === 'rejected' && latestRequest.admin_note && (
              <span className="text-rose-700">Reason: {latestRequest.admin_note}</span>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
      >
        {/* Name and details (prefilled) */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Your Name</label>
            <input
              type="text"
              value={displayName}
              readOnly
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Your Email</label>
            <input
              type="email"
              value={userEmail}
              readOnly
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Minimum Investment
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold text-slate-900">
              {formatCurrency(MIN_BASELINE_INVESTMENT_USD)}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Minimum Investment Lock
            </p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {INVESTMENT_LOCK_MONTHS} Months
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Withdrawal opens after you complete {INVESTMENT_LOCK_MONTHS} months.
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="ql-baseline-amount" className="block text-xs font-bold text-slate-700 mb-1.5">
            How much will you invest? (USD)
          </label>
          <div className="relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
              $
            </span>
            <input
              id="ql-baseline-amount"
              type="number"
              min={MIN_BASELINE_INVESTMENT_USD}
              step="any"
              required
              disabled={submitting || hasPendingRequest}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-8 pr-3 font-mono text-sm font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 disabled:bg-slate-50"
            />
          </div>
        </div>

        <div>
          <label htmlFor="ql-baseline-proof" className="block text-xs font-bold text-slate-700 mb-1.5">
            Upload Proof of Investment (PNG, JPG, or PDF only, max 10 MB)
          </label>
          <input
            id="ql-baseline-proof"
            type="file"
            accept={PROOF_ACCEPT}
            disabled={submitting || hasPendingRequest}
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              if (file) {
                const err = validateProofFile(file);
                if (err) {
                  setNotice({ kind: 'error', text: err });
                  setProofFile(null);
                  e.target.value = '';
                  return;
                }
              }
              setProofFile(file);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#0F766E] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white disabled:bg-slate-50"
          />
          {proofFile && <p className="mt-1.5 text-[11px] text-slate-500">Selected: {proofFile.name}</p>}
        </div>

        <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-4 text-xs leading-relaxed text-slate-700">
          <p className="font-bold text-[#0F766E]">{EFFECTIVE_DATE_NOTE}</p>
          <p className="mt-1.5 font-mono text-[11px]">
            Received: {formatDisplayDate(receivedDate)} · Added to your account:{' '}
            {formatDisplayDate(effectiveDate)}
          </p>
        </div>

        <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={lockAcknowledged}
            disabled={submitting || hasPendingRequest}
            onChange={(e) => setLockAcknowledged(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
          />
          <span>
            I understand my baseline investment is locked for {INVESTMENT_LOCK_MONTHS} months.
          </span>
        </label>

        <button
          type="submit"
          disabled={submitting || hasPendingRequest}
          className="w-full rounded-lg bg-[#0F766E] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#115E59] disabled:opacity-50"
        >
          {submitting
            ? 'Submitting...'
            : hasPendingRequest
            ? 'Request Pending — Waiting for Admin'
            : 'Submit Baseline Investment Request'}
        </button>
      </form>
    </div>
  );
}
