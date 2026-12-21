'use client';

import { useState, useEffect, useMemo, useId } from 'react';

export interface CapitalEquityPoint {
  trade_num: number;
  label?: string;
  date?: string;
  balance: number;
  pnl: number;
  roi_pct?: number;
}

type TxType = 'initial' | 'deposit' | 'withdraw_20' | 'withdraw_all';

interface CapitalTransaction {
  id: string;
  seq: number;
  type: TxType;
  label: string;
  date: string;
  amount: number;
  unitsDelta: number;
  unitPrice: number;
  afterTradeNum: number;
}

interface CapitalLedgerState {
  version: 1;
  initialDeposit: number;
  totalDeposited: number;
  totalWithdrawn: number;
  units: number;
  positionStartDate: string;
  cycleAnchorDate: string; // Starts at positionStartDate; resets on each 20% withdrawal
  nextSeq: number;
  transactions: CapitalTransaction[];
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
  userEmail: string;
  replayDate: string | null;
  replayDisplayDate: string | null;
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
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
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

function buildDefaultState(startIso: string, initialCapital: number): CapitalLedgerState {
  const safeCap = initialCapital > 0 ? initialCapital : 100000;
  return {
    version: 1,
    initialDeposit: safeCap,
    totalDeposited: safeCap,
    totalWithdrawn: 0,
    units: safeCap,
    positionStartDate: startIso,
    cycleAnchorDate: startIso,
    nextSeq: 1,
    transactions: [
      {
        id: 'init-0',
        seq: 0,
        type: 'initial',
        label: 'Initial Investment',
        date: startIso,
        amount: safeCap,
        unitsDelta: safeCap,
        unitPrice: 1,
        afterTradeNum: 0,
      },
    ],
  };
}

export default function WithdrawInvestTab({
  userEmail,
  replayDate,
  replayDisplayDate,
  strategyStartDate,
  basePrincipal,
  strategyBalance,
  equityCurve,
  isSynced,
}: WithdrawInvestTabProps) {
  const gradientId = useId();
  const storageKey = `ql_capital_ledger_v1_${(userEmail || 'demo').trim().toLowerCase()}`;

  const safeBase = basePrincipal > 0 ? basePrincipal : 100000;
  const unitPrice = strategyBalance > 0 ? strategyBalance / safeBase : 1;
  const latestTradeNum =
    equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].trade_num : 0;
  const effectiveStart =
    strategyStartDate || equityCurve[0]?.date || replayDate || '2018-01-03';
  const activeDate = replayDate || effectiveStart;

  const [ledger, setLedger] = useState<CapitalLedgerState | null>(null);
  const [depositInput, setDepositInput] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<'withdraw_20' | 'withdraw_all' | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showAllModal, setShowAllModal] = useState(false);
  const [feedFilter, setFeedFilter] = useState<'all' | 'capital' | 'trades'>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // Load saved demo ledger from localStorage (or seed cleanly on first visit)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as CapitalLedgerState;
        if (parsed && parsed.version === 1 && Array.isArray(parsed.transactions)) {
          setLedger(parsed);
          return;
        }
      }
    } catch {
      // Ignore corrupt storage and initialize cleanly
    }
    setLedger(buildDefaultState(effectiveStart, safeBase));
  }, [storageKey, effectiveStart, safeBase]);

  // Persist updates to localStorage
  useEffect(() => {
    if (!ledger) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(ledger));
    } catch {
      // Non-fatal if storage quota is restricted
    }
  }, [ledger, storageKey]);

  const activeLedger = ledger ?? buildDefaultState(effectiveStart, safeBase);

  const hasActivePosition = activeLedger.units > 1e-6;
  const currentValue = hasActivePosition ? Math.max(0, activeLedger.units * unitPrice) : 0;
  const totalProfit = currentValue + activeLedger.totalWithdrawn - activeLedger.totalDeposited;
  const profitPct =
    activeLedger.totalDeposited > 0 ? (totalProfit / activeLedger.totalDeposited) * 100 : 0;
  const addedCapital = Math.max(0, activeLedger.totalDeposited - activeLedger.initialDeposit);

  // 12-Month Holding Policy Calculation (synced to live replay clock)
  const unlockDate = addMonthsUTC(activeLedger.cycleAnchorDate, 12);
  const totalCycleDays = Math.max(1, daysBetweenUTC(activeLedger.cycleAnchorDate, unlockDate));
  const elapsedDays = Math.max(0, daysBetweenUTC(activeLedger.cycleAnchorDate, activeDate));
  const totalPositionDays = Math.max(0, daysBetweenUTC(activeLedger.positionStartDate, activeDate));
  const elapsedMonths = Math.floor(totalPositionDays / 30.4375);
  const cycleMonthsElapsed = Math.min(12, Math.floor(elapsedDays / 30.4375));
  const daysRemaining = Math.max(0, daysBetweenUTC(activeDate, unlockDate));
  const lockProgressPct = Math.min(100, Math.max(0, (elapsedDays / totalCycleDays) * 100));
  const isWithdrawalEligible = hasActivePosition && activeDate >= unlockDate;
  const partialWithdrawAmount = Math.round(currentValue * 0.2 * 100) / 100;

  // Detect if Admin Engine was rewound earlier than the latest user transaction
  const latestTxDate = useMemo(() => {
    let maxD = '';
    for (const tx of activeLedger.transactions) {
      if (tx.date > maxD) maxD = tx.date;
    }
    return maxD;
  }, [activeLedger.transactions]);
  const isClockRewound = Boolean(replayDate && latestTxDate && replayDate < latestTxDate);

  // Chronological merge of live equityCurve + user capital transactions for exact chart & trade feed
  const { chartPoints, tradeEvents } = useMemo(() => {
    const sortedTxs = [...activeLedger.transactions].sort(
      (a, b) => a.afterTradeNum - b.afterTradeNum || a.seq - b.seq
    );
    const points: { date: string; value: number; tradeNum: number }[] = [];
    const trades: DisplayFeedItem[] = [];

    if (equityCurve.length === 0) {
      points.push({ date: activeDate, value: currentValue, tradeNum: 0 });
      return { chartPoints: points, tradeEvents: trades };
    }

    let runningUnits = 0;
    let txIdx = 0;

    for (const pt of equityCurve) {
      const up = pt.balance > 0 ? pt.balance / safeBase : 1;

      while (txIdx < sortedTxs.length && sortedTxs[txIdx].afterTradeNum < pt.trade_num) {
        runningUnits = Math.max(0, runningUnits + sortedTxs[txIdx].unitsDelta);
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

      while (txIdx < sortedTxs.length && sortedTxs[txIdx].afterTradeNum === pt.trade_num) {
        runningUnits = Math.max(0, runningUnits + sortedTxs[txIdx].unitsDelta);
        txIdx++;
      }

      points.push({
        date: pt.date || activeDate,
        value: Math.max(0, runningUnits * up),
        tradeNum: pt.trade_num,
      });
    }

    // Apply any transactions recorded beyond the latest curve point
    if (txIdx < sortedTxs.length) {
      while (txIdx < sortedTxs.length) {
        runningUnits = Math.max(0, runningUnits + sortedTxs[txIdx].unitsDelta);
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
  }, [activeLedger.transactions, equityCurve, safeBase, activeDate, currentValue, unitPrice]);

  // Combined recent transactions feed (sorted newest first)
  const combinedFeed = useMemo<DisplayFeedItem[]>(() => {
    const capitalItems: DisplayFeedItem[] = activeLedger.transactions.map((tx) => {
      const isPos = tx.type === 'initial' || tx.type === 'deposit';
      return {
        id: tx.id,
        category: tx.type === 'initial' ? 'deposit' : tx.type,
        label: tx.label,
        date: tx.date,
        amount: tx.amount,
        isPositive: isPos,
        sortKey: tx.afterTradeNum * 1000 + 100 + tx.seq,
      };
    });

    return [...capitalItems, ...tradeEvents].sort((a, b) => b.sortKey - a.sortKey);
  }, [activeLedger.transactions, tradeEvents]);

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

  // Actions
  const handleAddInvestment = () => {
    if (!isSynced) return;
    const cleaned = Number(depositInput.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(cleaned) || cleaned <= 0) {
      setNotice({ kind: 'error', text: 'Please enter a valid deposit amount greater than $0.' });
      return;
    }

    const amount = Math.round(cleaned * 100) / 100;
    const unitsAdded = amount / unitPrice;
    const wasEmpty = activeLedger.units <= 1e-6;
    const tx: CapitalTransaction = {
      id: `dep-${Date.now()}`,
      seq: activeLedger.nextSeq,
      type: 'deposit',
      label: wasEmpty ? 'New Investment Cycle' : 'Investment Added',
      date: activeDate,
      amount,
      unitsDelta: unitsAdded,
      unitPrice,
      afterTradeNum: latestTradeNum,
    };

    setLedger({
      ...activeLedger,
      totalDeposited: Math.round((activeLedger.totalDeposited + amount) * 100) / 100,
      units: activeLedger.units + unitsAdded,
      positionStartDate: wasEmpty ? activeDate : activeLedger.positionStartDate,
      cycleAnchorDate: wasEmpty ? activeDate : activeLedger.cycleAnchorDate,
      nextSeq: activeLedger.nextSeq + 1,
      transactions: [...activeLedger.transactions, tx],
    });
    setDepositInput('');
    setPendingAction(null);
    setNotice({
      kind: 'success',
      text: `${formatCurrency(amount)} added on ${formatDisplayDate(activeDate)}. Your new capital starts compounding immediately.`,
    });
  };

  const confirmWithdraw20 = () => {
    if (!isSynced || !isWithdrawalEligible || partialWithdrawAmount <= 0) return;
    const unitsSold = Math.min(activeLedger.units, partialWithdrawAmount / unitPrice);
    const tx: CapitalTransaction = {
      id: `w20-${Date.now()}`,
      seq: activeLedger.nextSeq,
      type: 'withdraw_20',
      label: '20% Withdrawal',
      date: activeDate,
      amount: partialWithdrawAmount,
      unitsDelta: -unitsSold,
      unitPrice,
      afterTradeNum: latestTradeNum,
    };

    setLedger({
      ...activeLedger,
      totalWithdrawn: Math.round((activeLedger.totalWithdrawn + partialWithdrawAmount) * 100) / 100,
      units: Math.max(0, activeLedger.units - unitsSold),
      cycleAnchorDate: activeDate, // New 12-month cycle for next partial 20% withdrawal
      nextSeq: activeLedger.nextSeq + 1,
      transactions: [...activeLedger.transactions, tx],
    });
    setPendingAction(null);
    setNotice({
      kind: 'success',
      text: `20% withdrawal of ${formatCurrency(partialWithdrawAmount)} processed. Your remaining 80% continues compounding; next withdrawal unlocks on ${formatDisplayDate(addMonthsUTC(activeDate, 12))}.`,
    });
  };

  const confirmWithdrawAll = () => {
    if (!isSynced || !isWithdrawalEligible || currentValue <= 0) return;
    const payout = Math.round(currentValue * 100) / 100;
    const tx: CapitalTransaction = {
      id: `wall-${Date.now()}`,
      seq: activeLedger.nextSeq,
      type: 'withdraw_all',
      label: 'Full Withdrawal',
      date: activeDate,
      amount: payout,
      unitsDelta: -activeLedger.units,
      unitPrice,
      afterTradeNum: latestTradeNum,
    };

    setLedger({
      ...activeLedger,
      totalWithdrawn: Math.round((activeLedger.totalWithdrawn + payout) * 100) / 100,
      units: 0,
      nextSeq: activeLedger.nextSeq + 1,
      transactions: [...activeLedger.transactions, tx],
    });
    setPendingAction(null);
    setNotice({
      kind: 'success',
      text: `Full withdrawal of ${formatCurrency(payout)} completed on ${formatDisplayDate(activeDate)}. You can re-invest anytime using Increase Your Investment.`,
    });
  };

  const handleResetDemo = () => {
    const fresh = buildDefaultState(effectiveStart, safeBase);
    setLedger(fresh);
    setPendingAction(null);
    setShowResetConfirm(false);
    setDepositInput('');
    setNotice({
      kind: 'success',
      text: `Demo capital ledger reset to ${formatCurrency(safeBase)} starting ${formatDisplayDate(effectiveStart)}.`,
    });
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

  return (
    <div className="space-y-6">
      {/* Intro Subtitle & Reset Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              Manage your investment, increase your capital, or withdraw funds according to policy.
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Synced to live replay date{' '}
              <span className="font-mono font-semibold text-slate-700">
                {replayDisplayDate || formatDisplayDate(activeDate)}
              </span>{' '}
              · Simulated demo ledger (saved locally in this browser)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {showResetConfirm ? (
            <>
              <button
                type="button"
                onClick={handleResetDemo}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 transition"
            >
              Reset Demo Capital
            </button>
          )}
        </div>
      </div>

      {/* Warning if replay engine was rewound past latest transaction */}
      {isClockRewound && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-4 py-3 text-xs">
          <span>
            The replay clock (<strong className="font-mono">{replayDate}</strong>) is earlier than your latest capital action (<strong className="font-mono">{latestTxDate}</strong>). Reset the demo capital ledger to realign dates.
          </span>
          <button
            type="button"
            onClick={handleResetDemo}
            className="px-3 py-1 rounded-md font-bold bg-amber-600 text-white hover:bg-amber-700 transition shrink-0"
          >
            Realign Now
          </button>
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
        {/* Initial / Contributed Capital */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-sky-50 border border-sky-100 text-sky-600 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Your Initial Investment</p>
            <p className="text-xl font-extrabold font-mono text-slate-900 mt-1 truncate">
              {formatCurrency(activeLedger.initialDeposit)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 font-mono">
              {addedCapital > 0
                ? `+ ${formatCurrency(addedCapital, 0)} added (${formatCurrency(activeLedger.totalDeposited, 0)} total)`
                : 'No top-ups added yet'}
            </p>
          </div>
        </div>

        {/* Total Profit Earned */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm flex items-start gap-4">
          <div
            className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 ${
              totalProfit >= 0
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
                totalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {totalProfit >= 0 ? '+' : '-'}
              {formatCurrency(totalProfit)}
            </p>
            <p
              className={`text-[11px] font-bold font-mono mt-1 ${
                profitPct >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {profitPct >= 0 ? '+' : ''}
              {profitPct.toFixed(2)}% lifetime ROI
            </p>
          </div>
        </div>

        {/* Current Investment Value (After Profit) */}
        <div className="bg-sky-50/70 rounded-xl border border-sky-200 p-5 shadow-sm flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-violet-100 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-600">Current Investment Value</p>
            <p className="text-xl font-extrabold font-mono text-slate-900 mt-1 truncate">
              {formatCurrency(currentValue)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 font-mono">
              {activeLedger.totalWithdrawn > 0
                ? `Withdrawn: ${formatCurrency(activeLedger.totalWithdrawn, 0)}`
                : hasActivePosition
                  ? 'Active & compounding live'
                  : 'Position closed (0% invested)'}
            </p>
          </div>
        </div>

        {/* Investment Period & 12-Month Lock Timer */}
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
              Started: {formatDisplayDate(activeLedger.positionStartDate)}
            </p>
          </div>
        </div>
      </div>

      {/* 2. MIDDLE ACTION CARDS: INCREASE INVESTMENT & WITHDRAW FUNDS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Increase Your Investment */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Increase Your Investment</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Add more capital to grow your proportional share of strategy profits.
                </p>
              </div>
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
                    onKeyDown={(e) => e.key === 'Enter' && handleAddInvestment()}
                    className="w-full pl-8 pr-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!isSynced}
                  onClick={handleAddInvestment}
                  className="px-5 py-2.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs font-bold transition shadow-sm shrink-0"
                >
                  + Add Investment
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
              {hasActivePosition
                ? 'Your new capital starts earning proportional profit immediately on the next closed trade.'
                : 'Adding capital starts a fresh investment cycle and begins compounding immediately.'}
            </span>
          </div>
        </div>

        {/* Right: Withdraw Your Funds (12-Month 20% Policy + Full Withdrawal) */}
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
                !hasActivePosition
                  ? 'bg-slate-100 text-slate-500 border-slate-200'
                  : isWithdrawalEligible
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-violet-50 text-violet-700 border-violet-200'
              }`}
            >
              {!hasActivePosition
                ? 'No Active Balance'
                : isWithdrawalEligible
                  ? 'Withdrawals Unlocked'
                  : `${daysRemaining}d to Unlock`}
            </span>
          </div>

          {/* 12-Month Eligibility Progress Bar */}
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
            {/* Option A: Withdraw 20% After 12 Months */}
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
                disabled={!isSynced || !isWithdrawalEligible || partialWithdrawAmount <= 0}
                onClick={() => setPendingAction('withdraw_20')}
                className="w-full py-2.5 px-3 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white disabled:bg-violet-200 disabled:text-violet-500 disabled:cursor-not-allowed transition"
              >
                {isWithdrawalEligible ? 'Request 20% Withdrawal' : 'Locked (12-Month Hold)'}
              </button>
            </div>

            {/* Option B: Withdraw All (After 12 Months) */}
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
                  Full Payout: {formatCurrency(currentValue)}
                </p>
              </div>
              <button
                type="button"
                disabled={!isSynced || !isWithdrawalEligible || currentValue <= 0}
                onClick={() => setPendingAction('withdraw_all')}
                className="w-full py-2.5 px-3 rounded-lg text-xs font-bold bg-[#080E1A] hover:bg-slate-800 text-white disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition"
              >
                {isWithdrawalEligible ? 'Request Full Withdrawal' : 'Locked (12-Month Hold)'}
              </button>
            </div>
          </div>

          {/* Inline Withdrawal Confirmation Drawer */}
          {pendingAction && (
            <div className="rounded-xl border border-slate-300 bg-slate-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-700">
                {pendingAction === 'withdraw_20' ? (
                  <>
                    Confirm withdrawing <strong className="font-mono text-violet-700">{formatCurrency(partialWithdrawAmount)}</strong> (20%)?{' '}
                    Remaining <strong className="font-mono">{formatCurrency(Math.max(0, currentValue - partialWithdrawAmount))}</strong> stays invested and starts a new 12-month partial withdrawal cycle.
                  </>
                ) : (
                  <>
                    Confirm withdrawing <strong className="font-mono text-slate-900">{formatCurrency(currentValue)}</strong> (100%) to exit your position?{' '}
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={pendingAction === 'withdraw_20' ? confirmWithdraw20 : confirmWithdrawAll}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-[#0F766E] hover:bg-[#0D655E] text-white transition"
                >
                  Confirm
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

      {/* 3. BOTTOM PANEL: INVESTMENT OVERVIEW CHART + RECENT TRANSACTIONS */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        {/* Left: Investment Overview Chart */}
        <div className="lg:col-span-7 p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Investment Overview</h2>
              <p className="text-[11px] text-slate-500">
                Your actual compounded account value after deposits, profits &amp; withdrawals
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

                {/* Y-axis gridlines */}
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

                {/* Area + Line */}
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

                {/* Hover vertical line */}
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

                {/* Markers */}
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

                {/* X-axis labels */}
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
              Waiting for live replay data...
            </div>
          )}
        </div>

        {/* Right: Recent Transactions */}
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
                  {tab === 'all' ? 'All Entries' : tab === 'capital' ? 'Deposits & Withdrawals' : 'Trade Profits / Losses'}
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