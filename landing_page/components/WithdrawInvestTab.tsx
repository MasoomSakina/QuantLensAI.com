'use client';

import { useState, useEffect, useMemo, useId, useCallback } from 'react';
import { createClient } from '@/lib/supabaseClient';
import {
  CLIENT_TYPE_LABELS,
  ClientType,
  EFFECTIVE_DATE_NOTE,
  PROOF_ACCEPT,
  REQUEST_RECEIVED_NOTE,
  effectiveDateNextMonthFirst,
  normalizeClientType,
  todayIsoUTC,
  uploadProofFile,
  validateProofFile,
} from '@/lib/roles';

export interface CapitalEquityPoint {
  trade_num: number;
  label?: string;
  date?: string;
  balance: number;
  pnl: number;
  roi_pct?: number;
}

type RequestType = 'deposit' | 'withdraw_20' | 'withdraw_all';
type RequestStatus = 'pending' | 'approved' | 'rejected';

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
  reviewed_at: string | null;
  created_at: string;
  is_initial?: boolean;
  effective_date?: string | null;
  proof_file_path?: string | null;
  proof_file_name?: string | null;
}

interface ProfileMetaRow {
  id: string;
  name?: string | null;
  email?: string | null;
  role: string | null;
  status: string | null;
  client_type: ClientType | null;
  initial_capital: number | string | null;
  investment_start_date: string | null;
  investment_unit_price: number | string | null;
  investment_after_trade_num: number | null;
}

interface ClientOption {
  id: string;
  name: string;
  email: string;
  client_type: ClientType;
}

interface NormalizedTx {
  id: string;
  type: RequestType;
  amount: number;
  date: string;
  unitPrice: number;
  afterTradeNum: number;
  createdAt: string;
}

interface DisplayFeedItem {
  id: string;
  category: 'profit' | 'loss' | 'deposit' | 'withdraw_20' | 'withdraw_all';
  label: string;
  date: string;
  amount: number;
  isPositive: boolean;
  sortKey: number;
}

interface WithdrawInvestTabProps {
  userId: string;
  userEmail: string;
  replayDate: string | null;
  replayDisplayDate?: string | null;
  strategyStartDate: string | null;
  basePrincipal: number;
  strategyBalance: number;
  equityCurve: CapitalEquityPoint[];
  isSynced: boolean;
  userRole?: 'client' | 'admin';
  clientType?: ClientType;
  initialCapital?: number;
  investorStartDate?: string | null;
  investorUnitPrice?: number;
  investorAfterTradeNum?: number;
  onCapitalUpdated?: () => void;
}

const QUICK_DEPOSITS = [1000, 5000, 10000, 25000, 50000];
const CHART_W = 560;
const CHART_H = 195;
const PAD_L = 64;
const PAD_R = 16;
const PAD_T = 24;
const PAD_B = 28;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;
const LOCK_MONTHS = 12;

function normalizeDateIso(raw?: string | null): string {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return '';
}

function formatCurrency(val: number, decimals = 2): string {
  const abs = Math.abs(val);
  return `$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function formatCompactAxis(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `${sign}$${Math.round(abs).toLocaleString('en-US')}`;
}

function formatDisplayDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = normalizeDateIso(iso);
  if (!clean) return iso;
  const dt = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return clean;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function addMonthsIso(iso: string, months: number): string {
  const clean = normalizeDateIso(iso);
  if (!clean) return '';
  const [y, m, d] = clean.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const safeDay = Math.min(d, maxDay);
  return new Date(Date.UTC(targetYear, targetMonth, safeDay)).toISOString().slice(0, 10);
}

function computeCompletedMonths(startIso: string, endIso: string): number {
  const s = normalizeDateIso(startIso);
  const e = normalizeDateIso(endIso);
  if (!s || !e || e <= s) return 0;
  const [sy, sm, sd] = s.split('-').map(Number);
  const [ey, em, ed] = e.split('-').map(Number);
  let months = (ey - sy) * 12 + (em - sm);
  if (ed < sd) months -= 1;
  return Math.max(0, months);
}

function requestTypeLabel(t: RequestType): string {
  if (t === 'deposit') return 'Deposit';
  if (t === 'withdraw_20') return '20% Withdrawal';
  return 'Full Withdrawal';
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    /capital_requests.*schema cache|relation.*capital_requests.*does not exist/i.test(err.message || '')
  );
}

function simulateInvestorLedger(
  basePrincipal: number,
  rawCurve: CapitalEquityPoint[],
  txList: NormalizedTx[]
) {
  // Approved deposits settle on their effective date (1st of next month).
  // Until that date arrives the money is in the fund but not yet added to
  // the investor account, so it must not count in balance or totals.
  const todayIso = todayIsoUTC();
  const dueTxs = txList.filter((t) => !(t.type === 'deposit' && t.date > todayIso));
  if (dueTxs.length === 0) return null;
  const safeBase = basePrincipal > 0 ? basePrincipal : 100000;
  const sorted = [...dueTxs].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.afterTradeNum !== b.afterTradeNum) return a.afterTradeNum - b.afterTradeNum;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const firstDeposit = sorted.find((t) => t.type === 'deposit' && t.amount > 0);
  if (!firstDeposit) return null;

  let txIdx = 0;
  let units = 0;
  let totalDeposited = 0;
  let totalWithdrawn = 0;
  let prevValue: number | null = null;
  const curveOut: CapitalEquityPoint[] = [];
  const curveByIdx = new Map<number, { balance: number; pnl: number }>();

  const applyTx = (tx: NormalizedTx, fallbackUp: number) => {
    const up = tx.unitPrice > 0 ? tx.unitPrice : fallbackUp > 0 ? fallbackUp : 1;
    if (tx.type === 'deposit' && tx.amount > 0) {
      units += tx.amount / up;
      totalDeposited += tx.amount;
      prevValue = prevValue !== null ? prevValue + tx.amount : units * up;
    } else if (tx.type === 'withdraw_20') {
      const curVal = units * up;
      const payout = Math.min(tx.amount > 0 ? tx.amount : curVal * 0.2, curVal);
      units = Math.max(0, units - payout / up);
      totalWithdrawn += payout;
      if (prevValue !== null) prevValue = Math.max(0, prevValue - payout);
    } else if (tx.type === 'withdraw_all') {
      const payout = units * up;
      units = 0;
      totalWithdrawn += payout;
      if (prevValue !== null) prevValue = 0;
    }
  };

  const txReadyBeforePoint = (tx: NormalizedTx, pt: CapitalEquityPoint): boolean => {
    const ptDate = normalizeDateIso(pt.date || pt.label);
    if (tx.afterTradeNum > 0) return pt.trade_num > tx.afterTradeNum;
    if (tx.date && ptDate) return tx.date <= ptDate;
    return true;
  };

  for (let i = 0; i < rawCurve.length; i++) {
    const pt = rawCurve[i];
    const ptUp = pt.balance / safeBase;
    while (txIdx < sorted.length && txReadyBeforePoint(sorted[txIdx], pt)) {
      applyTx(sorted[txIdx], ptUp);
      txIdx += 1;
    }
    if (totalDeposited <= 0) continue;

    const curVal = Math.round(Math.max(0, units * ptUp) * 100) / 100;
    const tradePnl = Math.round((curVal - (prevValue !== null ? prevValue : curVal)) * 100) / 100;
    const cumPnl = curVal + totalWithdrawn - totalDeposited;
    const roiPct = totalDeposited > 0 ? Math.round((cumPnl / totalDeposited) * 10000) / 100 : 0;

    curveByIdx.set(i, { balance: curVal, pnl: tradePnl });
    curveOut.push({
      trade_num: pt.trade_num,
      label: pt.label,
      date: pt.date,
      balance: curVal,
      pnl: tradePnl,
      roi_pct: roiPct,
    });
    prevValue = curVal;
  }

  const hasPostEntryCurve = curveOut.length > 0;
  let postCashDelta = 0;
  const lastUp = rawCurve.length > 0 ? rawCurve[rawCurve.length - 1].balance / safeBase : 1;

  while (txIdx < sorted.length) {
    const tx = sorted[txIdx];
    if (tx.type === 'deposit' && tx.amount > 0) {
      postCashDelta += tx.amount;
    } else if (tx.type === 'withdraw_20') {
      const curEst = hasPostEntryCurve ? curveOut[curveOut.length - 1].balance + postCashDelta : 0;
      postCashDelta -= Math.min(tx.amount > 0 ? tx.amount : curEst * 0.2, curEst);
    } else if (tx.type === 'withdraw_all') {
      postCashDelta = hasPostEntryCurve ? -curveOut[curveOut.length - 1].balance : 0;
    }
    applyTx(tx, lastUp);
    txIdx += 1;
  }

  if (totalDeposited <= 0) return null;

  const initialPrincipal = Math.round(firstDeposit.amount * 100) / 100;
  const additionalDeposited = Math.round(Math.max(0, totalDeposited - initialPrincipal) * 100) / 100;
  const netInvested = Math.round(Math.max(0, totalDeposited - totalWithdrawn) * 100) / 100;

  let currentValue = netInvested;
  let totalProfit = 0;
  let roiPct = 0;

  if (!hasPostEntryCurve) {
    const entryDate = firstDeposit.date || new Date().toISOString().slice(0, 10);
    curveOut.push({
      trade_num: firstDeposit.afterTradeNum || 0,
      label: entryDate,
      date: entryDate,
      balance: currentValue,
      pnl: 0,
      roi_pct: 0,
    });
  } else {
    const firstPt = curveOut[0];
    if (firstPt.pnl !== 0 && firstPt.balance - firstPt.pnl > 0) {
      const anchorBal = Math.round((firstPt.balance - firstPt.pnl) * 100) / 100;
      const anchorDate = firstDeposit.date || firstPt.date;
      curveOut.unshift({
        trade_num: Math.max(0, firstPt.trade_num - 1),
        label: anchorDate || 'Start',
        date: anchorDate,
        balance: anchorBal,
        pnl: 0,
        roi_pct: 0,
      });
    }
    currentValue = Math.round(Math.max(0, curveOut[curveOut.length - 1].balance + postCashDelta) * 100) / 100;
    totalProfit = Math.round((currentValue + totalWithdrawn - totalDeposited) * 100) / 100;
    roiPct = totalDeposited > 0 ? Math.round((totalProfit / totalDeposited) * 10000) / 100 : 0;
  }

  return {
    firstDepositDate: firstDeposit.date,
    initialPrincipal,
    additionalDeposited,
    totalDeposited: Math.round(totalDeposited * 100) / 100,
    totalWithdrawn: Math.round(totalWithdrawn * 100) / 100,
    netInvested,
    currentValue,
    totalProfit,
    roiPct,
    curveOut,
    curveByIdx,
  };
}

export default function WithdrawInvestTab({
  userId,
  userEmail,
  replayDate,
  replayDisplayDate,
  strategyStartDate,
  basePrincipal,
  strategyBalance,
  equityCurve,
  isSynced,
  userRole: propUserRole,
  clientType: propClientType,
  initialCapital: propInitialCapital,
  investorStartDate: propStartDate,
  investorUnitPrice: propUnitPrice,
  investorAfterTradeNum: propAfterTradeNum,
  onCapitalUpdated,
}: WithdrawInvestTabProps) {
  const supabase = useMemo(() => createClient(), []);
  const gradId = useId();

  const [loading, setLoading] = useState<boolean>(true);
  const [tableMissing, setTableMissing] = useState<boolean>(false);
  const [requests, setRequests] = useState<CapitalRequestRow[]>([]);
  const [profileMeta, setProfileMeta] = useState<ProfileMetaRow | null>(null);
  const [pooledBuckets, setPooledBuckets] = useState<Array<{ id: string; txs: NormalizedTx[] }>>([]);
  const [allClients, setAllClients] = useState<ClientOption[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>('');

  const [depositInput, setDepositInput] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<'withdraw_20' | 'withdraw_all' | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [depositProofFile, setDepositProofFile] = useState<File | null>(null);
  const [withdrawProofFile, setWithdrawProofFile] = useState<File | null>(null);

  const safeBasePrincipal = basePrincipal > 0 ? basePrincipal : 100000;
  const currentStrategyBal = strategyBalance > 0 ? strategyBalance : safeBasePrincipal;
  const currentUnitPrice = currentStrategyBal / safeBasePrincipal;
  const latestTradeNum = equityCurve.length > 0 ? Number(equityCurve[equityCurve.length - 1].trade_num) || 0 : 0;

  const syncedReplayDate =
    normalizeDateIso(replayDate) ||
    normalizeDateIso(replayDisplayDate) ||
    (equityCurve.length > 0 ? normalizeDateIso(equityCurve[equityCurve.length - 1].date) : '');
  const hasCurveDate = Boolean(syncedReplayDate);
  const effectiveReplayDate = syncedReplayDate || new Date().toISOString().slice(0, 10);

  const isAdmin = (profileMeta?.role ?? propUserRole) === 'admin';
  const effectiveClientType: ClientType = normalizeClientType(
    profileMeta?.client_type ?? propClientType
  );
  const isInvestor = !isAdmin && effectiveClientType === 'investor';

  const selectedClient = useMemo(
    () => allClients.find((c) => c.id === selectedClientId) || null,
    [allClients, selectedClientId]
  );

  const loadData = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);

    try {
      const { data: profData, error: profErr } = await supabase
        .from('profiles')
        .select(
          'id, name, email, role, status, client_type, initial_capital, investment_start_date, investment_unit_price, investment_after_trade_num'
        )
        .eq('id', userId)
        .single();

      let resolvedRole = propUserRole === 'admin' ? 'admin' : 'client';
      if (!profErr && profData) {
        const p = profData as ProfileMetaRow;
        setProfileMeta(p);
        resolvedRole = p.role === 'admin' ? 'admin' : 'client';
      }

      if (resolvedRole === 'admin') {
        const [reqRes, clientRes] = await Promise.all([
          supabase
            .from('capital_requests')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('profiles')
            .select(
              'id, name, email, role, status, client_type, initial_capital, investment_start_date, investment_unit_price, investment_after_trade_num'
            )
            .neq('role', 'admin')
            .or('status.is.null,status.neq.left')
            .order('email', { ascending: true }),
        ]);

        if (isMissingTableError(reqRes.error)) {
          setTableMissing(true);
          setRequests([]);
        } else if (!reqRes.error && Array.isArray(reqRes.data)) {
          setTableMissing(false);
          setRequests(reqRes.data as CapitalRequestRow[]);
        }

        const activeClients = (!clientRes.error && Array.isArray(clientRes.data)
          ? clientRes.data
          : []) as ProfileMetaRow[];

        const options: ClientOption[] = activeClients.map((c) => {
          const email = (c.email || '').trim();
          const name = c.name?.trim() || email.split('@')[0] || 'Client';
          return {
            id: c.id,
            name,
            email,
            client_type: normalizeClientType(c.client_type),
          };
        });
        setAllClients(options);
        setSelectedClientId((prev) => {
          if (prev && options.some((o) => o.id === prev)) return prev;
          const firstNonInvestor = options.find((o) => o.client_type !== 'investor');
          return firstNonInvestor?.id || options[0]?.id || '';
        });

        const approvedRows = (!reqRes.error && Array.isArray(reqRes.data)
          ? (reqRes.data as CapitalRequestRow[])
          : []
        ).filter((r) => r.status === 'approved');

        const mapByUser = new Map<string, CapitalRequestRow[]>();
        for (const row of approvedRows) {
          const list = mapByUser.get(row.user_id) || [];
          list.push(row);
          mapByUser.set(row.user_id, list);
        }

        const investorProfs = activeClients.filter((c) => c.client_type === 'investor');
        const buckets: Array<{ id: string; txs: NormalizedTx[] }> = [];
        for (const p of investorProfs) {
          const rows = mapByUser.get(p.id) || [];
          if (rows.length > 0) {
            buckets.push({
              id: p.id,
              txs: rows.map((r) => ({
                id: r.id,
                type: r.request_type,
                amount: Number(r.settled_amount ?? r.amount) || 0,
                date: normalizeDateIso(r.settled_date || r.replay_date),
                unitPrice: Number(r.settled_unit_price ?? r.unit_price) || 1,
                afterTradeNum: Number(r.settled_after_trade_num ?? r.after_trade_num ?? 0),
                createdAt: r.created_at || '',
              })),
            });
          } else if (Number(p.initial_capital) > 0) {
            buckets.push({
              id: p.id,
              txs: [
                {
                  id: `init-${p.id}`,
                  type: 'deposit',
                  amount: Number(p.initial_capital),
                  date: normalizeDateIso(p.investment_start_date) || effectiveReplayDate,
                  unitPrice: Number(p.investment_unit_price) > 0 ? Number(p.investment_unit_price) : 1,
                  afterTradeNum: Number(p.investment_after_trade_num) || 0,
                  createdAt: '',
                },
              ],
            });
          }
        }
        setPooledBuckets(buckets);
      } else {
        setAllClients([]);
        setSelectedClientId('');
        setPooledBuckets([]);

        const { data: reqData, error: reqErr } = await supabase
          .from('capital_requests')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (isMissingTableError(reqErr)) {
          setTableMissing(true);
          setRequests([]);
        } else if (!reqErr && Array.isArray(reqData)) {
          setTableMissing(false);
          setRequests(reqData as CapitalRequestRow[]);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [supabase, userId, propUserRole, effectiveReplayDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const personalApprovedTxs = useMemo<NormalizedTx[]>(() => {
    if (isAdmin) return [];
    const approved = requests.filter((r) => r.status === 'approved');
    if (approved.length > 0) {
      return approved.map((r) => ({
        id: r.id,
        type: r.request_type,
        amount: Number(r.settled_amount ?? r.amount) || 0,
        date: normalizeDateIso(r.effective_date || r.settled_date || r.replay_date),
        unitPrice: Number(r.settled_unit_price ?? r.unit_price) || 1,
        afterTradeNum: Number(r.settled_after_trade_num ?? r.after_trade_num ?? 0),
        createdAt: r.created_at || '',
      }));
    }

    const fallbackCap = Number(profileMeta?.initial_capital ?? propInitialCapital ?? 0);
    if (isInvestor && fallbackCap > 0) {
      return [
        {
          id: 'profile-initial',
          type: 'deposit',
          amount: fallbackCap,
          date:
            normalizeDateIso(profileMeta?.investment_start_date ?? propStartDate) ||
            effectiveReplayDate,
          unitPrice:
            Number(profileMeta?.investment_unit_price ?? propUnitPrice) > 0
              ? Number(profileMeta?.investment_unit_price ?? propUnitPrice)
              : 1,
          afterTradeNum: Number(profileMeta?.investment_after_trade_num ?? propAfterTradeNum ?? 0),
          createdAt: '',
        },
      ];
    }
    return [];
  }, [
    isAdmin,
    isInvestor,
    requests,
    profileMeta,
    propInitialCapital,
    propStartDate,
    propUnitPrice,
    propAfterTradeNum,
    effectiveReplayDate,
  ]);

  const ledger = useMemo(() => {
    if (isAdmin) {
      const invSims = pooledBuckets
        .map((b) => simulateInvestorLedger(safeBasePrincipal, equityCurve, b.txs))
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const invNet = invSims.reduce((s, x) => s + x.netInvested, 0);
      const invBal = invSims.reduce((s, x) => s + x.currentValue, 0);
      const invPnl = invSims.reduce((s, x) => s + x.totalProfit, 0);

      const houseEnd =
        equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].balance : currentStrategyBal;
      const housePnl = houseEnd - safeBasePrincipal;

      const totalInvested = Math.round((safeBasePrincipal + invNet) * 100) / 100;
      const currentValue = Math.round((houseEnd + invBal) * 100) / 100;
      const totalProfit = Math.round((housePnl + invPnl) * 100) / 100;
      const roiPct = totalInvested > 0 ? Math.round((totalProfit / totalInvested) * 10000) / 100 : 0;

      const curve: CapitalEquityPoint[] = equityCurve.map((pt, i) => {
        let addBal = 0;
        let addPnl = 0;
        for (const sim of invSims) {
          const entry = sim.curveByIdx.get(i);
          if (entry) {
            addBal += entry.balance;
            addPnl += entry.pnl;
          }
        }
        return {
          ...pt,
          balance: Math.round((pt.balance + addBal) * 100) / 100,
          pnl: Math.round((pt.pnl + addPnl) * 100) / 100,
        };
      });

      const startIso =
        normalizeDateIso(strategyStartDate) ||
        (equityCurve.length > 0 ? normalizeDateIso(equityCurve[0].date) : '');
      const monthsElapsed = hasCurveDate ? computeCompletedMonths(startIso, effectiveReplayDate) : 0;

      return {
        mode: 'admin_pooled' as const,
        initialPrincipal: safeBasePrincipal,
        additionalDeposited: Math.round(invNet * 100) / 100,
        totalDeposited: totalInvested,
        totalWithdrawn: 0,
        currentValue,
        totalProfit,
        roiPct,
        startDate: startIso,
        monthsElapsed,
        unlockDate: addMonthsIso(startIso, LOCK_MONTHS),
        isUnlocked: false,
        curve,
      };
    }

    if (isInvestor) {
      const sim = simulateInvestorLedger(safeBasePrincipal, equityCurve, personalApprovedTxs);
      if (sim) {
        // 12-month lock is counted from the effective date the baseline was
        // added to the account (investment_start_date), to today.
        const lockStartDate =
          normalizeDateIso(profileMeta?.investment_start_date ?? propStartDate) ||
          sim.firstDepositDate;
        const monthsElapsed = computeCompletedMonths(lockStartDate, todayIsoUTC());
        return {
          mode: 'investor' as const,
          initialPrincipal: sim.initialPrincipal,
          additionalDeposited: sim.additionalDeposited,
          totalDeposited: sim.totalDeposited,
          totalWithdrawn: sim.totalWithdrawn,
          currentValue: sim.currentValue,
          totalProfit: sim.totalProfit,
          roiPct: sim.roiPct,
          startDate: lockStartDate,
          monthsElapsed,
          unlockDate: addMonthsIso(lockStartDate, LOCK_MONTHS),
          isUnlocked: monthsElapsed >= LOCK_MONTHS && sim.currentValue > 0,
          curve: sim.curveOut,
        };
      }
      // Approved baseline whose effective date is still in the future
      // (e.g. approved 28 Dec 2026, added 1 Jan 2027): balance stays $0
      // until that date, but the period/lock wording must show the real
      // start date instead of falling back to the viewer wording.
      const futureStartDate =
        normalizeDateIso(profileMeta?.investment_start_date ?? propStartDate) ||
        normalizeDateIso(
          requests.find((r) => r.status === 'approved' && r.request_type === 'deposit')
            ?.effective_date
        );
      if (futureStartDate) {
        return {
          mode: 'investor' as const,
          initialPrincipal: 0,
          additionalDeposited: 0,
          totalDeposited: 0,
          totalWithdrawn: 0,
          currentValue: 0,
          totalProfit: 0,
          roiPct: 0,
          startDate: futureStartDate,
          monthsElapsed: computeCompletedMonths(futureStartDate, todayIsoUTC()),
          unlockDate: addMonthsIso(futureStartDate, LOCK_MONTHS),
          isUnlocked: false,
          curve: [] as CapitalEquityPoint[],
        };
      }
    }

    return {
      mode: 'viewer' as const,
      initialPrincipal: 0,
      additionalDeposited: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      currentValue: 0,
      totalProfit: 0,
      roiPct: 0,
      startDate: '',
      monthsElapsed: 0,
      unlockDate: '',
      isUnlocked: false,
      curve: [] as CapitalEquityPoint[],
    };
  }, [
    isAdmin,
    isInvestor,
    hasCurveDate,
    pooledBuckets,
    safeBasePrincipal,
    equityCurve,
    currentStrategyBal,
    strategyStartDate,
    effectiveReplayDate,
    personalApprovedTxs,
    profileMeta,
    propStartDate,
    requests,
  ]);

  const partialWithdrawAmount = Math.round(ledger.currentValue * 0.2 * 100) / 100;
  const fullWithdrawAmount = Math.round(ledger.currentValue * 100) / 100;
  const lockPct = Math.min(100, Math.round((ledger.monthsElapsed / LOCK_MONTHS) * 100));

  const pendingWithdrawExists =
    !isAdmin &&
    requests.some(
      (r) =>
        r.status === 'pending' &&
        (r.request_type === 'withdraw_20' || r.request_type === 'withdraw_all')
    );

  // Clear stale withdrawal confirmation prompts whenever the account is locked or ineligible
  useEffect(() => {
    if (pendingAction && (isAdmin || !isInvestor || !ledger.isUnlocked || pendingWithdrawExists)) {
      setPendingAction(null);
    }
  }, [pendingAction, isAdmin, isInvestor, ledger.isUnlocked, pendingWithdrawExists]);

  const activityFeed = useMemo<DisplayFeedItem[]>(() => {
    const items: DisplayFeedItem[] = [];
    let keyCounter = 0;

    if (!isAdmin) {
      for (const tx of personalApprovedTxs) {
        if (tx.type === 'deposit') {
          items.push({
            id: `tx-${tx.id}`,
            category: 'deposit',
            label: 'Capital Deposited',
            date: tx.date,
            amount: tx.amount,
            isPositive: true,
            sortKey: Date.parse(`${tx.date}T12:00:00Z`) || ++keyCounter,
          });
        } else if (tx.type === 'withdraw_20') {
          items.push({
            id: `tx-${tx.id}`,
            category: 'withdraw_20',
            label: '20% Withdrawal',
            date: tx.date,
            amount: -tx.amount,
            isPositive: false,
            sortKey: Date.parse(`${tx.date}T12:00:00Z`) || ++keyCounter,
          });
        } else if (tx.type === 'withdraw_all') {
          items.push({
            id: `tx-${tx.id}`,
            category: 'withdraw_all',
            label: 'Full Withdrawal',
            date: tx.date,
            amount: -tx.amount,
            isPositive: false,
            sortKey: Date.parse(`${tx.date}T12:00:00Z`) || ++keyCounter,
          });
        }
      }
    }

    const recentPts = ledger.curve.slice(-12);
    recentPts.forEach((pt, i) => {
      if (!pt.pnl || pt.pnl === 0) return;
      const d = normalizeDateIso(pt.date || pt.label);
      items.push({
        id: `pt-${pt.trade_num}-${i}`,
        category: pt.pnl >= 0 ? 'profit' : 'loss',
        label: pt.pnl >= 0 ? `Trade #${pt.trade_num} Gain` : `Trade #${pt.trade_num} Drawdown`,
        date: d,
        amount: pt.pnl,
        isPositive: pt.pnl >= 0,
        sortKey: (Date.parse(`${d}T00:00:00Z`) || 0) + pt.trade_num,
      });
    });

    return items.sort((a, b) => b.sortKey - a.sortKey).slice(0, 12);
  }, [isAdmin, personalApprovedTxs, ledger.curve]);

  const miniChart = useMemo(() => {
    const pts = ledger.curve;
    if (pts.length === 0) {
      return { yTicks: [] as number[], mapped: [] as Array<{ x: number; y: number; pt: CapitalEquityPoint }>, pathD: '', areaPoints: '' };
    }
    const vals = pts.map((p) => p.balance);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const spread = Math.max(maxV - minV, (ledger.totalDeposited || 1000) * 0.01);
    const yMin = Math.max(0, minV - spread * 0.2);
    const yMax = maxV + spread * 0.2;

    const mapY = (v: number) => {
      const norm = (v - yMin) / Math.max(0.01, yMax - yMin);
      return Math.round((PAD_T + PLOT_H - norm * PLOT_H) * 10) / 10;
    };

    const mapped = pts.map((pt, i) => ({
      x:
        pts.length === 1
          ? PAD_L + PLOT_W / 2
          : Math.round((PAD_L + (i / (pts.length - 1)) * PLOT_W) * 10) / 10,
      y: mapY(pt.balance),
      pt,
    }));

    const pathD = mapped.map((m, i) => `${i === 0 ? 'M' : 'L'}${m.x},${m.y}`).join(' ');
    const bottomY = PAD_T + PLOT_H;
    const areaPoints =
      mapped.length > 1
        ? `${mapped[0].x},${bottomY} ${mapped.map((m) => `${m.x},${m.y}`).join(' ')} ${mapped[mapped.length - 1].x},${bottomY}`
        : '';
    const yTicks = [0, 1, 2, 3].map((s) => yMax - ((yMax - yMin) * s) / 3);
    return { yTicks, mapped, pathD, areaPoints };
  }, [ledger.curve, ledger.totalDeposited]);

  const submitRequest = async (type: RequestType, amount: number, proofFile?: File | null): Promise<boolean> => {
    setNotice(null);
    if (!Number.isFinite(amount) || amount <= 0) {
      setNotice({ kind: 'error', text: 'Please enter a valid dollar amount greater than $0.' });
      return false;
    }

    let targetUserId = userId;
    let targetEmail = userEmail;
    let shouldMarkInitial = false;

    if (isAdmin) {
      if (type !== 'deposit') {
        setNotice({
          kind: 'error',
          text: 'Withdrawals are disabled inside the Admin pooled overview.',
        });
        return false;
      }
      if (!selectedClient) {
        setNotice({
          kind: 'error',
          text: 'Please select a client account before submitting an investment request.',
        });
        return false;
      }
      targetUserId = selectedClient.id;
      targetEmail = selectedClient.email;
      shouldMarkInitial = selectedClient.client_type !== 'investor';
    } else {
      if (!userId) {
        setNotice({ kind: 'error', text: 'Your session is still loading. Please try again.' });
        return false;
      }
      if (type === 'deposit') {
        shouldMarkInitial = !isInvestor;
      } else if (!isInvestor || !ledger.isUnlocked) {
        setPendingAction(null);
        setNotice({
          kind: 'error',
          text: 'Withdrawals are locked until the 12-month holding period is complete.',
        });
        return false;
      }
    }

    if (proofFile) {
      const proofError = validateProofFile(proofFile);
      if (proofError) {
        setNotice({ kind: 'error', text: proofError });
        return false;
      }
    } else if (!isAdmin && type === 'deposit') {
      setNotice({
        kind: 'error',
        text: 'Please upload proof of your investment (PNG, JPG, or PDF only).',
      });
      return false;
    }

    setSubmitting(true);
    try {
      const proof = proofFile ? await uploadProofFile(supabase, userId, proofFile) : null;
      const effectiveDate = type === 'deposit' ? effectiveDateNextMonthFirst() : null;
      const payloadBase = {
        user_id: targetUserId,
        user_email: targetEmail,
        request_type: type,
        amount: Math.round(amount * 100) / 100,
        replay_date: effectiveReplayDate,
        unit_price: Number(currentUnitPrice.toFixed(8)),
        after_trade_num: latestTradeNum,
        status: 'pending' as const,
      };

      let { error } = await supabase.from('capital_requests').insert({
        ...payloadBase,
        ...(shouldMarkInitial ? { is_initial: true } : {}),
        ...(effectiveDate ? { effective_date: effectiveDate } : {}),
        ...(proof || {}),
      });

      if (error && (error.code === '42703' || error.code === 'PGRST204')) {
        if (proof) {
          setNotice({
            kind: 'error',
            text: 'Proof columns are not in Supabase yet. Please run the roles/tabs migration SQL, then try again.',
          });
          return false;
        }
        const retry = await supabase.from('capital_requests').insert(payloadBase);
        error = retry.error;
      }

      if (error) {
        if (isMissingTableError(error)) {
          setTableMissing(true);
          setNotice({
            kind: 'error',
            text: "Supabase table 'capital_requests' is not created yet. Run the SQL migration first.",
          });
        } else {
          setNotice({ kind: 'error', text: `Request failed: ${error.message}` });
        }
        return false;
      }

      await loadData();
      onCapitalUpdated?.();
      setNotice({
        kind: 'success',
        text: isAdmin
          ? `${formatCurrency(amount)} investment request for ${targetEmail} sent to the Admin Approval Queue.`
          : type === 'deposit'
          ? `${REQUEST_RECEIVED_NOTE} Your ${formatCurrency(amount)} investment will be added to your account from ${formatDisplayDate(effectiveDate)} after approval.`
          : REQUEST_RECEIVED_NOTE,
      });
      return true;
    } catch (err: unknown) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Request failed. Please try again.',
      });
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = Number(depositInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(cleaned) || cleaned <= 0) {
      setNotice({ kind: 'error', text: 'Enter a valid deposit amount (e.g., 1000).' });
      return;
    }
    const ok = await submitRequest('deposit', cleaned, depositProofFile);
    if (ok) {
      setDepositInput('');
      setDepositProofFile(null);
    }
  };

  const handleConfirmWithdrawal = async (type: 'withdraw_20' | 'withdraw_all') => {
    if (isAdmin || !isInvestor || !ledger.isUnlocked) {
      setPendingAction(null);
      setNotice({
        kind: 'error',
        text: 'Withdrawals are locked until the 12-month holding period is complete.',
      });
      return;
    }
    const amt = type === 'withdraw_20' ? partialWithdrawAmount : fullWithdrawAmount;
    const ok = await submitRequest(type, amt, withdrawProofFile);
    if (ok) {
      setPendingAction(null);
      setWithdrawProofFile(null);
    }
  };

  const handleCancelPending = async (id: string) => {
    setCancellingId(id);
    setNotice(null);
    try {
      const { error } = await supabase
        .from('capital_requests')
        .delete()
        .eq('id', id)
        .eq('status', 'pending');

      if (error) {
        setNotice({ kind: 'error', text: `Could not cancel request: ${error.message}` });
        return;
      }
      setRequests((prev) => prev.filter((r) => r.id !== id));
      setNotice({ kind: 'success', text: 'Pending request cancelled.' });
    } finally {
      setCancellingId(null);
    }
  };

  const depositDisabled = submitting || (isAdmin && allClients.length === 0);
  const depositHeading = isAdmin ? 'Add Investment (For Client)' : 'Add Investment';
  const depositButtonLabel = submitting ? 'Submitting...' : '+ Add Investment';

  const showPendingConfirm =
    Boolean(pendingAction) && !isAdmin && isInvestor && ledger.isUnlocked && !pendingWithdrawExists;

  const activeMiniPt =
    hoveredIdx !== null && miniChart.mapped[hoveredIdx]
      ? miniChart.mapped[hoveredIdx].pt
      : miniChart.mapped[miniChart.mapped.length - 1]?.pt || null;

  return (
    <div className="space-y-6">
      {/* Top Info Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-600">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">
              Manage your investment, increase your capital, or withdraw funds according to policy.
            </p>
            {isAdmin && (
              <p className="mt-0.5 text-xs text-teal-700">
                Admin View: showing Our Capital ({formatCurrency(safeBasePrincipal, 0)}) + active Investors ({formatCurrency(ledger.additionalDeposited, 0)}).
              </p>
            )}
            {!isAdmin && !isInvestor && !loading && (
              <p className="mt-0.5 text-xs text-slate-500">
                No active investment yet.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="self-start sm:self-auto rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Syncing...' : 'Refresh Status'}
        </button>
      </div>

      {tableMissing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          The <code className="font-mono font-bold">capital_requests</code> table is not found in Supabase yet. Run the SQL migration in Supabase SQL Editor and click <strong>Refresh Status</strong>.
        </div>
      )}

      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-bold opacity-70 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">
              {isAdmin ? 'Our Capital + Investors' : 'Your Initial Investment'}
            </p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-slate-900">
              {formatCurrency(ledger.initialPrincipal)}
            </p>
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              {isAdmin
                ? `+ ${formatCurrency(ledger.additionalDeposited, 0)} investors (${formatCurrency(ledger.totalDeposited, 0)} total)`
                : ledger.additionalDeposited > 0
                ? `+ ${formatCurrency(ledger.additionalDeposited, 0)} added (${formatCurrency(ledger.totalDeposited, 0)} total)`
                : ledger.totalWithdrawn > 0
                ? `${formatCurrency(ledger.totalWithdrawn)} withdrawn`
                : isInvestor
                ? 'Active personal principal'
                : 'Awaiting initial investment'}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Total Profit Earned</p>
            <p
              className={`mt-1 font-mono text-2xl font-extrabold tracking-tight ${
                ledger.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {ledger.totalProfit >= 0 ? '+' : '-'}
              {formatCurrency(ledger.totalProfit)}
            </p>
            <p
              className={`mt-1 text-[11px] font-bold ${
                ledger.roiPct >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {ledger.roiPct >= 0 ? '+' : ''}
              {ledger.roiPct.toFixed(2)}% lifetime ROI
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Current Investment Value</p>
            <p className="mt-1 font-mono text-2xl font-extrabold tracking-tight text-slate-900">
              {formatCurrency(ledger.currentValue)}
            </p>
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              {isInvestor || isAdmin
                ? isSynced
                  ? 'Active & compounding live'
                  : 'Synced from latest record'
                : 'No funds deployed yet'}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3.5 rounded-xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Investment Period</p>
            <p className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">
              {isInvestor || isAdmin
                ? `${ledger.monthsElapsed} ${ledger.monthsElapsed === 1 ? 'Month' : 'Months'}`
                : 'Not Started'}
            </p>
            <p className="mt-1 text-[11px] font-medium text-slate-500">
              {ledger.startDate
                  ? ledger.startDate > todayIsoUTC()
                    ? `Starts ${formatDisplayDate(ledger.startDate)}`
                    : `Started: ${formatDisplayDate(ledger.startDate)}`
                  : 'Starts after approval'}
            </p>
          </div>
        </div>
      </div>

      {/* Main Split Grid: Deposit + Withdraw */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Left: Start Investing / Increase Your Investment (open for Viewer, Investor, and Admin) */}
        <form
          onSubmit={handleDepositSubmit}
          className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">{depositHeading}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isAdmin
                    ? 'Submit a capital request for a client account to keep Our Capital intact.'
                    : 'Add capital to grow your proportional share of strategy profits.'}
                </p>
              </div>
            </div>

            {isAdmin && (
              <div>
                <label htmlFor="ql-admin-target-client" className="block text-xs font-bold text-slate-700 mb-1.5">
                  Select Client Account
                </label>
                {allClients.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    No active client accounts found yet.
                  </p>
                ) : (
                  <select
                    id="ql-admin-target-client"
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    disabled={submitting}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 disabled:bg-slate-50"
                  >
                    {allClients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.email}) — {CLIENT_TYPE_LABELS[c.client_type]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div>
              <label htmlFor="ql-deposit-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                Enter Amount (USD)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-400">
                    $
                  </span>
                  <input
                    id="ql-deposit-input"
                    type="number"
                    min="1"
                    step="any"
                    disabled={depositDisabled}
                    value={depositInput}
                    onChange={(e) => setDepositInput(e.target.value)}
                    placeholder="e.g. 1000"
                    className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-8 pr-3 font-mono text-sm font-semibold text-slate-900 focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 disabled:bg-slate-50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={depositDisabled}
                  className="rounded-lg bg-[#0F766E] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#115E59] disabled:opacity-50 whitespace-nowrap"
                >
                  {depositButtonLabel}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="ql-deposit-proof" className="block text-xs font-bold text-slate-700 mb-1.5">
                Upload Proof of Investment (PNG, JPG, or PDF only, max 10 MB){isAdmin ? ' — optional for admin' : ''}
              </label>
              <input
                id="ql-deposit-proof"
                type="file"
                accept={PROOF_ACCEPT}
                disabled={depositDisabled}
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file) {
                    const err = validateProofFile(file);
                    if (err) {
                      setNotice({ kind: 'error', text: err });
                      setDepositProofFile(null);
                      e.target.value = '';
                      return;
                    }
                  }
                  setDepositProofFile(file);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#0F766E] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white disabled:bg-slate-50"
              />
              {depositProofFile && (
                <p className="mt-1.5 text-[11px] text-slate-500">Selected: {depositProofFile.name}</p>
              )}
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Quick Amounts
              </p>
              <div className="flex flex-wrap gap-2">
                {QUICK_DEPOSITS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={depositDisabled}
                    onClick={() => setDepositInput(String(amt))}
                    className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs font-semibold text-slate-700 transition hover:border-[#0F766E] hover:bg-teal-50 hover:text-[#0F766E] disabled:opacity-50"
                  >
                    +${amt.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            {EFFECTIVE_DATE_NOTE} Received: {formatDisplayDate(todayIsoUTC())} · Added to your account: {formatDisplayDate(effectiveDateNextMonthFirst())}. Requests go to the Admin Approval Queue.
          </p>
        </form>

        {/* Right: Withdraw Your Funds */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Withdraw Your Funds</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Policy: withdraw 20% or 100% of your capital &amp; profits after a 12-month holding period.
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                  isAdmin
                    ? 'border-slate-200 bg-slate-100 text-slate-600'
                    : ledger.isUnlocked
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-700'
                }`}
              >
                {isAdmin
                  ? 'Admin View'
                  : ledger.isUnlocked
                  ? 'Withdrawals Unlocked'
                  : isInvestor
                  ? 'Locked Period'
                  : 'Inactive'}
              </span>
            </div>

            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  12-Month Withdrawal Lock Cycle ({Math.min(ledger.monthsElapsed, LOCK_MONTHS)} / {LOCK_MONTHS} months)
                </span>
                <span
                  className={`font-bold ${
                    ledger.isUnlocked ? 'text-emerald-700' : 'text-slate-600'
                  }`}
                >
                  {ledger.isUnlocked
                    ? 'Eligible Now'
                    : ledger.unlockDate && isInvestor
                    ? `Unlocks ${formatDisplayDate(ledger.unlockDate)}`
                    : 'Starts on deposit'}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    ledger.isUnlocked ? 'bg-emerald-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${lockPct}%` }}
                />
              </div>
            </div>

            {showPendingConfirm && pendingAction ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
                <p className="text-xs font-bold text-slate-900">
                  {pendingAction === 'withdraw_20'
                    ? `Confirm 20% withdrawal request for ${formatCurrency(partialWithdrawAmount)}?`
                    : `Confirm full (100%) withdrawal request for ${formatCurrency(fullWithdrawAmount)}?`}
                </p>
                <div>
                  <label htmlFor="ql-withdraw-proof" className="block text-xs font-bold text-slate-700 mb-1.5">
                    Upload Proof (optional, PNG, JPG, or PDF only, max 10 MB)
                  </label>
                  <input
                    id="ql-withdraw-proof"
                    type="file"
                    accept={PROOF_ACCEPT}
                    disabled={submitting}
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file) {
                        const err = validateProofFile(file);
                        if (err) {
                          setNotice({ kind: 'error', text: err });
                          setWithdrawProofFile(null);
                          e.target.value = '';
                          return;
                        }
                      }
                      setWithdrawProofFile(file);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#0F766E] file:px-3 file:py-1 file:text-xs file:font-bold file:text-white"
                  />
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleConfirmWithdrawal(pendingAction)}
                    className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-bold text-white hover:bg-[#115E59] disabled:opacity-50"
                  >
                    {submitting ? 'Sending...' : 'Confirm Request'}
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setPendingAction(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isAdmin || !ledger.isUnlocked || pendingWithdrawExists || submitting}
                  onClick={() => {
                    if (!isAdmin && isInvestor && ledger.isUnlocked) setPendingAction('withdraw_20');
                  }}
                  className="rounded-lg border border-teal-200 bg-teal-50/70 px-4 py-3 text-left transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block text-xs font-bold text-[#0F766E]">Withdraw 20%</span>
                  <span className="mt-0.5 block font-mono text-sm font-extrabold text-slate-900">
                    {isInvestor ? formatCurrency(partialWithdrawAmount) : '$0.00'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isAdmin || !ledger.isUnlocked || pendingWithdrawExists || submitting}
                  onClick={() => {
                    if (!isAdmin && isInvestor && ledger.isUnlocked) setPendingAction('withdraw_all');
                  }}
                  className="rounded-lg border border-rose-200 bg-rose-50/70 px-4 py-3 text-left transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="block text-xs font-bold text-rose-700">Withdraw 100%</span>
                  <span className="mt-0.5 block font-mono text-sm font-extrabold text-slate-900">
                    {isInvestor ? formatCurrency(fullWithdrawAmount) : '$0.00'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <p className="border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            {pendingWithdrawExists
              ? 'You already have a pending withdrawal request awaiting admin review.'
              : isAdmin
              ? 'Withdrawals are disabled inside Admin pooled overview.'
              : !ledger.isUnlocked && ledger.unlockDate
              ? `Withdrawal is locked until you complete 12 months. Withdrawal opens on ${formatDisplayDate(ledger.unlockDate)}. Add Investment is still open.`
              : 'After admin approval, the amount is cut from your portfolio and you receive it within 2 to 5 working business days.'}
          </p>
        </div>
      </div>

      {/* Bottom Split Grid: Capital Progression Mini Chart + Activity Feed */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isAdmin ? 'Pooled Capital Progression' : 'Personal Capital Progression'}
              </h3>
              <p className="text-xs text-slate-500">
                {isAdmin
                  ? 'Our Capital base curve plus active investor capital.'
                  : 'Tracks only your personal invested balance over time.'}
              </p>
            </div>
            {activeMiniPt && (
              <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700">
                {normalizeDateIso(activeMiniPt.date || activeMiniPt.label) || 'Latest'}:{' '}
                <strong className="text-[#0284C7]">{formatCurrency(activeMiniPt.balance)}</strong>
              </div>
            )}
          </div>

          {miniChart.mapped.length === 0 ? (
            <div className="flex h-[180px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400">
              No personal equity points recorded yet.
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                className="h-auto w-full min-w-[420px] select-none"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0F766E" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                {miniChart.yTicks.map((val, idx) => {
                  const yPos = PAD_T + (idx / (miniChart.yTicks.length - 1)) * PLOT_H;
                  return (
                    <g key={idx}>
                      <line x1={PAD_L} y1={yPos} x2={PAD_L + PLOT_W} y2={yPos} stroke="#F1F5F9" strokeWidth="1" />
                      <text x="6" y={yPos + 4} fill="#64748B" fontSize="10" fontFamily="monospace">
                        {formatCompactAxis(val)}
                      </text>
                    </g>
                  );
                })}
                {miniChart.areaPoints && (
                  <polygon points={miniChart.areaPoints} fill={`url(#${gradId})`} />
                )}
                {miniChart.mapped.length > 1 && (
                  <path
                    d={miniChart.pathD}
                    fill="none"
                    stroke="#0F766E"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {miniChart.mapped.map((m, idx) => {
                  const step = Math.max(1, Math.ceil(miniChart.mapped.length / 45));
                  const isLast = idx === miniChart.mapped.length - 1;
                  if (!isLast && idx !== hoveredIdx && miniChart.mapped.length > 45 && idx % step !== 0) {
                    return null;
                  }
                  return (
                    <circle
                      key={idx}
                      cx={m.x}
                      cy={m.y}
                      r={idx === hoveredIdx ? 4.5 : isLast ? 3.5 : 2}
                      fill={idx === hoveredIdx ? '#0284C7' : isLast ? '#10B981' : '#0F766E'}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                    />
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Recent Activity Feed */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Recent Capital Activity</h3>
          {activityFeed.length === 0 ? (
            <div className="flex h-[180px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-400">
              No capital activity recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[210px] overflow-y-auto pr-1">
              {activityFeed.map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <p className="font-semibold text-slate-800">{item.label}</p>
                    <p className="font-mono text-[10px] text-slate-400">{formatDisplayDate(item.date)}</p>
                  </div>
                  <span
                    className={`font-mono font-bold ${
                      item.isPositive ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {item.amount >= 0 ? '+' : '-'}
                    {formatCurrency(item.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Capital Request History Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            {isAdmin ? 'All Capital Requests' : 'Your Capital Requests'}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                {isAdmin && <th className="py-3 px-4">Client</th>}
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="py-6 text-center text-slate-400">
                    Loading requests...
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 6 : 5} className="py-6 text-center text-slate-400">
                    No deposit or withdrawal requests submitted yet.
                  </td>
                </tr>
              ) : (
                requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    {isAdmin && (
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {r.user_email}
                      </td>
                    )}
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {requestTypeLabel(r.request_type)}
                      {r.effective_date && (
                        <span className="block text-[10px] font-medium text-slate-500">
                          Added to account: {formatDisplayDate(r.effective_date)}
                        </span>
                      )}
                      {r.proof_file_name && (
                        <span className="block text-[10px] font-medium text-slate-500">
                          Proof: {r.proof_file_name}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                      {formatCurrency(Number(r.settled_amount ?? r.amount) || 0)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">
                      {formatDisplayDate(r.settled_date || r.replay_date)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          r.status === 'approved'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : r.status === 'rejected'
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {r.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={cancellingId === r.id}
                          onClick={() => handleCancelPending(r.id)}
                          className="text-rose-600 hover:underline font-semibold disabled:opacity-50"
                        >
                          {cancellingId === r.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      ) : (
                        <span className="text-slate-400">{r.admin_note || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}