'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

export interface LedgerTrade {
  trade_num: number;
  symbol: string;
  timestamp: string;
  date?: string;
  realized_pnl: number;
  pnl_display: string;
  is_positive: boolean;
  balance?: number;
  roi_pct?: number;
}

interface TradesSummary {
  trade_count: number;
  net_pnl: number;
  net_pnl_display: string;
  wins: number;
  losses: number;
  win_rate_pct: number;
  best_trade: number;
  best_trade_display: string;
  worst_trade: number;
  worst_trade_display: string;
  roi_pct_on_principal: number;
}

interface TradeHistoryFilterProps {
  replayDate: string | null;
  totalReplayTrades: number;
  rollingTrades: LedgerTrade[];
}

const MAX_TABLE_ROWS = 10;

function getBackendUrl(): string {
  if (
    typeof window !== 'undefined' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    return 'https://api.quantlensai.com';
  }
  return process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000';
}

function shiftDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function extractDatePart(ts: string): string {
  if (!ts) return '';
  return ts.includes(' ') ? ts.split(' ')[0] : ts.slice(0, 10);
}

function extractTimeHHMM(ts: string): string {
  if (!ts) return '';
  const timePart = ts.includes(' ') ? ts.split(' ')[1] : ts.includes('T') ? ts.split('T')[1] : '';
  return timePart ? timePart.slice(0, 5) : '';
}

function formatInstrumentLabel(symbol: string): string {
  if (symbol === 'US100') return 'US100 (Nasdaq)';
  return symbol;
}

export default function TradeHistoryFilter({
  replayDate,
  totalReplayTrades,
  rollingTrades,
}: TradeHistoryFilterProps) {
  const [archiveStartDate, setArchiveStartDate] = useState<string>('');
  const [availableYears, setAvailableYears] = useState<string[]>([]);

  const [activePreset, setActivePreset] = useState<string>('LIVE');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [appliedStart, setAppliedStart] = useState<string>('');
  const [appliedEnd, setAppliedEnd] = useState<string>('');

  const [filteredTrades, setFilteredTrades] = useState<LedgerTrade[]>([]);
  const [summary, setSummary] = useState<TradesSummary | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const lastReplayCountRef = useRef<number>(totalReplayTrades);

  // Fetch dataset start_date and available years once on mount (metadata only, no trades)
  useEffect(() => {
    let active = true;
    const loadMeta = async () => {
      try {
        const res = await fetch(`${getBackendUrl()}/api/admin/state`);
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        if (data.start_date) setArchiveStartDate(data.start_date);
        if (Array.isArray(data.years)) setAvailableYears(data.years);
      } catch {
        // Ignore transient offline error; live polling shows replay state once reachable
      }
    };
    loadMeta();
    return () => {
      active = false;
    };
  }, []);

  // Keep date inputs defaulted to the current replay window on first load
  useEffect(() => {
    if (activePreset === 'LIVE' && replayDate) {
      setStartDate(archiveStartDate || replayDate);
      setEndDate(replayDate);
    }
  }, [activePreset, replayDate, archiveStartDate]);

  const fetchPeriodTrades = useCallback(
    async (reqStart: string, reqEnd: string) => {
      if (!replayDate) return;

      const minBound = archiveStartDate || '';
      const effectiveStart = minBound && reqStart && reqStart < minBound ? minBound : reqStart;
      const effectiveEnd = !reqEnd || reqEnd > replayDate ? replayDate : reqEnd;

      // No trades can exist after the active replay clock
      if (effectiveStart && effectiveStart > replayDate) {
        setError(null);
        setFilteredTrades([]);
        setSummary({
          trade_count: 0,
          net_pnl: 0,
          net_pnl_display: '$0.00',
          wins: 0,
          losses: 0,
          win_rate_pct: 0,
          best_trade: 0,
          best_trade_display: '$0.00',
          worst_trade: 0,
          worst_trade_display: '$0.00',
          roi_pct_on_principal: 0,
        });
        setAppliedStart(effectiveStart);
        setAppliedEnd(replayDate);
        return;
      }

      if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
        setError('From date must be on or before To date.');
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ order: 'desc' });
        if (effectiveStart) params.set('start_date', effectiveStart);
        if (effectiveEnd) params.set('end_date', effectiveEnd);

        const res = await fetch(`${getBackendUrl()}/api/portfolio/trades?${params.toString()}`);
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(errBody?.detail || `Failed to load period trades (${res.status})`);
        }
        const json = await res.json();
        setFilteredTrades(json.trades || []);
        setSummary(json.summary || null);
        setAppliedStart(effectiveStart);
        setAppliedEnd(effectiveEnd);
        if (effectiveEnd !== reqEnd && reqEnd > replayDate) {
          setEndDate(effectiveEnd);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reach trading backend.');
      } finally {
        setLoading(false);
      }
    },
    [replayDate, archiveStartDate]
  );

  // If the user is in Filtered mode and replay advances/rewinds inside or before the window, refresh cleanly
  useEffect(() => {
    const countChanged = totalReplayTrades !== lastReplayCountRef.current;
    lastReplayCountRef.current = totalReplayTrades;

    if (activePreset === 'LIVE' || !replayDate) return;

    const rewoundPastEnd = Boolean(appliedEnd && replayDate < appliedEnd);
    const windowIncludesLiveEdge = Boolean(!appliedEnd || appliedEnd >= replayDate);
    if (rewoundPastEnd || (countChanged && windowIncludesLiveEdge)) {
      const targetEnd =
        activePreset === 'LAST_30'
          ? replayDate
          : endDate && endDate <= replayDate
            ? endDate
            : replayDate;
      const targetStart =
        activePreset === 'LAST_30'
          ? (() => {
              const shifted = shiftDays(replayDate, -30);
              return archiveStartDate && shifted < archiveStartDate ? archiveStartDate : shifted;
            })()
          : startDate;
      if (activePreset === 'LAST_30') {
        setStartDate(targetStart);
        setEndDate(targetEnd);
      }
      fetchPeriodTrades(targetStart, targetEnd);
    }
  }, [
    replayDate,
    totalReplayTrades,
    activePreset,
    appliedEnd,
    startDate,
    endDate,
    archiveStartDate,
    fetchPeriodTrades,
  ]);

  const handleReturnToLive = () => {
    setActivePreset('LIVE');
    setError(null);
    setFilteredTrades([]);
    setSummary(null);
    setAppliedStart('');
    setAppliedEnd('');
    if (replayDate) {
      setStartDate(archiveStartDate || replayDate);
      setEndDate(replayDate);
    }
  };

  const applyPreset = (preset: string) => {
    if (!replayDate) return;
    if (preset === 'LIVE') {
      handleReturnToLive();
      return;
    }

    let s = archiveStartDate || replayDate;
    let e = replayDate;

    if (preset === 'LAST_30') {
      const shifted = shiftDays(replayDate, -30);
      s = archiveStartDate && shifted < archiveStartDate ? archiveStartDate : shifted;
      e = replayDate;
    } else if (/^\d{4}$/.test(preset)) {
      const yStart = `${preset}-01-01`;
      const yEnd = `${preset}-12-31`;
      s = archiveStartDate && yStart < archiveStartDate ? archiveStartDate : yStart;
      e = yEnd > replayDate ? replayDate : yEnd;
    }

    setActivePreset(preset);
    setStartDate(s);
    setEndDate(e);
    fetchPeriodTrades(s, e);
  };

  const handleApplyCustom = () => {
    if (!replayDate) return;
    setActivePreset('CUSTOM');
    fetchPeriodTrades(startDate, endDate || replayDate);
  };

  const handleDownloadCsv = async () => {
    if (!replayDate) return;
    const isLive = activePreset === 'LIVE';
    const exportCount = isLive ? totalReplayTrades : summary?.trade_count ?? 0;
    if (exportCount === 0) return;

    const minBound = archiveStartDate || '';
    const reqStart = isLive ? minBound : appliedStart || startDate;
    const reqEndRaw = isLive ? replayDate : appliedEnd || endDate || replayDate;
    const reqEnd = reqEndRaw > replayDate ? replayDate : reqEndRaw;

    if (reqStart && reqEnd && reqStart > reqEnd) {
      setError('From date must be on or before To date.');
      return;
    }

    setDownloading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (reqStart) params.set('start_date', reqStart);
      if (reqEnd) params.set('end_date', reqEnd);

      const res = await fetch(`${getBackendUrl()}/api/portfolio/trades/export?${params.toString()}`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] || `quantlensai_trades_${reqStart || 'start'}_to_${reqEnd}.csv`;

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setDownloading(false);
    }
  };

  // Only show year chips up through the active replay year (no future years leaked)
  const replayYear = replayDate ? replayDate.slice(0, 4) : '';
  const visibleYears = replayYear
    ? availableYears.filter((yr) => yr <= replayYear)
    : [];

  const isLiveMode = activePreset === 'LIVE';
  const displayedRows = isLiveMode
    ? rollingTrades.slice(0, MAX_TABLE_ROWS)
    : filteredTrades.slice(0, MAX_TABLE_ROWS);
  const totalMatchingCount = isLiveMode ? totalReplayTrades : summary?.trade_count ?? 0;

  return (
    <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
      {/* Header + CSV Export Button */}
      <div className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between border-b border-slate-200 gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
            Closed Trades Execution Ledger
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {!replayDate
              ? 'Waiting for live replay clock...'
              : isLiveMode
                ? `Live replay synced through ${replayDate} · Showing latest ${displayedRows.length} of ${totalReplayTrades} executed ${totalReplayTrades === 1 ? 'trade' : 'trades'}`
                : `Period ${appliedStart || startDate} to ${appliedEnd || endDate} · Showing latest ${displayedRows.length} of ${totalMatchingCount} ${totalMatchingCount === 1 ? 'trade' : 'trades'}`}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={downloading || loading || !replayDate || totalMatchingCount === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
          title="Exports every trade in the selected period as a client-safe CSV"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"
            />
          </svg>
          {downloading
            ? 'Preparing CSV...'
            : totalMatchingCount > 0
              ? `Download CSV (All ${totalMatchingCount})`
              : 'Download CSV'}
        </button>
      </div>

      {/* Period Filter Controls (Bounded strictly to replayDate) */}
      <div className="px-6 py-3.5 bg-slate-50/70 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset('LIVE')}
            className={`px-3 py-1 rounded-md text-xs font-semibold border transition ${
              isLiveMode
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
          >
            All (Live)
          </button>
          <button
            type="button"
            disabled={!replayDate}
            onClick={() => applyPreset('LAST_30')}
            className={`px-3 py-1 rounded-md text-xs font-semibold border transition disabled:opacity-50 ${
              activePreset === 'LAST_30'
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
          >
            Last 30 Days
          </button>
          {visibleYears.map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => applyPreset(yr)}
              className={`px-3 py-1 rounded-md text-xs font-semibold font-mono border transition ${
                activePreset === yr
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
              }`}
            >
              {yr}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              min={archiveStartDate || undefined}
              max={replayDate || undefined}
              disabled={!replayDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E] disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              To Date
            </label>
            <input
              type="date"
              value={endDate}
              min={archiveStartDate || undefined}
              max={replayDate || undefined}
              disabled={!replayDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E] disabled:opacity-50"
            />
          </div>

          <button
            type="button"
            disabled={loading || !replayDate}
            onClick={handleApplyCustom}
            className="px-3.5 py-1.5 rounded-md text-xs font-bold bg-[#0284C7] hover:bg-[#0369A1] text-white transition disabled:opacity-50"
          >
            {loading ? 'Filtering...' : 'Apply Filter'}
          </button>

          {!isLiveMode && (
            <button
              type="button"
              onClick={handleReturnToLive}
              className="px-3 py-1.5 rounded-md text-xs font-semibold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 transition"
            >
              Reset to Live
            </button>
          )}
        </div>

        {error && (
          <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
            {error}
          </p>
        )}
      </div>

      {/* Period Summary Strip (Shown when filtering a specific period) */}
      {!isLiveMode && summary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-white">
          <div className="px-4 py-2.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Trades in Period</div>
            <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
              {summary.trade_count}
              {summary.trade_count > MAX_TABLE_ROWS && (
                <span className="text-[10px] font-normal text-slate-400 ml-1">
                  (top {MAX_TABLE_ROWS} shown)
                </span>
              )}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Period Net PnL</div>
            <div
              className={`text-sm font-extrabold font-mono mt-0.5 ${
                summary.net_pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {summary.net_pnl_display}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Win Rate</div>
            <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
              {summary.win_rate_pct.toFixed(1)}%
              <span className="text-[10px] font-normal text-slate-400 ml-1">
                ({summary.wins}W / {summary.losses}L)
              </span>
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Best Trade</div>
            <div className="text-sm font-extrabold font-mono text-emerald-600 mt-0.5">
              {summary.best_trade_display}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Worst Trade</div>
            <div className="text-sm font-extrabold font-mono text-rose-600 mt-0.5">
              {summary.worst_trade_display}
            </div>
          </div>
        </div>
      )}

      {/* Unified Trade Table (Strictly Latest 10 Trades) */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              <th className="py-3 px-6">Instrument / Symbol</th>
              <th className="py-3 px-6 text-center">Date (UTC)</th>
              <th className="py-3 px-6 text-center">Time (UTC)</th>
              <th className="py-3 px-6 text-right">Realized PnL</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
            {loading ? (
              <tr>
                <td colSpan={4} className="py-10 px-6 text-center text-slate-400">
                  Loading period trades...
                </td>
              </tr>
            ) : displayedRows.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-10 px-6 text-center text-slate-500">
                  {isLiveMode
                    ? 'No closed trades recorded yet.'
                    : `No closed trades found in this date range through ${replayDate}.`}
                </td>
              </tr>
            ) : (
              displayedRows.map((t, idx) => {
                const dateStr = extractDatePart(t.timestamp) || t.date || t.timestamp;
                const timeStr = extractTimeHHMM(t.timestamp);
                return (
                  <tr
                    key={`${t.trade_num}-${idx}`}
                    className="hover:bg-slate-50/60 transition-colors"
                  >
                    <td className="py-3 px-6">
                      <span className="font-bold text-slate-900 font-mono tracking-tight">
                        {formatInstrumentLabel(t.symbol)}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-center text-slate-600 font-mono text-xs">
                      {dateStr}
                    </td>
                    <td className="py-3 px-6 text-center text-slate-500 font-mono text-xs">
                      {timeStr || t.timestamp}
                    </td>
                    <td
                      className={`py-3 px-6 text-right font-extrabold font-mono text-[13px] ${
                        t.is_positive ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {t.pnl_display}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer Note */}
      <div className="px-6 py-2.5 bg-slate-50/50 border-t border-slate-200 text-[11px] text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <span>
          Table displays the latest {MAX_TABLE_ROWS} closed trades for the active view (FIFO reverse chronological).
        </span>
        <span>
          CSV export downloads all {totalMatchingCount} matching trades (client-safe fields only).
        </span>
      </div>
    </div>
  );
}