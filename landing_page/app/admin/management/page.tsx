'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';
import { CLIENT_TYPE_LABELS, ClientType, normalizeClientType } from '@/lib/roles';

interface ProfileUser {
  id: string;
  name: string | null;
  email: string;
  role: string;
  capital: number | null;
  status: string;
  client_type?: ClientType | null;
  initial_capital?: number | null;
  investment_start_date?: string | null;
  investment_unit_price?: number | null;
  investment_after_trade_num?: number | null;
}

function getTodayIsoUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function AdminManagementPage() {
  const supabase = useMemo(() => createClient(), []);

  const [users, setUsers] = useState<ProfileUser[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [tierMigrationMissing, setTierMigrationMissing] = useState(false);

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCapitalValue, setEditCapitalValue] = useState<string>('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Activate Investor modal states
  const [activateUser, setActivateUser] = useState<ProfileUser | null>(null);
  const [activateAmount, setActivateAmount] = useState<string>('1000');
  const [activateDate, setActivateDate] = useState<string>(getTodayIsoUTC);
  const [activateUnitPrice, setActivateUnitPrice] = useState<string>('1.0000');
  const [activateTradeNum, setActivateTradeNum] = useState<string>('0');
  const [activateLoadingMeta, setActivateLoadingMeta] = useState<boolean>(false);
  const [activating, setActivating] = useState<boolean>(false);
  const [activateError, setActivateError] = useState<string>('');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    const { data, error } = await supabase
      .from('profiles')
      .select(
        'id, name, email, role, capital, status, client_type, initial_capital, investment_start_date, investment_unit_price, investment_after_trade_num'
      )
      .neq('status', 'left')
      .order('role', { ascending: true });

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        /client_type|initial_capital|investment_/i.test(error.message || ''))
    ) {
      setTierMigrationMissing(true);
      const fallback = await supabase
        .from('profiles')
        .select('id, name, email, role, capital, status')
        .neq('status', 'left')
        .order('role', { ascending: true });

      if (fallback.error) {
        setErrorMsg(fallback.error.message);
      } else {
        setUsers((fallback.data as ProfileUser[]) || []);
      }
    } else if (error) {
      setErrorMsg(error.message);
    } else {
      setTierMigrationMissing(false);
      setUsers((data as ProfileUser[]) || []);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const startEditing = (e: React.MouseEvent, user: ProfileUser) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setErrorMsg('');
    setInfoMsg('');
    setEditingId(user.id);
    const isInvestor = user.client_type === 'investor';
    const currentDisplayCap =
      isInvestor && (user.initial_capital ?? 0) > 0
        ? user.initial_capital ?? 0
        : user.capital ?? 0;
    setEditCapitalValue(currentDisplayCap.toString());
  };

  const saveCapital = async (
    e: React.MouseEvent | React.KeyboardEvent,
    id: string
  ) => {
    e.stopPropagation();
    const targetUser = users.find((u) => u.id === id);
    const isInvestor = !tierMigrationMissing && targetUser?.client_type === 'investor';

    const parsed = Number(editCapitalValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setErrorMsg('Please enter a valid capital amount (0 or greater).');
      return;
    }
    const newCapital = Math.round(parsed * 100) / 100;

    if (isInvestor && newCapital <= 0) {
      setErrorMsg(
        'Active investor capital must be greater than $0. Use Delete or a full withdrawal to close the account.'
      );
      return;
    }

    setSavingId(id);
    setErrorMsg('');
    setInfoMsg('');

    const fmtAmt = newCapital.toLocaleString('en-US', {
      minimumFractionDigits: Number.isInteger(newCapital) ? 0 : 2,
      maximumFractionDigits: 2,
    });
    const targetName = targetUser ? getDisplayName(targetUser) : 'Client';

    // Track the synced initial deposit row so we can restore it if profiles update fails
    let syncedReq: {
      id: string;
      prevAmount: number | string;
      prevSettledAmount: number | string | null;
    } | null = null;
    let extraApprovedCount = 0;

    if (isInvestor) {
      const { data: depRows, error: depFetchErr } = await supabase
        .from('capital_requests')
        .select('id, amount, settled_amount, is_initial')
        .eq('user_id', id)
        .eq('request_type', 'deposit')
        .eq('status', 'approved')
        .order('is_initial', { ascending: false })
        .order('created_at', { ascending: true });

      if (depFetchErr) {
        setErrorMsg(`Failed to read approved initial deposit: ${depFetchErr.message}`);
        setSavingId(null);
        return;
      }

      const { data: allApproved } = await supabase
        .from('capital_requests')
        .select('id')
        .eq('user_id', id)
        .eq('status', 'approved');

      const initialRow = depRows && depRows.length > 0 ? depRows[0] : null;
      if (allApproved && initialRow) {
        extraApprovedCount = Math.max(0, allApproved.length - 1);
      }

      if (initialRow) {
        const { data: updatedReqs, error: reqUpdErr } = await supabase
          .from('capital_requests')
          .update({
            amount: newCapital,
            settled_amount: newCapital,
          })
          .eq('id', initialRow.id)
          .select('id');

        if (reqUpdErr || !updatedReqs || updatedReqs.length === 0) {
          setErrorMsg(
            reqUpdErr
              ? `Failed to sync initial deposit in capital_requests: ${reqUpdErr.message}`
              : 'Could not update the approved initial deposit row in capital_requests (check Admin UPDATE RLS policy).'
          );
          setSavingId(null);
          return;
        }

        syncedReq = {
          id: initialRow.id,
          prevAmount: initialRow.amount,
          prevSettledAmount: initialRow.settled_amount ?? null,
        };
      }
    }

    const profilePayload = isInvestor
      ? { capital: newCapital, initial_capital: newCapital }
      : { capital: newCapital };

    const { data: updatedProfiles, error: profErr } = await supabase
      .from('profiles')
      .update(profilePayload)
      .eq('id', id)
      .select('id');

    if (profErr || !updatedProfiles || updatedProfiles.length === 0) {
      if (syncedReq) {
        await supabase
          .from('capital_requests')
          .update({
            amount: syncedReq.prevAmount,
            settled_amount: syncedReq.prevSettledAmount,
          })
          .eq('id', syncedReq.id);
      }
      setErrorMsg(
        profErr
          ? `Failed to update capital: ${profErr.message}`
          : 'Could not update profile capital (check Admin UPDATE RLS policy on profiles).'
      );
      setSavingId(null);
      return;
    }

    setUsers((prev) =>
      prev.map((user) =>
        user.id === id
          ? {
              ...user,
              capital: newCapital,
              ...(isInvestor ? { initial_capital: newCapital } : {}),
            }
          : user
      )
    );
    setEditingId(null);

    if (isInvestor) {
      if (syncedReq) {
        const extraNote =
          extraApprovedCount > 0
            ? ` (Note: ${extraApprovedCount} other approved deposit/withdrawal ${
                extraApprovedCount === 1 ? 'entry exists' : 'entries exist'
              }, so total portfolio value reflects the full ledger.)`
            : '';
        setInfoMsg(
          `Synced ${targetName}'s capital to $${fmtAmt} in profiles and their approved initial deposit.${extraNote}`
        );
      } else {
        setInfoMsg(
          `Updated ${targetName}'s profiles.capital and profiles.initial_capital to $${fmtAmt} (no approved deposit row was found in capital_requests to sync).`
        );
      }
    } else {
      setInfoMsg(`Updated ${targetName}'s capital to $${fmtAmt}.`);
    }

    setSavingId(null);
  };

  const handleClientTypeChange = async (user: ProfileUser, nextType: ClientType) => {
    if (normalizeClientType(user.client_type) === nextType) return;
    setSavingRoleId(user.id);
    setErrorMsg('');
    setInfoMsg('');
    const { data: updated, error } = await supabase
      .from('profiles')
      .update({ client_type: nextType })
      .eq('id', user.id)
      .select('id');
    setSavingRoleId(null);
    if (error || !updated || updated.length === 0) {
      setErrorMsg(
        error
          ? `Failed to set role: ${error.message}. If this mentions a check constraint, run the roles/tabs migration SQL first.`
          : 'Could not update role (check Admin UPDATE RLS policy on profiles).'
      );
      return;
    }
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, client_type: nextType } : u))
    );
    setInfoMsg(
      `${getDisplayName(user)} is now ${CLIENT_TYPE_LABELS[nextType]}.` +
        (nextType === 'first_time_investor'
          ? ' They will see the Baseline Principal Investment tab.'
          : nextType === 'investor'
          ? ' They will see Add Investment or Withdrawal.'
          : ' They will see Dashboard, Reporting, and Book a Meeting.')
    );
  };

  const handleDeleteUser = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    setErrorMsg('');

    const { error } = await supabase
      .from('profiles')
      .update({ status: 'left' })
      .eq('id', id);

    if (error) {
      setErrorMsg(`Failed to remove user: ${error.message}`);
    } else {
      setUsers((prev) => prev.filter((user) => user.id !== id));
      if (selectedUserId === id) setSelectedUserId(null);
      setConfirmDeleteId(null);
    }
    setDeletingId(null);
  };

  const openActivateModal = async (e: React.MouseEvent, user: ProfileUser) => {
    e.stopPropagation();
    setActivateUser(user);
    setActivateAmount('1000');
    setActivateDate(getTodayIsoUTC());
    setActivateUnitPrice('1.0000');
    setActivateTradeNum('0');
    setActivateError('');
    setInfoMsg('');

    const backendUrl =
      typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)
        ? 'https://api.quantlensai.com'
        : process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000';

    if (typeof window !== 'undefined' && window.location.protocol === 'https:' && backendUrl.startsWith('http://')) {
      return;
    }

    setActivateLoadingMeta(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`${backendUrl}/api/portfolio/current`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json();
        const kpis = json?.data?.kpis;
        const curve = Array.isArray(json?.data?.equity_curve) ? json.data.equity_curve : [];
        const base = Number(kpis?.invested_capital_num) || 1000;
        const curBal = Number(kpis?.current_balance_num) || base;
        if (base > 0 && curBal > 0) {
          setActivateUnitPrice((curBal / base).toFixed(4));
        }
        if (curve.length > 0) {
          const lastPt = curve[curve.length - 1];
          if (typeof lastPt?.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(lastPt.date)) {
            setActivateDate(lastPt.date.slice(0, 10));
          }
          if (typeof lastPt?.trade_num === 'number') {
            setActivateTradeNum(String(lastPt.trade_num));
          }
        }
      }
    } catch {
      // Keep default values if live backend is unreachable
    } finally {
      clearTimeout(timer);
      setActivateLoadingMeta(false);
    }
  };

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activateUser) return;
    setActivateError('');

    const parsedAmount = Number(activateAmount);
    const parsedUnitPrice = Number(activateUnitPrice);
    const parsedTradeNum = Math.max(0, Math.floor(Number(activateTradeNum) || 0));

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setActivateError('Enter a valid initial investment amount greater than 0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(activateDate)) {
      setActivateError('Enter a valid start date (YYYY-MM-DD).');
      return;
    }
    if (!Number.isFinite(parsedUnitPrice) || parsedUnitPrice <= 0) {
      setActivateError('Enter a valid entry unit price greater than 0.');
      return;
    }

    setActivating(true);
    try {
      const { error: reqErr } = await supabase.from('capital_requests').insert({
        user_id: activateUser.id,
        user_email: activateUser.email,
        request_type: 'deposit',
        amount: Math.round(parsedAmount * 100) / 100,
        replay_date: activateDate,
        unit_price: Number(parsedUnitPrice.toFixed(8)),
        after_trade_num: parsedTradeNum,
        status: 'approved',
        is_initial: true,
        admin_note: 'Activated as Investor from User Management',
      });

      if (reqErr) {
        setActivateError(`Failed to create approved deposit: ${reqErr.message}`);
        return;
      }

      await supabase
        .from('profiles')
        .update({ capital: Math.round(parsedAmount * 100) / 100 })
        .eq('id', activateUser.id);

      const { data: checkProfile } = await supabase
        .from('profiles')
        .select('client_type')
        .eq('id', activateUser.id)
        .single();

      const targetName = getDisplayName(activateUser);
      setActivateUser(null);
      await fetchUsers();

      if (checkProfile?.client_type === 'investor') {
        setInfoMsg(
          `${targetName} is now an Active Investor with $${parsedAmount.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })} initial capital.`
        );
      } else {
        setErrorMsg(
          `Approved deposit recorded for ${targetName}, but client_type did not auto-switch to investor. Verify trg_auto_promote_viewer_to_investor is installed in Supabase.`
        );
      }
    } finally {
      setActivating(false);
    }
  };

  const formatDisplayId = (user: ProfileUser) => {
    const prefix = user.role === 'admin' ? 'ADM' : 'CL';
    return `${prefix}-${user.id.slice(0, 4).toUpperCase()}`;
  };

  const getDisplayName = (user: ProfileUser) => {
    if (user.name && user.name.trim().length > 0) return user.name;
    return user.email ? user.email.split('@')[0] : 'Unnamed User';
  };

  const selectedUser = users.find((u) => u.id === selectedUserId) || null;

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const filteredUsers = trimmedSearch
    ? users.filter((u) => {
        const haystack = [
          getDisplayName(u),
          u.email || '',
          formatDisplayId(u),
          u.id || '',
          u.role || '',
          u.client_type || '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(trimmedSearch);
      })
    : users;

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <div className="text-xs text-slate-500">Admin Console / User Management</div>
          <h1 className="mt-1 text-3xl text-[#0F766E] font-semibold tracking-tight">
            System Entities &amp; Capital Allocation
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage administrative access, set each person as Visitor, First-Time Investor, or Investor, adjust client capital deposits, or remove clients.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchUsers}
          disabled={loading}
          className="self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Syncing...' : 'Refresh Users'}
        </button>
      </div>

      {tierMigrationMissing && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Client tier columns (<code className="font-mono">client_type</code>, <code className="font-mono">initial_capital</code>) are not yet present in <code className="font-mono">public.profiles</code>. Run the Supabase migration SQL to enable <strong>Visitor / First-Time Investor / Investor</strong> badges and role setting.
        </div>
      )}

      {infoMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          <span>{infoMsg}</span>
          <button type="button" onClick={() => setInfoMsg('')} className="font-bold opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-slate-300 bg-rose-50 px-4 py-3 text-xs text-slate-800">
          {errorMsg}
        </div>
      )}

      {/* Contextual Action Bar when a Client Row is Clicked */}
      {selectedUser && selectedUser.role !== 'admin' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-5 py-3 text-xs">
          <div className="text-slate-700">
            Selected client:{' '}
            <span className="font-bold text-slate-900">{getDisplayName(selectedUser)}</span>{' '}
            <span className="text-slate-500">({selectedUser.email})</span>
          </div>
          <div className="flex items-center gap-3">
            {confirmDeleteId === selectedUser.id ? (
              <>
                <span className="font-semibold text-slate-800">Remove this user from dashboard?</span>
                <button
                  type="button"
                  disabled={deletingId === selectedUser.id}
                  onClick={(e) => handleDeleteUser(e, selectedUser.id)}
                  className="rounded-md bg-[#0F766E] px-3 py-1.5 font-bold text-white transition hover:bg-[#115E59] disabled:opacity-50"
                >
                  {deletingId === selectedUser.id ? 'Removing...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDeleteId(null);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingId(null);
                    setConfirmDeleteId(selectedUser.id);
                  }}
                  className="rounded-md bg-[#0F766E] px-3 py-1.5 font-bold text-white shadow-sm transition hover:bg-[#115E59]"
                >
                  Delete User
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUserId(null)}
                  className="text-slate-500 hover:text-slate-700 font-semibold"
                >
                  Deselect
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Search Users Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-md">
          <svg
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z"
            />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, ID, role, or tier..."
            aria-label="Search users"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-9 text-sm text-slate-800 placeholder:text-slate-400 shadow-sm focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1 text-xs font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              &times;
            </button>
          )}
        </div>
        {!loading && (
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
            Showing <strong className="font-bold text-slate-800">{filteredUsers.length}</strong> of{' '}
            <strong className="font-bold text-slate-800">{users.length}</strong>{' '}
            {users.length === 1 ? 'user' : 'users'}
          </span>
        )}
      </div>

      {/* Management Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                <th className="py-3.5 px-4">ID</th>
                <th className="py-3.5 px-3">Name</th>
                <th className="py-3.5 px-3">Email</th>
                <th className="py-3.5 px-3 text-center">Role</th>
                <th className="py-3.5 px-3 text-center">Role (Tier)</th>
                <th className="py-3.5 px-3 text-right">Capital</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-slate-500">
                    Loading users from Supabase...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-xs text-slate-500">
                    {trimmedSearch ? (
                      <div className="inline-flex flex-col items-center gap-2">
                        <span>No users match &ldquo;{searchQuery.trim()}&rdquo;.</span>
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="rounded-md border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-[#0F766E] px-2.5 py-1 text-[11px] font-semibold transition"
                        >
                          Clear Search
                        </button>
                      </div>
                    ) : (
                      'No active user profiles found.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const isSelected = selectedUserId === user.id;
                  const isClient = user.role !== 'admin';
                  const isInvestor = user.client_type === 'investor';

                  return (
                    <tr
                      key={user.id}
                      onClick={() => {
                        if (!isClient) return;
                        setSelectedUserId((prev) => (prev === user.id ? null : user.id));
                        setConfirmDeleteId(null);
                      }}
                      className={`transition ${isClient ? 'cursor-pointer' : ''} ${
                        isSelected ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td
                        title={user.id}
                        className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-700 whitespace-nowrap"
                      >
                        {formatDisplayId(user)}
                      </td>
                      <td className="py-3.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        {getDisplayName(user)}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 whitespace-nowrap">
                        {user.email}
                      </td>
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            user.role === 'admin'
                              ? 'bg-rose-50 text-[#0F766E] border border-slate-300'
                              : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
                          }`}
                        >
                          {user.role}
                        </span>
                      </td>

                      {/* Client Tier Badge */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        {!isClient ? (
                          <span className="text-slate-400 text-xs">N/A</span>
                        ) : tierMigrationMissing ? (
                          <span className="text-slate-400 text-[11px]">—</span>
                        ) : (
                          <span className="inline-flex flex-col items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                isInvestor
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : user.client_type === 'first_time_investor'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {CLIENT_TYPE_LABELS[normalizeClientType(user.client_type)]}
                            </span>
                            <select
                              aria-label={`Set role for ${getDisplayName(user)}`}
                              value={normalizeClientType(user.client_type)}
                              disabled={savingRoleId === user.id}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                handleClientTypeChange(user, e.target.value as ClientType)
                              }
                              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-[#0F766E] focus:outline-none disabled:opacity-50"
                            >
                              <option value="viewer">Visitor</option>
                              <option value="first_time_investor">First-Time Investor</option>
                              <option value="investor">Investor</option>
                            </select>
                          </span>
                        )}
                      </td>

                      {/* Editable Capital Column */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="py-3.5 px-3 text-right font-mono whitespace-nowrap"
                      >
                        {user.role === 'admin' ? (
                          <span className="text-slate-400 text-xs">N/A</span>
                        ) : editingId === user.id ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <span className="text-slate-500 text-xs">$</span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              className="w-24 rounded border border-teal-400 px-2 py-1 text-right text-xs focus:outline-none focus:ring-1 focus:ring-[#0F766E]"
                              value={editCapitalValue}
                              onChange={(e) => setEditCapitalValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveCapital(e, user.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              autoFocus
                            />
                          </div>
                        ) : (
                          <span className="font-bold text-slate-900">
                            ${(isInvestor && (user.initial_capital ?? 0) > 0
                              ? user.initial_capital ?? 0
                              : user.capital ?? 0
                            ).toLocaleString()}
                          </span>
                        )}
                      </td>

                      {/* Actions Column */}
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="py-3.5 px-4 text-right whitespace-nowrap"
                      >
                        {isClient && (
                          <>
                            {editingId === user.id ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={savingId === user.id}
                                  onClick={(e) => saveCapital(e, user.id)}
                                  className="rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50"
                                >
                                  {savingId === user.id ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 px-2.5 py-1 text-[11px] font-semibold transition"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : confirmDeleteId === user.id ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingId === user.id}
                                  onClick={(e) => handleDeleteUser(e, user.id)}
                                  className="rounded-md bg-rose-600 hover:bg-rose-700 text-white px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50"
                                >
                                  {deletingId === user.id ? 'Removing...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 px-2.5 py-1 text-[11px] font-semibold transition"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!tierMigrationMissing && !isInvestor && (
                                  <button
                                    type="button"
                                    title="Activate Investor (record approved baseline deposit)"
                                    onClick={(e) => openActivateModal(e, user)}
                                    className="rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold shadow-sm transition whitespace-nowrap"
                                  >
                                    Activate
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Edit Capital"
                                  onClick={(e) => startEditing(e, user)}
                                  className="rounded-md border border-teal-200 bg-teal-50/70 hover:bg-teal-100 text-[#0F766E] px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  title="Delete User"
                                  onClick={() => {
                                    setEditingId(null);
                                    setConfirmDeleteId(user.id);
                                  }}
                                  className="rounded-md border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-600 hover:text-rose-600 px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </>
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

      {/* Activate Investor Modal */}
      {activateUser && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            if (!activating) setActivateUser(null);
          }}
        >
          <div
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#080E1A] px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-white">Activate Investor Account</h2>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  {getDisplayName(activateUser)} ({activateUser.email})
                </p>
              </div>
              <button
                type="button"
                disabled={activating}
                onClick={() => setActivateUser(null)}
                className="text-slate-400 hover:text-white font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleActivateSubmit} className="p-6 space-y-4">
              {activateLoadingMeta && (
                <p className="text-[11px] text-teal-700 bg-teal-50 border border-teal-200 rounded-md px-3 py-1.5">
                  Pulling latest strategy date &amp; unit price...
                </p>
              )}

              {activateError && (
                <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {activateError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Initial Investment Amount (USD)
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={activateAmount}
                  onChange={(e) => setActivateAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Start Date (UTC)
                  </label>
                  <input
                    type="date"
                    required
                    value={activateDate}
                    onChange={(e) => setActivateDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Submitting inserts an <strong>approved</strong> initial deposit into <code className="font-mono">capital_requests</code> (<code className="font-mono">is_initial = true</code>), triggering automatic promotion to <strong>Investor</strong>.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={activating}
                  onClick={() => setActivateUser(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={activating}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {activating ? 'Activating...' : 'Approve & Activate Investor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}