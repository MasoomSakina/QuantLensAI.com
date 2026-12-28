'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabaseClient';
import {
  CapitalLedgerTx,
  DASH,
  TearsheetState,
  TearsheetStats,
  capitalAtQuarterStart,
  formatCount,
  formatNumber,
  formatPct,
  formatUsd,
  scaleTearsheetStats,
} from '@/lib/tearsheet';

// Quarterly tearsheet (Aman's FYP-Engine contract, settled 28 Dec 2026).
// Visitor / First-Time Investor: fund tearsheet on the base balance.
// Investor: same percentages, 4 dollar amounts scaled by capital at
// quarter start. Until the engine endpoint is configured/live, this
// shows an honest not-generated state — never sample numbers.

interface Props {
  /** true = Investor own-capital view; false = fund view. */
  ownCapital: boolean;
  capitalTxs: CapitalLedgerTx[];
  initialCapital: number;
  investmentStartDate: string | null;
}

type LoadState = { kind: 'loading' } | TearsheetState;

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-2 last:border-b-0">
      <span className="text-sm text-slate-600">{label}</span>
      <span className="font-mono text-sm font-bold text-slate-900">{value}</span>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
        {title}
      </h3>
      {children}
    </div>
  );
}

function TearsheetBody({ stats }: { stats: TearsheetStats }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <Section title="1. Performance Matrix">
        <Row label="Net Profit %" value={formatPct(stats.net_profit_pct)} />
        <Row label="Period Return %" value={formatPct(stats.period_return_pct)} />
        <Row
          label="Max Peak Drawdown %"
          value={formatPct(stats.max_peak_drawdown_pct)}
        />
      </Section>

      <Section title="2. Deviation Firewalls">
        <Row
          label="Max Peak Drawdown %"
          value={formatPct(stats.max_peak_drawdown_pct)}
        />
        <Row label="95% Daily VaR" value={formatPct(stats.daily_var_95_pct)} />
        <Row label="99% Daily VaR" value={formatPct(stats.daily_var_99_pct)} />
        <Row label="Daily CVaR (99%)" value={formatPct(stats.daily_cvar_99_pct)} />
        <Row
          label="Max Recovery (Days)"
          value={
            stats.max_recovery_days === null
              ? DASH
              : `${formatNumber(stats.max_recovery_days, 0)} Days`
          }
        />
      </Section>

      <Section title="3. Trade Ledger (Bidirectional FIFO)">
        <Row
          label="Total Closed Trades"
          value={formatCount(stats.total_closed_trades)}
        />
        <Row label="Win Rate %" value={formatPct(stats.win_rate_pct, 1)} />
        <Row label="Profit Factor" value={formatNumber(stats.profit_factor)} />
        <Row
          label="Expectancy R / Trade"
          value={
            stats.expectancy_r === null
              ? DASH
              : `${formatNumber(stats.expectancy_r)} R`
          }
        />
        <Row
          label="Avg Trade Duration"
          value={
            stats.avg_trade_duration_days === null
              ? DASH
              : `${formatNumber(stats.avg_trade_duration_days)} Days (${formatNumber(
                  stats.avg_trade_duration_hours,
                  1
                )} Hours)`
          }
        />
        <Row label="Gini Coefficient" value={formatNumber(stats.gini_coefficient)} />
        <Row
          label="Consecutive Wins/Loss"
          value={`${formatCount(stats.max_consecutive_wins)} / ${formatCount(
            stats.max_consecutive_losses
          )}`}
        />
        <Row
          label="Avg Win / Loss Amt"
          value={`${formatUsd(stats.avg_win_amt)} / ${formatUsd(stats.avg_loss_amt)}`}
        />
        <Row
          label="Avg RR Ratio per Trade"
          value={formatNumber(stats.avg_rr_ratio)}
        />
        <Row label="Max Win Single" value={formatUsd(stats.max_win_single)} />
        <Row label="Max Loss Single" value={formatUsd(stats.max_loss_single)} />
      </Section>
    </div>
  );
}

export default function QuarterlyTearsheet({
  ownCapital,
  capitalTxs,
  initialCapital,
  investmentStartDate,
}: Props) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const res = await fetch('/api/tearsheet/quarterly', {
          headers: session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {},
        });
        const body = (await res.json().catch(() => null)) as
          | (TearsheetState & Record<string, unknown>)
          | null;
        if (cancelled) return;
        if (body && typeof body.kind === 'string') {
          setState(body as TearsheetState);
        } else {
          setState({ kind: 'unavailable' });
        }
      } catch {
        if (!cancelled) setState({ kind: 'unavailable' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const heading = ownCapital
    ? 'Quarterly Tearsheet (Your Capital)'
    : 'Quarterly Tearsheet (Fund)';

  let content: React.ReactNode;
  if (state.kind === 'loading') {
    content = <p className="text-xs text-slate-500">Loading quarterly tearsheet…</p>;
  } else if (state.kind === 'not_configured' || state.kind === 'not_generated') {
    content = (
      <p className="text-sm text-slate-500">
        First quarterly tearsheet will be available after Q1 2027 (Jan–Mar)
        ends. It is not generated yet.
      </p>
    );
  } else if (state.kind === 'unavailable') {
    content = (
      <p className="text-sm text-slate-500">
        Quarterly tearsheet is not available right now. Please check again
        later.
      </p>
    );
  } else if (state.kind === 'no_trades') {
    content = (
      <p className="text-sm text-slate-500">
        {state.payload.quarter_label}: no closed trades this quarter.
      </p>
    );
  } else {
    const { payload } = state;
    const stats = payload.stats as TearsheetStats;
    if (ownCapital) {
      const capital = capitalAtQuarterStart(
        capitalTxs,
        payload.quarter_start,
        initialCapital,
        investmentStartDate
      );
      if (capital <= 0) {
        content = (
          <p className="text-sm text-slate-500">
            {payload.quarter_label}: your capital was added after this
            quarter started, so your first tearsheet will be for the next
            complete quarter.
          </p>
        );
      } else {
        content = (
          <>
            <p className="mb-4 text-xs text-slate-500">
              {payload.quarter_label} ({payload.quarter_start} to{' '}
              {payload.quarter_end}) · Dollar amounts scaled to your capital
              at quarter start: {formatUsd(capital)}
            </p>
            <TearsheetBody
              stats={scaleTearsheetStats(
                stats,
                capital,
                payload.base_starting_balance
              )}
            />
          </>
        );
      }
    } else {
      content = (
        <>
          <p className="mb-4 text-xs text-slate-500">
            {payload.quarter_label} ({payload.quarter_start} to{' '}
            {payload.quarter_end}) · Fund-level numbers on a{' '}
            {formatUsd(payload.base_starting_balance)} base
          </p>
          <TearsheetBody stats={stats} />
        </>
      );
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-lg font-bold tracking-tight text-slate-900">
        {heading}
      </h2>
      <p className="mb-4 text-sm text-slate-500">
        Last complete calendar quarter, portfolio-level only.
      </p>
      {content}
    </div>
  );
}
