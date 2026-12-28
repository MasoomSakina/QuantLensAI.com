// Quarterly tearsheet contract with Aman's FYP-Engine (settled 28 Dec 2026).
//
// The engine computes the tearsheet once per quarter for the whole fund;
// this web app never recomputes metrics. Per-client sheets are pure
// scaling: only the 4 dollar amounts are multiplied by
// client_capital_at_quarter_start / base_starting_balance. Percentages
// arrive as numbers like -0.76 meaning -0.76% (add the % sign, never
// divide by 100). Portfolio-level only: no strategy names, timeframes,
// ML fields, or trade-level data exist in this payload.
//
// account_id (settled with Aman 28 Dec 2026): every web-role payload
// carries a top-level opaque string account_id (never the raw MT5
// login). Pinning is entirely server-side from the web token — the web
// app is pinned to the one fund account, other accounts are invisible
// to the web role, and no account_id query parameter is accepted from
// the web app (a mismatched parameter is ignored engine-side; our
// proxy never forwards a browser-supplied one). Dashboard role sees
// all accounts with an internal filter (not built in this web app);
// the web role never gets a selector. account_id is admin/internal
// only: it is stripped before any client-facing response and never
// shown on client tearsheets. Cached tearsheets are keyed by
// (account_id, quarter). Dashboard/internal filter param is also
// account_id (omitted = all dashboard-visible; unknown id → 404
// {"detail":"unknown account_id"}) — web app must not expose or use
// that selector. Before the fund account is defined, web payloads
// carry account_id: null (never omitted, never a placeholder); null
// is treated as not-configured and never cached under a null key.

export interface TearsheetStats {
  net_profit_pct: number | null;
  period_return_pct: number | null;
  max_peak_drawdown_pct: number | null;
  daily_var_95_pct: number | null;
  daily_var_99_pct: number | null;
  daily_cvar_99_pct: number | null;
  max_recovery_days: number | null;
  total_closed_trades: number;
  win_rate_pct: number | null;
  profit_factor: number | null;
  expectancy_r: number | null;
  avg_trade_duration_days: number | null;
  avg_trade_duration_hours: number | null;
  gini_coefficient: number | null;
  max_consecutive_wins: number | null;
  max_consecutive_losses: number | null;
  avg_win_amt: number | null;
  avg_loss_amt: number | null;
  avg_rr_ratio: number | null;
  max_win_single: number | null;
  max_loss_single: number | null;
}

export interface TearsheetPayload {
  // Echoes the authenticated role ("web" or dashboard superset token).
  // The template must never depend on this value.
  role: string;
  // Opaque fund account id, server/internal only; null before the fund
  // account is defined. Optional here only to tolerate older payloads;
  // settled contract always sends string or null. Must be stripped
  // before any client-facing response.
  account_id?: string | null;
  schema_version: string;
  quarter_label: string;
  quarter_start: string;
  quarter_end: string;
  generated_at: string;
  base_starting_balance: number;
  currency: string;
  // Present at top level in the no-trades shape (stats null, count 0).
  total_closed_trades?: number;
  stats: TearsheetStats | null;
}

export type TearsheetState =
  | { kind: 'ready'; payload: TearsheetPayload }
  | { kind: 'no_trades'; payload: TearsheetPayload }
  | { kind: 'not_generated' }
  | { kind: 'not_configured' }
  | { kind: 'unavailable' };

const STAT_NUMBER_FIELDS: Array<keyof TearsheetStats> = [
  'net_profit_pct',
  'period_return_pct',
  'max_peak_drawdown_pct',
  'daily_var_95_pct',
  'daily_var_99_pct',
  'daily_cvar_99_pct',
  'max_recovery_days',
  'win_rate_pct',
  'profit_factor',
  'expectancy_r',
  'avg_trade_duration_days',
  'avg_trade_duration_hours',
  'gini_coefficient',
  'max_consecutive_wins',
  'max_consecutive_losses',
  'avg_win_amt',
  'avg_loss_amt',
  'avg_rr_ratio',
  'max_win_single',
  'max_loss_single',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Validate/normalise an engine payload. Returns null if shape is wrong. */
export function parseTearsheetPayload(value: unknown): TearsheetPayload | null {
  if (!isRecord(value)) return null;
  const quarterLabel = value.quarter_label;
  const quarterStart = value.quarter_start;
  const quarterEnd = value.quarter_end;
  const base = numOrNull(value.base_starting_balance);
  if (
    typeof quarterLabel !== 'string' ||
    typeof quarterStart !== 'string' ||
    typeof quarterEnd !== 'string' ||
    base === null ||
    base <= 0
  ) {
    return null;
  }

  let stats: TearsheetStats | null = null;
  if (value.stats !== null && value.stats !== undefined) {
    if (!isRecord(value.stats)) return null;
    const raw = value.stats;
    const parsed = {} as TearsheetStats;
    for (const field of STAT_NUMBER_FIELDS) {
      // Undefined edge cases arrive as null (e.g. profit_factor with no
      // losses) and render as a dash, never a sentinel number.
      parsed[field] = numOrNull(raw[field]) as never;
    }
    const trades = numOrNull(raw.total_closed_trades);
    parsed.total_closed_trades = trades === null ? 0 : trades;
    stats = parsed;
  }

  // Settled type is an opaque string; a finite number from an older
  // payload is normalised to string, absence is tolerated.
  const rawAccountId = value.account_id;
  const accountId =
    rawAccountId === null
      ? null
      : typeof rawAccountId === 'string' && rawAccountId.trim()
        ? rawAccountId.trim()
        : typeof rawAccountId === 'number' && Number.isFinite(rawAccountId)
          ? String(rawAccountId)
          : undefined;

  return {
    role: typeof value.role === 'string' ? value.role : '',
    ...(accountId !== undefined ? { account_id: accountId } : {}),
    schema_version:
      typeof value.schema_version === 'string' ? value.schema_version : '',
    quarter_label: quarterLabel,
    quarter_start: quarterStart,
    quarter_end: quarterEnd,
    generated_at: typeof value.generated_at === 'string' ? value.generated_at : '',
    base_starting_balance: base,
    currency: typeof value.currency === 'string' ? value.currency : 'USD',
    total_closed_trades: numOrNull(value.total_closed_trades) ?? undefined,
    stats,
  };
}

/**
 * Classify an engine response. 503 with the settled detail means the
 * quarterly job has not generated the payload yet — distinct from a
 * generated no-trades quarter (stats null + total_closed_trades 0).
 * 401 (wrong/absent token) and anything else is simply unavailable;
 * token details are never surfaced to the client.
 */
export function classifyTearsheetResponse(
  status: number,
  body: unknown
): TearsheetState {
  if (status === 503) {
    const detail = isRecord(body) ? body.detail : null;
    if (detail === 'quarterly tearsheet not generated yet') {
      return { kind: 'not_generated' };
    }
    return { kind: 'unavailable' };
  }
  if (status !== 200) return { kind: 'unavailable' };
  const payload = parseTearsheetPayload(body);
  if (!payload) return { kind: 'unavailable' };
  // Fund account not defined yet: not-configured, and (in the proxy)
  // never cached under a null key.
  if (payload.account_id === null) return { kind: 'not_configured' };
  if (payload.stats === null) return { kind: 'no_trades', payload };
  return { kind: 'ready', payload };
}

/**
 * Cache identity: cached tearsheets keyed by (account_id, quarter).
 * Only call for ready/no-trades payloads — account_id null classifies
 * as not_configured and must never be cached under a null key.
 */
export function tearsheetCacheKey(payload: TearsheetPayload): string {
  return `${payload.account_id ?? 'legacy-no-account-id'}:${payload.quarter_label}`;
}

/**
 * Client-facing copy of a state: account_id is admin/internal only and
 * must never reach client tearsheets or the browser.
 */
export function toClientTearsheetState(state: TearsheetState): TearsheetState {
  if (state.kind !== 'ready' && state.kind !== 'no_trades') return state;
  const clientPayload = { ...state.payload };
  delete clientPayload.account_id;
  return { kind: state.kind, payload: clientPayload };
}

/** The only 4 fields scaled per client. Everything else renders as received. */
export function scaleTearsheetStats(
  stats: TearsheetStats,
  clientCapitalAtQuarterStart: number,
  baseStartingBalance: number
): TearsheetStats {
  const scale =
    baseStartingBalance > 0
      ? clientCapitalAtQuarterStart / baseStartingBalance
      : 0;
  const scaled = (v: number | null) => (v === null ? null : v * scale);
  return {
    ...stats,
    avg_win_amt: scaled(stats.avg_win_amt),
    avg_loss_amt: scaled(stats.avg_loss_amt),
    max_win_single: scaled(stats.max_win_single),
    max_loss_single: scaled(stats.max_loss_single),
  };
}

export interface CapitalLedgerTx {
  request_type: 'deposit' | 'withdraw_20' | 'withdraw_all';
  amount: number;
  /** Effective/settled date (YYYY-MM-DD) the money counts from. */
  date: string;
}

/**
 * Client capital at quarter start, the scaling base: approved deposits
 * effective on/before quarter start, minus approved withdrawals settled
 * on/before quarter start. Money added mid-quarter does not change this
 * quarter's scaling. Falls back to initial capital when the ledger has
 * no rows and the investment started on/before quarter start.
 */
export function capitalAtQuarterStart(
  txs: CapitalLedgerTx[],
  quarterStart: string,
  fallbackInitialCapital = 0,
  investmentStartDate: string | null = null
): number {
  const due = txs.filter((t) => t.date && t.date <= quarterStart);
  if (due.length === 0) {
    if (
      fallbackInitialCapital > 0 &&
      investmentStartDate &&
      investmentStartDate <= quarterStart
    ) {
      return fallbackInitialCapital;
    }
    return 0;
  }
  let capital = 0;
  for (const t of due) {
    capital += t.request_type === 'deposit' ? t.amount : -t.amount;
  }
  return Math.max(0, capital);
}

// --- Formatting (null always renders as a dash) ---

export const DASH = '—';

export function formatPct(value: number | null, decimals = 2): string {
  if (value === null) return DASH;
  return `${value.toFixed(decimals)}%`;
}

export function formatUsd(value: number | null): string {
  if (value === null) return DASH;
  const sign = value < 0 ? '-$' : '$';
  return `${sign}${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatNumber(value: number | null, decimals = 2): string {
  if (value === null) return DASH;
  return value.toFixed(decimals);
}

export function formatCount(value: number | null): string {
  if (value === null) return DASH;
  return String(Math.round(value));
}
