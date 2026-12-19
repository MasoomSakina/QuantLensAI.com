'use client';

import { useState, useEffect, useCallback } from 'react';

interface TradeRecord {
  trade_num: number;
  symbol: string;
  timestamp: string;
  date: string;
  realized_pnl: number;
  pnl_display: string;
  is_positive: boolean;
  balance: number;
  roi_pct: number;
}

interface TradesMeta {
  available_start_date: string | null;
  available_end_date: string | null;
  total_available_trades: number;
  years: string[];
  symbols: string[];
  applied_start_date: string | null;
  applied_end_date: string | null;
  applied_symbol: string;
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

const PAGE_SIZE = 20;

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

export default function TradeHistoryFilter() {
  const [meta, setMeta] = useState<TradesMeta | null>(null);
  const [summary, setSummary] = useState<TradesSummary | null>(null);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [symbol, setSymbol] = useState('ALL');
  const [activePreset, setActivePreset] = useState('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchTrades = useCallback(async (sDate: string, eDate: string, sym: string) => {
    if (sDate && eDate && sDate > eDate) {
      setError('Start date must be on or before end date.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ order: 'desc' });
      if (sDate) params.set('start_date', sDate);
      if (eDate) params.set('end_date', eDate);
      if (sym && sym !== 'ALL') params.set('symbol', sym);

      const res = await fetch(`${getBackendUrl()}/api/portfolio/trades?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(errBody?.detail || `Failed to load trade history (${res.status})`);
      }
      const json = await res.json();
      setMeta(json.meta);
      setSummary(json.summary);
      setTrades(json.trades || []);
      setPage(1);

      if (!sDate && json.meta?.available_start_date) setStartDate(json.meta.available_start_date);
      if (!eDate && json.meta?.available_end_date) setEndDate(json.meta.available_end_date);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach trading backend.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTrades('', '', 'ALL');
  }, [fetchTrades]);

  const applyPreset = (preset: string) => {
    if (!meta?.available_start_date || !meta?.available_end_date) return;
    let s = meta.available_start_date;
    let e = meta.available_end_date;

    if (preset === 'LAST_30') {
      const shifted = shiftDays(meta.available_end_date, -30);
      s = shifted < meta.available_start_date ? meta.available_start_date : shifted;
      e = meta.available_end_date;
    } else if (/^\d{4}$/.test(preset)) {
      const yStart = `${preset}-01-01`;
      const yEnd = `${preset}-12-31`;
      s = yStart < meta.available_start_date ? meta.available_start_date : yStart;
      e = yEnd > meta.available_end_date ? meta.available_end_date : yEnd;
    }

    setActivePreset(preset);
    setStartDate(s);
    setEndDate(e);
    fetchTrades(s, e, symbol);
  };

  const handleApplyCustom = () => {
    setActivePreset('CUSTOM');
    fetchTrades(startDate, endDate, symbol);
  };

  const handleSymbolChange = (nextSym: string) => {
    setSymbol(nextSym);
    fetchTrades(startDate, endDate, nextSym);
  };

  const handleDownloadCsv = async () => {
    if (!summary || summary.trade_count === 0) return;
    if (startDate && endDate && startDate > endDate) {
      setError('Start date must be on or before end date.');
      return;
    }
    setDownloading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (startDate) params.set('start_date', startDate);
      if (endDate) params.set('end_date', endDate);
      if (symbol && symbol !== 'ALL') params.set('symbol', symbol);

      const res = await fetch(`${getBackendUrl()}/api/portfolio/trades/export?${params.toString()}`);
      if (!res.ok) throw new Error(`Export failed (${res.status})`);

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename =
        match?.[1] ||
        `quantlensai_trades_${startDate || 'all'}_to_${endDate || 'latest'}.csv`;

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

  const totalPages = Math.max(1, Math.ceil(trades.length / PAGE_SIZE));
  const pageRows = trades.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
            Historical Trade Ledger &amp; CSV Export
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {meta?.available_start_date && meta?.available_end_date
              ? `Archive available: ${meta.available_start_date} to ${meta.available_end_date} (${meta.total_available_trades} closed trades)`
              : 'Filter executed trades by date window and export a client-safe CSV report.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={downloading || loading || !summary || summary.trade_count === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4"
            />
          </svg>
          {downloading ? 'Preparing CSV...' : 'Download Filtered CSV'}
        </button>
      </div>

      {/* Filter Controls */}
      <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => applyPreset('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activePreset === 'ALL'
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
          >
            All Time
          </button>
          <button
            type="button"
            onClick={() => applyPreset('LAST_30')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              activePreset === 'LAST_30'
                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
            }`}
          >
            Last 30 Days
          </button>
          {(meta?.years || []).map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => applyPreset(yr)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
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
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              From Date
            </label>
            <input
              type="date"
              value={startDate}
              min={meta?.available_start_date || undefined}
              max={meta?.available_end_date || undefined}
              onChange={(e) => {
                setActivePreset('CUSTOM');
                setStartDate(e.target.value);
              }}
              className="px-3 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
              To Date
            </label>
            <input
              type="date"
              value={endDate}
              min={meta?.available_start_date || undefined}
              max={meta?.available_end_date || undefined}
              onChange={(e) => {
                setActivePreset('CUSTOM');
                setEndDate(e.target.value);
              }}
              className="px-3 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30 focus:border-[#0F766E]"
            />
          </div>

          {meta && meta.symbols.length > 1 && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                Symbol
              </label>
              <select
                value={symbol}
                onChange={(e) => handleSymbolChange(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono text-slate-800 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F766E]/30"
              >
                <option value="ALL">All Symbols</option>
                {meta.symbols.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleApplyCustom}
            disabled={loading}
            className="px-4 py-1.5 rounded-lg text-xs font-bold bg-[#0284C7] hover:bg-[#0369A1] text-white transition disabled:opacity-50"
          >
            {loading ? 'Loading...' : 'Apply Filter'}
          </button>
        </div>

        {error && (
          <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}
      </div>

      {/* Period Summary Strip */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-white">
          <div className="px-4 py-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Trades</div>
            <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
              {summary.trade_count}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Period Net PnL</div>
            <div
              className={`text-sm font-extrabold font-mono mt-0.5 ${
                summary.net_pnl >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
              }`}
            >
              {summary.net_pnl_display}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Win Rate</div>
            <div className="text-sm font-extrabold font-mono text-slate-900 mt-0.5">
              {summary.win_rate_pct.toFixed(1)}%
              <span className="text-[10px] font-normal text-slate-400 ml-1">
                ({summary.wins}W / {summary.losses}L)
              </span>
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Best Trade</div>
            <div className="text-sm font-extrabold font-mono text-[#059669] mt-0.5">
              {summary.best_trade_display}
            </div>
          </div>
          <div className="px-4 py-3">
            <div className="text-[10px] font-bold text-slate-500 uppercase">Worst Trade</div>
            <div className="text-sm font-extrabold font-mono text-[#E11D48] mt-0.5">
              {summary.worst_trade_display}
            </div>
          </div>
        </div>
      )}

      {/* Filtered Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              <th className="py-3 px-5">#</th>
              <th className="py-3 px-5">Symbol</th>
              <th className="py-3 px-5 text-center">Timestamp (UTC)</th>
              <th className="py-3 px-5 text-right">Realized PnL</th>
              <th className="py-3 px-5 text-right">Cumulative Balance</th>
              <th className="py-3 px-5 text-right">ROI %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  Loading filtered trades...
                </td>
              </tr>
            ) : pageRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400">
                  No closed trades found for the selected date range.
                </td>
              </tr>
            ) : (
              pageRows.map((t) => (
                <tr key={t.trade_num} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-2.5 px-5 font-mono text-slate-500">{t.trade_num}</td>
                  <td className="py-2.5 px-5 font-bold font-mono text-slate-900">{t.symbol}</td>
                  <td className="py-2.5 px-5 text-center font-mono text-slate-500">{t.timestamp}</td>
                  <td
                    className={`py-2.5 px-5 text-right font-extrabold font-mono ${
                      t.is_positive ? 'text-[#059669]' : 'text-[#E11D48]'
                    }`}
                  >
                    {t.pnl_display}
                  </td>
                  <td className="py-2.5 px-5 text-right font-mono text-slate-800">
                    ${t.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td
                    className={`py-2.5 px-5 text-right font-mono font-semibold ${
                      t.roi_pct >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                    }`}
                  >
                    {t.roi_pct >= 0 ? `+${t.roi_pct.toFixed(2)}%` : `${t.roi_pct.toFixed(2)}%`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination & Client-Safe Notice */}
      <div className="px-6 py-3 bg-slate-50/50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          CSV exports include client-safe audit fields only (execution pricing and position sizing remain proprietary).
        </span>
        {trades.length > PAGE_SIZE && (
          <div className="flex items-center gap-2 font-mono">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-40"
            >
              Prev
            </button>
            <span>
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}