'use client';

import { useState, useEffect, useMemo, useId, useCallback } from 'react';
import { createClient } from '@/lib/supabaseClient';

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
}

interface NormalizedApprovedTx {
  id: string;
  type: RequestType;
  label: string;
  date: string;
  requestedAmount: number;
  effectiveUnitPrice: number;
  afterTradeNum: number;
  createdMs: number;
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
}

const QUICK_DEPOSITS = [1000, 5000, 10000, 25000, 50000];
const CHART_W = 560;
const CHART_H = 195;
const PAD_L = 62;
const PAD_R = 16;
const PAD_T = 26;
const PAD_B = 28;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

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
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function formatDisplayDate(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatUtcTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return `${dt.toISOString().slice(0, 10)} ${dt.toISOString().slice(11, 16)} UTC`;
}

function formatAxisDate(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function addMonthsUTC(isoDate: string, months: number): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [y, m, d] = parts;
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDay);
  const mm = String(targetMonth).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

function daysBetweenUTC(startIso: string, endIso: string): number {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return 0;
  return Math.round((e - s) / 86400000);
}

function requestTypeLabel(t: RequestType): string {
  if (t === 'deposit') return 'Add Investment';
  if (t === 'withdraw_20') return '20% Withdrawal';
  return 'Full Withdrawal';
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    /capital_requests.*schema cache|relation.*capital_requests.*does not exist/i.test(err.message || '')
  );
}

export default function WithdrawInvestTab({
  userId,
  userEmail,
  replayDate,
  strategyStartDate,
  basePrincipal,
  strategyBalance,
  equityCurve,
  isSynced,
}: WithdrawInvestTabProps) {
  const supabase = useMemo(() => createClient(), []);
  const gradientId = useId();

  const safeBase = basePrincipal > 0 ? basePrincipal : 100000;
  const unitPrice = strategyBalance > 0 ? strategyBalance / safeBase : 1;
  const latestTradeNum =
    equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].trade_num : 0;
  const effectiveStart =
    strategyStartDate || equityCurve[0]?.date || replayDate || '2018-01-03';
  const activeDate = replayDate || effectiveStart;

  const [requests, setRequests] = useState<CapitalRequestRow[]>([]);
  const [loadingRequests, setLoadingRequests] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState<boolean>(false);

  const [depositInput, setDepositInput] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<'withdraw_20' | 'withdraw_all' | null>(null);
  const [showAllModal, setShowAllModal] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'all' | 'capital' | 'trades'>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const fetchRequests = useCallback(
    async (silent = false) => {
      if (!userId) return;
      if (!silent) setLoadingRequests(true);
      try {
        const { data, error } = await supabase
          .from('capital_requests')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (error) {
          if (isMissingTableError(error)) {
            setTableMissing(true);
          } else if (!silent) {
            setNotice({ kind: 'error', text: `Failed to sync requests: ${error.message}` });
          }
          return;
        }
        setTableMissing(false);
        setRequests((data as CapitalRequestRow[]) || []);
      } finally {
        if (!silent) setLoadingRequests(false);
      }
    },
    [supabase, userId]
  );

  // Initial load + quiet 10s poll while tab is visible so admin approvals reflect automatically
  useEffect(() => {
    if (!userId) return;
    fetchRequests(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRequests(true);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [userId, fetchRequests]);

  // Build normalized approved transactions strictly sorted chronologically
  const approvedTxs = useMemo<NormalizedApprovedTx[]>(() => {
    return requests
      .filter((r) => r.status === 'approved')
      .map((r) => {
        const up = Number(r.settled_unit_price ?? r.unit_price);
        const amt = Number(r.settled_amount ?? r.amount);
        return {
          id: r.id,
          type: r.request_type,
          label:
            r.request_type === 'deposit'
              ? 'Investment Added'
              : r.request_type === 'withdraw_20'
                ? '20% Withdrawal'
                : 'Full Withdrawal',
          date: r.settled_date || r.replay_date,
          requestedAmount: Number.isFinite(amt) && amt > 0 ? amt : 0,
          effectiveUnitPrice: Number.isFinite(up) && up > 0 ? up : 1,
          afterTradeNum: r.settled_after_trade_num ?? r.after_trade_num ?? 0,
          createdMs: Date.parse(r.created_at) || 0,
        };
      })
      .sort((a, b) => a.afterTradeNum - b.afterTradeNum || a.createdMs - b.createdMs);
  }, [requests]);

  // Replay approved transactions against initial principal to derive exact live balance & feed
  const ledgerSummary = useMemo(() => {
    let units = safeBase; // Initial deployment at unit price 1.0
    let totalDeposited = safeBase;
    let totalWithdrawn = 0;
    let positionStartDate = effectiveStart;
    let cycleAnchorDate = effectiveStart;
    let latestApprovedDate = '';
    const settledEvents: {
      id: string;
      type: RequestType;
      label: string;
      date: string;
      amount: number;
      afterTradeNum: number;
      createdMs: number;
    }[] = [
      {
        id: 'init-0',
        type: 'deposit',
        label: 'Initial Investment',
        date: effectiveStart,
        amount: safeBase,
        afterTradeNum: 0,
        createdMs: 0,
      },
    ];

    for (const tx of approvedTxs) {
      if (tx.date > latestApprovedDate) latestApprovedDate = tx.date;

      if (tx.type === 'deposit') {
        const wasEmpty = units <= 1e-6;
        const delta = tx.requestedAmount / tx.effectiveUnitPrice;
        units += delta;
        totalDeposited = Math.round((totalDeposited + tx.requestedAmount) * 100) / 100;
        if (wasEmpty) {
          positionStartDate = tx.date;
          cycleAnchorDate = tx.date;
        }
        settledEvents.push({
          id: tx.id,
          type: tx.type,
          label: wasEmpty ? 'New Investment Cycle' : 'Investment Added',
          date: tx.date,
          amount: tx.requestedAmount,
          afterTradeNum: tx.afterTradeNum,
          createdMs: tx.createdMs,
        });
      } else if (tx.type === 'withdraw_20') {
        const availVal = units * tx.effectiveUnitPrice;
        const payout = Math.round(Math.min(tx.requestedAmount, availVal) * 100) / 100;
        const delta = payout / tx.effectiveUnitPrice;
        units = Math.max(0, units - delta);
        totalWithdrawn = Math.round((totalWithdrawn + payout) * 100) / 100;
        cycleAnchorDate = tx.date;
        settledEvents.push({
          id: tx.id,
          type: tx.type,
          label: '20% Withdrawal',
          date: tx.date,
          amount: payout,
          afterTradeNum: tx.afterTradeNum,
          createdMs: tx.createdMs,
        });
      } else if (tx.type === 'withdraw_all') {
        const payout = Math.round(Math.max(0, units * tx.effectiveUnitPrice) * 100) / 100;
        units = 0;
        totalWithdrawn = Math.round((totalWithdrawn + payout) * 100) / 100;
        settledEvents.push({
          id: tx.id,
          type: tx.type,
          label: 'Full Withdrawal',
          date: tx.date,
          amount: payout,
          afterTradeNum: tx.afterTradeNum,
          createdMs: tx.createdMs,
        });
      }
    }

    const hasActivePosition = units > 1e-6;
    const currentValue = hasActivePosition ? Math.max(0, units * unitPrice) : 0;
    const totalProfit = currentValue + totalWithdrawn - totalDeposited;
    const profitPct = totalDeposited > 0 ? (totalProfit / totalDeposited) * 100 : 0;
    const addedCapital = Math.max(0, totalDeposited - safeBase);

    return {
      units,
      totalDeposited,
      totalWithdrawn,
      addedCapital,
      hasActivePosition,
      currentValue,
      totalProfit,
      profitPct,
      positionStartDate,
      cycleAnchorDate,
      latestApprovedDate,
      settledEvents,
    };
  }, [approvedTxs, safeBase, effectiveStart, unitPrice]);

  // Pending request metrics
  const pendingDeposits = useMemo(
    () => requests.filter((r) => r.status === 'pending' && r.request_type === 'deposit'),
    [requests]
  );
  const totalPendingDeposits = useMemo(
    () => pendingDeposits.reduce((acc, r) => acc + (Number(r.amount) || 0), 0),
    [pendingDeposits]
  );
  const pendingWithdrawal = useMemo(
    () =>
      requests.find(
        (r) =>
          r.status === 'pending' &&
          (r.request_type === 'withdraw_20' || r.request_type === 'withdraw_all')
      ) || null,
    [requests]
  );

  // 12-Month Holding Policy Calculation (synced to active replay date)
  const unlockDate = addMonthsUTC(ledgerSummary.cycleAnchorDate, 12);
  const totalCycleDays = Math.max(1, daysBetweenUTC(ledgerSummary.cycleAnchorDate, unlockDate));
  const elapsedDays = Math.max(0, daysBetweenUTC(ledgerSummary.cycleAnchorDate, activeDate));
  const totalPositionDays = Math.max(0, daysBetweenUTC(ledgerSummary.positionStartDate, activeDate));
  const elapsedMonths = Math.floor(totalPositionDays / 30.4375);
  const cycleMonthsElapsed = Math.min(12, Math.floor(elapsedDays / 30.4375));
  const daysRemaining = Math.max(0, daysBetweenUTC(activeDate, unlockDate));
  const lockProgressPct = Math.min(100, Math.max(0, (elapsedDays / totalCycleDays) * 100));
  const isWithdrawalEligible = ledgerSummary.hasActivePosition && activeDate >= unlockDate;
  const partialWithdrawAmount = Math.round(ledgerSummary.currentValue * 0.2 * 100) / 100;
  const isClockRewound = Boolean(
    replayDate && ledgerSummary.latestApprovedDate && replayDate < ledgerSummary.latestApprovedDate
  );

  // Chronological merge of live equityCurve + approved transactions for chart & trade feed
  const { chartPoints, tradeEvents } = useMemo(() => {
    const points: { date: string; value: number; tradeNum: number }[] = [];
    const trades: DisplayFeedItem[] = [];

    if (equityCurve.length === 0) {
      points.push({ date: activeDate, value: ledgerSummary.currentValue, tradeNum: 0 });
      return { chartPoints: points, tradeEvents: trades };
    }

    let runningUnits = safeBase;
    let txIdx = 0;

    const applyTx = (tx: NormalizedApprovedTx) => {
      if (tx.type === 'deposit') {
        runningUnits += tx.requestedAmount / tx.effectiveUnitPrice;
      } else if (tx.type === 'withdraw_20') {
        const availVal = runningUnits * tx.effectiveUnitPrice;
        const payout = Math.min(tx.requestedAmount, availVal);
        runningUnits = Math.max(0, runningUnits - payout / tx.effectiveUnitPrice);
      } else if (tx.type === 'withdraw_all') {
        runningUnits = 0;
      }
    };

    for (const pt of equityCurve) {
      const up = pt.balance > 0 ? pt.balance / safeBase : 1;

      while (txIdx < approvedTxs.length && approvedTxs[txIdx].afterTradeNum < pt.trade_num) {
        applyTx(approvedTxs[txIdx]);
        txIdx++;
      }

      if (pt.trade_num > 0 && runningUnits > 1e-6 && pt.pnl !== 0) {
        const scaledPnl = (pt.pnl / safeBase) * runningUnits;
        const positive = scaledPnl >= 0;
        trades.push({
          id: `tr-${pt.trade_num}`,
          category: positive ? 'profit' : 'loss',
          label: positive ? 'Profit Credited' : 'Trade Drawdown',
          date: pt.date || activeDate,
          amount: Math.abs(scaledPnl),
          isPositive: positive,
          sortKey: pt.trade_num * 1000,
        });
      }

      while (txIdx < approvedTxs.length && approvedTxs[txIdx].afterTradeNum === pt.trade_num) {
        applyTx(approvedTxs[txIdx]);
        txIdx++;
      }

      points.push({
        date: pt.date || activeDate,
        value: Math.max(0, runningUnits * up),
        tradeNum: pt.trade_num,
      });
    }

    if (txIdx < approvedTxs.length) {
      while (txIdx < approvedTxs.length) {
        applyTx(approvedTxs[txIdx]);
        txIdx++;
      }
      if (points.length > 0) {
        points[points.length - 1] = {
          ...points[points.length - 1],
          value: Math.max(0, runningUnits * unitPrice),
        };
      }
    }

    return { chartPoints: points, tradeEvents: trades };
  }, [approvedTxs, equityCurve, safeBase, activeDate, ledgerSummary.currentValue, unitPrice]);

  // Combined recent transactions feed (approved capital events + trade profits/losses)
  const combinedFeed = useMemo<DisplayFeedItem[]>(() => {
    const capitalItems: DisplayFeedItem[] = ledgerSummary.settledEvents.map((ev, idx) => ({
      id: ev.id,
      category: ev.type,
      label: ev.label,
      date: ev.date,
      amount: ev.amount,
      isPositive: ev.type === 'deposit',
      sortKey: ev.afterTradeNum * 1000 + 100 + idx,
    }));
    return [...capitalItems, ...tradeEvents].sort((a, b) => b.sortKey - a.sortKey);
  }, [ledgerSummary.settledEvents, tradeEvents]);

  const filteredModalFeed = useMemo(() => {
    if (feedFilter === 'capital') {
      return combinedFeed.filter(
        (item) =>
          item.category === 'deposit' ||
          item.category === 'withdraw_20' ||
          item.category === 'withdraw_all'
      );
    }
    if (feedFilter === 'trades') {
      return combinedFeed.filter((item) => item.category === 'profit' || item.category === 'loss');
    }
    return combinedFeed;
  }, [combinedFeed, feedFilter]);

  const recentFeed = combinedFeed.slice(0, 5);

  // SVG Chart Geometry
  const chartGeom = useMemo(() => {
    if (chartPoints.length === 0) return null;
    const values = chartPoints.map((p) => p.value);
    const minRaw = Math.min(...values);
    const maxRaw = Math.max(...values);
    const span = Math.max(1, maxRaw - minRaw);
    const pad = maxRaw === minRaw ? Math.max(1000, maxRaw * 0.1) : span * 0.16;
    const yMin = Math.max(0, minRaw - pad * 0.6);
    const yMax = maxRaw + pad;
    const ySpan = Math.max(1, yMax - yMin);

    const mapped = chartPoints.map((p, idx) => {
      const x =
        chartPoints.length === 1
          ? PAD_L + PLOT_W / 2
          : PAD_L + (idx / (chartPoints.length - 1)) * PLOT_W;
      const y = PAD_T + (1 - (p.value - yMin) / ySpan) * PLOT_H;
      return { ...p, x, y };
    });

    const lineD = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const lastPt = mapped[mapped.length - 1];
    const firstPt = mapped[0];
    const areaD = `${lineD} L ${lastPt.x.toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} L ${firstPt.x.toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} Z`;

    const yTicks = [0, 0.33, 0.66, 1].map((t) => ({
      val: yMax - t * ySpan,
      y: PAD_T + t * PLOT_H,
    }));

    const xTickIndices = Array.from(
      new Set([
        0,
        Math.floor((mapped.length - 1) * 0.33),
        Math.floor((mapped.length - 1) * 0.66),
        mapped.length - 1,
      ])
    );
    const xTicks = xTickIndices.map((idx) => ({
      x: mapped[idx].x,
      label: formatAxisDate(mapped[idx].date),
    }));

    const step = Math.max(1, Math.ceil(mapped.length / 80));
    const markerIndices = mapped
      .map((_, i) => i)
      .filter((i) => i === 0 || i === mapped.length - 1 || i % step === 0);

    return { mapped, lineD, areaD, yTicks, xTicks, markerIndices };
  }, [chartPoints]);

  const activePoint =
    chartGeom && hoveredIdx !== null && chartGeom.mapped[hoveredIdx]
      ? chartGeom.mapped[hoveredIdx]
      : chartGeom
        ? chartGeom.mapped[chartGeom.mapped.length - 1]
        : null;

  // Submit request to Supabase (pending admin approval)
  const submitRequest = async (type: RequestType, amount: number) => {
    if (!userId) {
      setNotice({ kind: 'error', text: 'Your session is still loading. Please try again in a moment.' });
      return false;
    }
    if (!isSynced) {
      setNotice({ kind: 'error', text: 'Waiting for live strategy pricing before submitting.' });
      return false;
    }

    setSubmitting(true);
    setNotice(null);
    try {
      const { error } = await supabase.from('capital_requests').insert({
        user_id: userId,
        user_email: userEmail || 'client@quantlensai.com',
        request_type: type,
        amount: Math.round(amount * 100) / 100,
        replay_date: activeDate,
        unit_price: Number(unitPrice.toFixed(8)),
        after_trade_num: latestTradeNum,
        status: 'pending',
      });

      if (error) {
        if (isMissingTableError(error)) {
          setTableMissing(true);
          setNotice({
            kind: 'error',
            text: "Supabase table 'capital_requests' is not created yet. Run the SQL migration first.",
          });
        } else if (error.code === '23505') {
          setNotice({
            kind: 'error',
            text: 'You already have a pending withdrawal request awaiting admin approval.',
          });
        } else {
          setNotice({ kind: 'error', text: `Could not submit request: ${error.message}` });
        }
        return false;
      }

      await fetchRequests(true);
      return true;
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestDeposit = async () => {
    const cleaned = Number(depositInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(cleaned) || cleaned <= 0) {
      setNotice({ kind: 'error', text: 'Please enter a valid investment amount greater than $0.' });
      return;
    }
    const ok = await submitRequest('deposit', cleaned);
    if (ok) {
      setDepositInput('');
      setPendingAction(null);
      setNotice({
        kind: 'success',
        text: `Investment request of ${formatCurrency(cleaned)} submitted to the Admin Approval Queue. It will be added to your balance once approved.`,
      });
    }
  };

  const handleConfirmWithdrawal = async (type: 'withdraw_20' | 'withdraw_all') => {
    if (!isWithdrawalEligible || pendingWithdrawal) return;
    const amt = type === 'withdraw_20' ? partialWithdrawAmount : Math.round(ledgerSummary.currentValue * 100) / 100;
    if (amt <= 0) return;

    const ok = await submitRequest(type, amt);
    if (ok) {
      setPendingAction(null);
      setNotice({
        kind: 'success',
        text: `${requestTypeLabel(type)} request of ${formatCurrency(amt)} submitted to the Admin Approval Queue.`,
      });
    }
  };

  const handleCancelRequest = async (reqId: string) => {
    setCancelingId(reqId);
    setNotice(null);
    try {
      const { error } = await supabase
        .from('capital_requests')
        .delete()
        .eq('id', reqId)
        .eq('user_id', userId)
        .eq('status', 'pending');

      if (error) {
        setNotice({ kind: 'error', text: `Failed to cancel request: ${error.message}` });
        return;
      }
      await fetchRequests(true);
      setNotice({ kind: 'success', text: 'Pending request cancelled.' });
    } finally {
      setCancelingId(null);
    }
  };

  const renderTxBadge = (category: DisplayFeedItem['category']) => {
    switch (category) {
      case 'profit':
        return (
          <span className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 10l7-7m0 0l7 7m-7-7v18" />
            </svg>
          </span>
        );
      case 'loss':
        return (
          <span className="w-8 h-8 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
          </span>
        );
      case 'deposit':
        return (
          <span className="w-8 h-8 rounded-full bg-sky-100 text-sky-600 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          </span>
        );
      case 'withdraw_20':
        return (
          <span className="w-8 h-8 rounded-full bg-violet-100 text-violet-600 flex items-center justify-center shrink-0 text-xs font-extrabold">
            %
          </span>
        );
      case 'withdraw_all':
        return (
          <span className="w-8 h-8 rounded-full bg-slate-800 text-white flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2h5a2 2 0 012 2v1" />
            </svg>
          </span>
        );
    }
  };

  const renderStatusPill = (status: RequestStatus) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
          Approved
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
          Rejected
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
        Pending Approval
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Clean Header Bar (Subtitle line removed) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <p className="text-sm font-semibold text-slate-900">
            Manage your investment, increase your capital, or withdraw funds according to policy.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchRequests(false)}
          disabled={loadingRequests}
          className="self-start sm:self-auto px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition"
        >
          {loadingRequests ? 'Syncing...' : 'Refresh Status'}
        </button>
      </div>

      {/* Missing Supabase Table Notice */}
      {tableMissing && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs font-medium">
          The <code className="font-mono font-bold">capital_requests</code> table is not found in Supabase yet. Run the SQL migration in Supabase SQL Editor and click <strong>Refresh Status</strong>.
        </div>
      )}

      {/* Engine Rewound Warning */}
      {isClockRewound && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-xs">
          The replay clock (<strong className="font-mono">{replayDate}</strong>) is earlier than your latest approved transaction (<strong className="font-mono">{ledgerSummary.latestApprovedDate}</strong>). Advance the replay clock forward to view aligned dates.
        </div>
      )}

      {/* Status Notice Banner */}
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-medium border ${
            notice.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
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

      {/* 1. FOUR TOP KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Your Initial Investment</p>
            <p className="text-xl font-extrabold font-mono text-slate-900 mt-1 truncate">
              {formatCurrency(safeBase)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 font-mono">
              {ledgerSummary.addedCapital > 0
                ? `+ ${formatCurrency(ledgerSummary.addedCapital, 0)} added (${formatCurrency(ledgerSummary.totalDeposited, 0)} total)`
                : 'No approved top-ups yet'}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex items-start gap-4">
          <div
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
              ledgerSummary.totalProfit >= 0
                ? 'bg-emerald-50 border-emerald-100 text-emerald-600'
                : 'bg-rose-50 border-rose-100 text-rose-600'
            }`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Total Profit Earned</p>
            <p
              className={`text-xl font-extrabold font-mono mt-1 truncate ${
                ledgerSummary.totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {ledgerSummary.totalProfit >= 0 ? '+' : '-'}
              {formatCurrency(ledgerSummary.totalProfit)}
            </p>
            <p
              className={`text-[11px] font-bold font-mono mt-1 ${
                ledgerSummary.profitPct >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {ledgerSummary.profitPct >= 0 ? '+' : ''}
              {ledgerSummary.profitPct.toFixed(2)}% lifetime ROI
            </p>
          </div>
        </div>

        <div className="bg-sky-50/70 rounded-xl border border-sky-200 p-5 shadow-sm flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-violet-100 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-600">Current Investment Value</p>
            <p className="text-xl font-extrabold font-mono text-slate-900 mt-1 truncate">
              {formatCurrency(ledgerSummary.currentValue)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 font-mono">
              {ledgerSummary.totalWithdrawn > 0
                ? `Withdrawn: ${formatCurrency(ledgerSummary.totalWithdrawn, 0)}`
                : ledgerSummary.hasActivePosition
                  ? 'Active & compounding live'
                  : 'Position closed (0% invested)'}
            </p>
          </div>
        </div>

        <div className="bg-amber-50/50 rounded-xl border border-amber-200 p-5 shadow-sm flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-600">Investment Period</p>
            <p className="text-xl font-extrabold text-slate-900 mt-1">
              {elapsedMonths} {elapsedMonths === 1 ? 'Month' : 'Months'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              Started: {formatDisplayDate(ledgerSummary.positionStartDate)}
            </p>
          </div>
        </div>
      </div>

      {/* 2. MIDDLE ACTION CARDS: INCREASE INVESTMENT & WITHDRAW FUNDS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Increase Your Investment */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Increase Your Investment</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Request to add capital to grow your proportional share of strategy profits.
                  </p>
                </div>
              </div>
              {totalPendingDeposits > 0 && (
                <span className="whitespace-nowrap shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 font-mono">
                  {formatCurrency(totalPendingDeposits, 0)} Pending
                </span>
              )}
            </div>

            <div>
              <label
                htmlFor="ql-deposit-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Enter Amount (USD)
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm font-bold">
                    $
                  </span>
                  <input
                    id="ql-deposit-input"
                    type="number"
                    min="1"
                    step="any"
                    placeholder="e.g. 5000"
                    value={depositInput}
                    onChange={(e) => setDepositInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleRequestDeposit()}
                    className="w-full pl-8 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!isSynced || submitting || tableMissing}
                  onClick={handleRequestDeposit}
                  className="px-4 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs font-bold transition shadow-sm shrink-0"
                >
                  {submitting ? 'Sending...' : '+ Add Investment'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 mt-3">
                {QUICK_DEPOSITS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDepositInput(String(amt))}
                    className="px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold bg-slate-50 border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 transition"
                  >
                    +${amt.toLocaleString('en-US')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
            <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0 text-[11px] font-bold">
              ✓
            </span>
            <span>
              Your investment request is sent to the Admin Approval Queue and starts compounding once approved.
            </span>
          </div>
        </div>

        {/* Right: Withdraw Your Funds (12-Month Lock + Pending Queue Guard) */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-violet-50 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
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
              className={`self-start sm:self-auto whitespace-nowrap shrink-0 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                pendingWithdrawal
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : !ledgerSummary.hasActivePosition
                    ? 'bg-slate-100 text-slate-500 border-slate-200'
                    : isWithdrawalEligible
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-violet-50 text-violet-700 border-violet-200'
              }`}
            >
              {pendingWithdrawal
                ? 'Approval Pending'
                : !ledgerSummary.hasActivePosition
                  ? 'No Active Balance'
                  : isWithdrawalEligible
                    ? 'Withdrawals Unlocked'
                    : `${daysRemaining}d to Unlock`}
            </span>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="text-slate-600">
                12-Month Withdrawal Lock Cycle ({cycleMonthsElapsed} / 12 months)
              </span>
              <span className="font-mono text-slate-700">
                {isWithdrawalEligible
                  ? 'Eligible Now'
                  : `Unlocks ${formatDisplayDate(unlockDate)}`}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isWithdrawalEligible ? 'bg-emerald-500' : 'bg-violet-500'
                }`}
                style={{ width: `${lockProgressPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Option A: Withdraw 20% */}
            <div className="relative rounded-xl border border-violet-200 bg-violet-50/40 p-4 pt-5 flex flex-col justify-between gap-4">
              <span className="absolute -top-2.5 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-violet-600 text-white shadow-sm">
                After 12 Months
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Withdraw 20%</h3>
                <p className="text-xs text-slate-600 mt-1">
                  After 12 months, withdraw 20% of your current value while keeping 80% invested.
                </p>
                <p className="text-xs font-mono font-bold text-violet-700 mt-2">
                  20% Amount: {formatCurrency(partialWithdrawAmount)}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !isSynced ||
                  !isWithdrawalEligible ||
                  Boolean(pendingWithdrawal) ||
                  partialWithdrawAmount <= 0 ||
                  submitting ||
                  tableMissing
                }
                onClick={() => setPendingAction('withdraw_20')}
                className="w-full py-2.5 px-3 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white disabled:bg-violet-200 disabled:text-violet-600 disabled:cursor-not-allowed transition"
              >
                {pendingWithdrawal
                  ? 'Approval Pending'
                  : isWithdrawalEligible
                    ? 'Request 20% Withdrawal'
                    : 'Locked (12-Month Hold)'}
              </button>
            </div>

            {/* Option B: Withdraw All */}
            <div className="relative rounded-xl border border-slate-200 bg-slate-50/60 p-4 pt-5 flex flex-col justify-between gap-4">
              <span className="absolute -top-2.5 right-3 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#080E1A] text-white shadow-sm">
                After 12 Months
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Withdraw All</h3>
                <p className="text-xs text-slate-600 mt-1">
                  After 12 months, remove your entire investment along with all earned profits to close your position.
                </p>
                <p className="text-xs font-mono font-bold text-slate-900 mt-2">
                  Full Payout: {formatCurrency(ledgerSummary.currentValue)}
                </p>
              </div>
              <button
                type="button"
                disabled={
                  !isSynced ||
                  !isWithdrawalEligible ||
                  Boolean(pendingWithdrawal) ||
                  ledgerSummary.currentValue <= 0 ||
                  submitting ||
                  tableMissing
                }
                onClick={() => setPendingAction('withdraw_all')}
                className="w-full py-2.5 px-3 rounded-lg text-xs font-bold bg-[#080E1A] hover:bg-slate-800 text-white disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
              >
                {pendingWithdrawal
                  ? 'Approval Pending'
                  : isWithdrawalEligible
                    ? 'Request Full Withdrawal'
                    : 'Locked (12-Month Hold)'}
              </button>
            </div>
          </div>

          {/* Inline Request Confirmation Drawer */}
          {pendingAction && (
            <div className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-700">
                {pendingAction === 'withdraw_20' ? (
                  <>
                    Submit a <strong className="font-mono text-violet-700">{formatCurrency(partialWithdrawAmount)}</strong> (20%) withdrawal request to the <strong>Admin Approval Queue</strong>? Your balance updates once approved.
                  </>
                ) : (
                  <>
                    Submit a full withdrawal request of <strong className="font-mono text-slate-900">{formatCurrency(ledgerSummary.currentValue)}</strong> (100%) to the <strong>Admin Approval Queue</strong>? Your position closes once approved.
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleConfirmWithdrawal(pendingAction)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white transition"
                >
                  {submitting ? 'Submitting...' : 'Submit Request'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. SUBMITTED CAPITAL REQUESTS & APPROVAL STATUS */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
              Capital Requests &amp; Approval Status
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every Add Investment, Withdraw 20%, and Withdraw All request is tracked here with live admin status.
            </p>
          </div>
          <span className="text-[11px] font-mono font-semibold text-slate-500">
            {requests.filter((r) => r.status === 'pending').length} Pending · {requests.length} Total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-5">Request Type</th>
                <th className="py-3 px-5 text-right">Amount (USD)</th>
                <th className="py-3 px-5 text-center">Strategy Date</th>
                <th className="py-3 px-5 text-center">Submitted</th>
                <th className="py-3 px-5 text-center">Status</th>
                <th className="py-3 px-5">Admin Note</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
              {loadingRequests ? (
                <tr>
                  <td colSpan={7} className="py-8 px-5 text-center text-slate-400">
                    Loading your capital requests...
                  </td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-5 text-center text-slate-500">
                    No investment or withdrawal requests submitted yet.
                  </td>
                </tr>
              ) : (
                requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-5 font-bold text-slate-900">
                      {requestTypeLabel(r.request_type)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono font-extrabold text-slate-900">
                      {formatCurrency(Number(r.settled_amount ?? r.amount))}
                    </td>
                    <td className="py-3 px-5 text-center font-mono text-slate-600">
                      {r.settled_date || r.replay_date}
                    </td>
                    <td className="py-3 px-5 text-center font-mono text-slate-500 text-[11px]">
                      {formatUtcTimestamp(r.created_at)}
                    </td>
                    <td className="py-3 px-5 text-center">{renderStatusPill(r.status)}</td>
                    <td className="py-3 px-5 text-slate-500 max-w-[200px] truncate" title={r.admin_note || ''}>
                      {r.admin_note || '—'}
                    </td>
                    <td className="py-3 px-5 text-right">
                      {r.status === 'pending' ? (
                        <button
                          type="button"
                          disabled={cancelingId === r.id}
                          onClick={() => handleCancelRequest(r.id)}
                          className="text-xs font-semibold text-rose-600 hover:text-rose-800 disabled:opacity-50"
                        >
                          {cancelingId === r.id ? 'Canceling...' : 'Cancel'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Finalized</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. BOTTOM PANEL: INVESTMENT OVERVIEW CHART + RECENT TRANSACTIONS */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        <div className="lg:col-span-7 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Investment Overview</h2>
              <p className="text-[11px] text-slate-500">
                Your actual compounded account value after approved deposits, profits &amp; withdrawals
              </p>
            </div>
            {activePoint && (
              <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-mono font-bold shadow-sm">
                {formatCurrency(activePoint.value)}
                <span className="font-normal opacity-85 ml-1.5 text-[10px]">
                  ({activePoint.date})
                </span>
              </span>
            )}
          </div>

          {chartGeom ? (
            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                className="w-full h-auto min-w-[440px] select-none"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {chartGeom.yTicks.map((t, i) => (
                  <g key={i}>
                    <line
                      x1={PAD_L}
                      y1={t.y}
                      x2={CHART_W - PAD_R}
                      y2={t.y}
                      stroke="#E2E8F0"
                      strokeDasharray="4,4"
                      strokeWidth="1"
                    />
                    <text
                      x={PAD_L - 8}
                      y={t.y + 4}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {formatCompactAxis(t.val)}
                    </text>
                  </g>
                ))}

                {chartGeom.mapped.length > 1 && (
                  <>
                    <path d={chartGeom.areaD} fill={`url(#${gradientId})`} />
                    <path
                      d={chartGeom.lineD}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {hoveredIdx !== null && chartGeom.mapped[hoveredIdx] && (
                  <line
                    x1={chartGeom.mapped[hoveredIdx].x}
                    y1={PAD_T}
                    x2={chartGeom.mapped[hoveredIdx].x}
                    y2={PAD_T + PLOT_H}
                    stroke="#0F766E"
                    strokeDasharray="3,3"
                    strokeWidth="1"
                  />
                )}

                {chartGeom.markerIndices.map((idx) => {
                  const pt = chartGeom.mapped[idx];
                  const isLast = idx === chartGeom.mapped.length - 1;
                  const isHover = idx === hoveredIdx;
                  return (
                    <g
                      key={idx}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                    >
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isHover ? 6 : isLast ? 5 : 3}
                        fill="#10B981"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      />
                      <circle cx={pt.x} cy={pt.y} r="12" fill="transparent" />
                    </g>
                  );
                })}

                {chartGeom.xTicks.map((t, i) => (
                  <text
                    key={i}
                    x={t.x}
                    y={CHART_H - 8}
                    textAnchor={i === 0 ? 'start' : i === chartGeom.xTicks.length - 1 ? 'end' : 'middle'}
                    fill="#64748B"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {t.label}
                  </text>
                ))}
              </svg>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400">
              Waiting for live strategy data...
            </div>
          )}
        </div>

        <div className="lg:col-span-5 p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900">Recent Transactions</h2>
            <button
              type="button"
              onClick={() => setShowAllModal(true)}
              className="text-xs font-bold text-[#0284C7] hover:underline"
            >
              View All →
            </button>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {recentFeed.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">No transactions yet.</p>
            ) : (
              recentFeed.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {renderTxBadge(item.category)}
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{item.label}</p>
                      <p className="text-[11px] font-mono text-slate-400">
                        {formatDisplayDate(item.date)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-extrabold font-mono shrink-0 ${
                      item.isPositive ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {item.isPositive ? '+' : '-'}
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* View All Transactions Modal */}
      {showAllModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">All Capital &amp; Profit Transactions</h3>
                <p className="text-xs text-slate-500">{filteredModalFeed.length} entries shown</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllModal(false)}
                className="w-8 h-8 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="px-6 py-3 border-b border-slate-100 bg-slate-50 flex items-center gap-2">
              {(['all', 'capital', 'trades'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFeedFilter(tab)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold border transition ${
                    feedFilter === tab
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {tab === 'all' ? 'All Entries' : tab === 'capital' ? 'Approved Deposits & Withdrawals' : 'Trade Profits / Losses'}
                </button>
              ))}
            </div>

            <div className="px-6 divide-y divide-slate-100 overflow-y-auto flex-1">
              {filteredModalFeed.slice(0, 150).map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {renderTxBadge(item.category)}
                    <div>
                      <p className="text-xs font-bold text-slate-900">{item.label}</p>
                      <p className="text-[11px] font-mono text-slate-400">
                        {formatDisplayDate(item.date)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-extrabold font-mono ${
                      item.isPositive ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {item.isPositive ? '+' : '-'}
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              ))}
              {filteredModalFeed.length > 150 && (
                <p className="py-3 text-center text-[11px] text-slate-400">
                  Showing latest 150 of {filteredModalFeed.length} entries.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}