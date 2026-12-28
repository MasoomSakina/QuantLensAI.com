'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';

type RequestType = 'deposit' | 'withdraw_20' | 'withdraw_all';
type RequestStatus = 'pending' | 'approved' | 'rejected';

interface ProfileRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  status: string | null;
}

interface CapitalRequestRow {
  id: string;
  user_id: string;
  user_email: string;
  request_type: RequestType;
  amount: number | string;
  replay_date: string;
  unit_price: number | string;
  after_trade_num: number;
  status: RequestStatus;
  settled_date: string | null;
  settled_unit_price: number | string | null;
  settled_after_trade_num: number | null;
  settled_amount: number | string | null;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  is_initial?: boolean | null;
  effective_date?: string | null;
  proof_file_path?: string | null;
  proof_file_name?: string | null;
}

function getBackendUrl(): string {
  if (
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    return 'https://api.quantlensai.com';
  }
  return process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000';
}

function formatCurrency(val: number): string {
  return `$${Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUtcTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return `${dt.toISOString().slice(0, 10)} ${dt.toISOString().slice(11, 16)} UTC`;
}

function formatEntityLabel(profile: ProfileRow | undefined, fallbackEmail: string, userId: string): string {
  const role = profile?.role === 'admin' ? 'admin' : 'client';
  const prefix = role === 'admin' ? 'ADM' : 'CL';
  const shortId = `${prefix}-${userId.slice(0, 4).toUpperCase()}`;
  const displayName =
    profile?.name?.trim() ||
    (profile?.email || fallbackEmail).split('@')[0] ||
    'User';
  const roleTag = role === 'admin' ? 'Admin' : 'Client';
  return `${shortId} (${displayName}) — ${roleTag}`;
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /capital_requests.*schema cache|relation.*capital_requests.*does not exist/i.test(err.message || '')
  );
}

export default function AdminApprovalsPage() {
  const supabase = useMemo(() => createClient(), []);

  const [requests, setRequests] = useState<CapitalRequestRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activeReview, setActiveReview] = useState<{ id: string; decision: 'approved' | 'rejected' } | null>(null);
  const [adminNoteInput, setAdminNoteInput] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fetchData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        const [profilesRes, requestsRes] = await Promise.all([
          supabase.from('profiles').select('id, name, email, role, status'),
          supabase.from('capital_requests').select('*').order('created_at', { ascending: false }),
        ]);

        if (profilesRes.error) {
          setErrorMsg(`Failed to load profiles: ${profilesRes.error.message}`);
        } else {
          setProfiles((profilesRes.data as ProfileRow[]) || []);
        }

        if (requestsRes.error) {
          if (isMissingTableError(requestsRes.error)) {
            setErrorMsg(
              "Supabase table 'capital_requests' does not exist yet. Run the SQL migration in Supabase SQL Editor and click Refresh."
            );
          } else {
            setErrorMsg(`Failed to load capital requests: ${requestsRes.error.message}`);
          }
          setRequests([]);
        } else {
          setRequests((requestsRes.data as CapitalRequestRow[]) || []);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    fetchData(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchData(true);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchData]);

  const profileMap = useMemo(() => {
    const map = new Map<string, ProfileRow>();
    for (const p of profiles) map.set(p.id, p);
    return map;
  }, [profiles]);

  const kpis = useMemo(() => {
    const pending = requests.filter((r) => r.status === 'pending');
    const pendingDeposits = pending
      .filter((r) => r.request_type === 'deposit')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const pendingWithdrawals = pending
      .filter((r) => r.request_type !== 'deposit')
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
    const approvedCount = requests.filter((r) => r.status === 'approved').length;

    return {
      pendingCount: pending.length,
      pendingDeposits,
      pendingWithdrawals,
      approvedCount,
    };
  }, [requests]);

  const visibleRequests = useMemo(() => {
    if (statusFilter === 'all') return requests;
    return requests.filter((r) => r.status === statusFilter);
  }, [requests, statusFilter]);

  const handleConfirmDecision = async (req: CapitalRequestRow, decision: 'approved' | 'rejected') => {
    setProcessingId(req.id);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let settlementPayload: Partial<CapitalRequestRow> = {};

      if (decision === 'approved') {
        let settledDate = req.replay_date;
        let settledUnitPrice = Number(req.unit_price) || 1;
        let settledTradeNum = Number(req.after_trade_num) || 0;

        // Fetch live replay state to settle at the current strategy NAV if replay moved forward
        try {
          const res = await fetch(`${getBackendUrl()}/api/portfolio/current`, { cache: 'no-store' });
          if (res.ok) {
            const json = await res.json();
            const snap = json?.data;
            const liveDate = snap?.date;
            const liveBal = Number(snap?.kpis?.current_balance_num);
            const liveBase = Number(snap?.kpis?.invested_capital_num) || 100000;
            const liveTradeNum = Number(snap?.total_closed_trades_count) || 0;

            if (liveDate && liveDate >= req.replay_date && Number.isFinite(liveBal) && liveBal > 0) {
              settledDate = liveDate;
              settledUnitPrice = Number((liveBal / liveBase).toFixed(8));
              settledTradeNum = liveTradeNum;
            }
          }
        } catch {
          // Fall back gracefully to the snapshot recorded at submission time
        }

        // Investment money is added to the account from the 1st of next
        // month: settle a deposit on its effective date when that date is
        // still in the future, so performance counting starts then.
        const todayIso = new Date().toISOString().slice(0, 10);
        if (req.request_type === 'deposit' && req.effective_date && req.effective_date > todayIso) {
          settledDate = req.effective_date;
          settledTradeNum = 0;
        }

        settlementPayload = {
          settled_date: settledDate,
          settled_unit_price: settledUnitPrice,
          settled_after_trade_num: settledTradeNum,
          settled_amount: Number(req.amount),
        };
      }

      const trimmedNote = adminNoteInput.trim();
      const { error } = await supabase
        .from('capital_requests')
        .update({
          status: decision,
          admin_note: trimmedNote || null,
          reviewed_by: session?.user.id || null,
          reviewed_at: new Date().toISOString(),
          ...settlementPayload,
        })
        .eq('id', req.id)
        .eq('status', 'pending');

      if (error) {
        setErrorMsg(`Failed to update request: ${error.message}`);
        return;
      }

      setActiveReview(null);
      setAdminNoteInput('');

      let emailNote = '';
      if (decision === 'approved' && req.request_type !== 'deposit') {
        // Amount is now cut from the investor portfolio (approved ledger
        // row). Email the investor: accepted, amount cut, 2-5 working days.
        try {
          const emailRes = await fetch('/api/capital/withdrawal-approved-email', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(session?.access_token
                ? { Authorization: `Bearer ${session.access_token}` }
                : {}),
            },
            body: JSON.stringify({ requestId: req.id }),
          });
          const emailPayload = (await emailRes.json().catch(() => ({}))) as {
            sent?: boolean;
            error?: string;
          };
          emailNote = emailPayload.sent
            ? ' Acceptance email sent to the investor.'
            : ` Warning: acceptance email was not sent (${emailPayload.error || 'unknown error'}). Please contact the investor directly.`;
        } catch {
          emailNote =
            ' Warning: acceptance email could not be sent. Please contact the investor directly.';
        }
      }

      setSuccessMsg(
        decision === 'approved'
          ? `Approved ${req.request_type === 'deposit' ? (req.is_initial ? 'Baseline Principal Investment' : 'Add Investment') : req.request_type === 'withdraw_20' ? '20% Withdrawal' : 'Full Withdrawal'} of ${formatCurrency(Number(req.amount))}.${emailNote}`
          : `Rejected request from ${req.user_email}.`
      );
      await fetchData(true);
    } finally {
      setProcessingId(null);
    }
  };

  const handleDeleteRequest = async (id: string) => {
    setProcessingId(id);
    setErrorMsg(null);
    try {
      const { error } = await supabase.from('capital_requests').delete().eq('id', id);
      if (error) {
        setErrorMsg(`Failed to delete request: ${error.message}`);
        return;
      }
      setConfirmDeleteId(null);
      setSuccessMsg('Request record deleted.');
      await fetchData(true);
    } finally {
      setProcessingId(null);
    }
  };

  const handleViewProof = async (req: CapitalRequestRow) => {
    if (!req.proof_file_path) return;
    const { data, error } = await supabase.storage
      .from('capital-proofs')
      .createSignedUrl(req.proof_file_path, 120);
    if (error || !data?.signedUrl) {
      setErrorMsg(`Unable to open proof file: ${error?.message || 'Signed URL error'}`);
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const renderTypeBadge = (type: RequestType) => {
    if (type === 'deposit') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          + Add Investment
        </span>
      );
    }
    if (type === 'withdraw_20') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-violet-50 text-violet-700 border border-violet-200">
          Withdraw 20%
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-900 text-white">
        Withdraw All
      </span>
    );
  };

  const renderStatusBadge = (status: RequestStatus) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
          Approved
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
          Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
        Pending
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Admin Console / Approval Queue</div>
          <h1 className="mt-1 text-3xl font-semibold text-[#0F766E] tracking-tight">
            Capital Approval Queue
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Review and approve client Add Investment, 20% Withdrawal, and Full Withdrawal requests stored in Supabase.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchData(false)}
          disabled={loading}
          className="self-start sm:self-auto px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold uppercase tracking-wider text-slate-700 shadow-sm transition disabled:opacity-50"
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* Notices */}
      {errorMsg && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 text-xs font-medium">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 text-xs font-medium flex items-center justify-between gap-3">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="font-bold opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pending Requests</div>
          <div className="text-2xl font-extrabold font-mono text-amber-600 mt-1">{kpis.pendingCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pending Deposits</div>
          <div className="text-2xl font-extrabold font-mono text-emerald-600 mt-1">
            {formatCurrency(kpis.pendingDeposits)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Pending Withdrawals</div>
          <div className="text-2xl font-extrabold font-mono text-violet-700 mt-1">
            {formatCurrency(kpis.pendingWithdrawals)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Approved</div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-1">{kpis.approvedCount}</div>
        </div>
      </div>

      {/* Filter Bar & Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold capitalize border transition ${
                  statusFilter === tab
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono text-slate-500">
            Showing {visibleRequests.length} {visibleRequests.length === 1 ? 'request' : 'requests'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-5">Client Entity</th>
                <th className="py-3 px-5">Request Type</th>
                <th className="py-3 px-5 text-right">Amount (USD)</th>
                <th className="py-3 px-5 text-center">Strategy Date</th>
                <th className="py-3 px-5 text-center">Submitted</th>
                <th className="py-3 px-5 text-center">Status</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-slate-400">
                    Loading approval queue...
                  </td>
                </tr>
              ) : visibleRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-slate-500">
                    No {statusFilter === 'all' ? '' : `${statusFilter} `}capital requests found.
                  </td>
                </tr>
              ) : (
                visibleRequests.map((req) => {
                  const prof = profileMap.get(req.user_id);
                  const entityLabel = formatEntityLabel(prof, req.user_email, req.user_id);
                  const isReviewing = activeReview?.id === req.id;

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/60 transition-colors align-top">
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-slate-900 font-mono text-[11px]">{entityLabel}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{req.user_email}</div>
                        {req.admin_note && !isReviewing && (
                          <div className="text-[11px] text-slate-600 mt-1 italic">
                            Note: {req.admin_note}
                          </div>
                        )}
                        {req.is_initial && (
                          <div className="text-[11px] font-semibold text-amber-700 mt-1">
                            Baseline Principal Investment (first investment)
                          </div>
                        )}
                        {req.effective_date && (
                          <div className="text-[11px] text-slate-600 mt-1">
                            Added to account from: {req.effective_date}
                          </div>
                        )}
                        {req.proof_file_path && (
                          <button
                            type="button"
                            onClick={() => handleViewProof(req)}
                            className="text-[11px] font-semibold text-[#0F766E] hover:underline mt-1"
                          >
                            View proof{req.proof_file_name ? `: ${req.proof_file_name}` : ''}
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-5">{renderTypeBadge(req.request_type)}</td>
                      <td className="py-3.5 px-5 text-right font-mono font-extrabold text-slate-900">
                        {formatCurrency(Number(req.settled_amount ?? req.amount))}
                        {req.request_type === 'withdraw_all' && (
                          <div className="text-[10px] font-normal text-slate-400">Closes 100%</div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-center font-mono text-slate-600">
                        {req.settled_date || req.replay_date}
                      </td>
                      <td className="py-3.5 px-5 text-center font-mono text-[11px] text-slate-500">
                        {formatUtcTimestamp(req.created_at)}
                      </td>
                      <td className="py-3.5 px-5 text-center">{renderStatusBadge(req.status)}</td>
                      <td className="py-3.5 px-5 text-right">
                        {isReviewing ? (
                          <div className="flex flex-col items-end gap-2 min-w-[230px]">
                            <input
                              type="text"
                              placeholder="Optional admin note..."
                              value={adminNoteInput}
                              onChange={(e) => setAdminNoteInput(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={processingId === req.id}
                                onClick={() => handleConfirmDecision(req, activeReview.decision)}
                                className={`px-3 py-1 rounded-md text-xs font-bold text-white disabled:opacity-50 ${
                                  activeReview.decision === 'approved'
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : 'bg-rose-600 hover:bg-rose-700'
                                }`}
                              >
                                {processingId === req.id
                                  ? 'Saving...'
                                  : activeReview.decision === 'approved'
                                    ? 'Confirm Approve'
                                    : 'Confirm Reject'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveReview(null);
                                  setAdminNoteInput('');
                                }}
                                className="px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : req.status === 'pending' ? (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveReview({ id: req.id, decision: 'approved' });
                                setAdminNoteInput('');
                              }}
                              className="px-3 py-1 rounded-md text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveReview({ id: req.id, decision: 'rejected' });
                                setAdminNoteInput('');
                              }}
                              className="px-3 py-1 rounded-md text-xs font-bold bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 transition"
                            >
                              Reject
                            </button>
                          </div>
                        ) : confirmDeleteId === req.id ? (
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={processingId === req.id}
                              onClick={() => handleDeleteRequest(req.id)}
                              className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 rounded-md text-[11px] font-semibold border border-slate-300 bg-white text-slate-600"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(req.id)}
                            className="text-[11px] font-semibold text-slate-400 hover:text-rose-600 transition"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}