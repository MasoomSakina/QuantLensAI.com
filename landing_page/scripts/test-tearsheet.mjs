// Unit tests for lib/tearsheet.ts. Run: node scripts/test-tearsheet.mjs
// Fixture is the Q3 2026 notebook sample from Aman's guidance, used ONLY
// as a test fixture — never shown as live client data.
import assert from 'node:assert';
import {
  capitalAtQuarterStart,
  classifyTearsheetResponse,
  formatPct,
  formatUsd,
  parseTearsheetPayload,
  scaleTearsheetStats,
  tearsheetCacheKey,
  toClientTearsheetState,
} from '../lib/tearsheet.ts';

const sample = {
  role: 'web',
  schema_version: '1.0.0',
  quarter_label: '2026 Q3',
  quarter_start: '2026-07-01',
  quarter_end: '2026-09-30',
  generated_at: '2026-10-01T00:30:00+00:00',
  base_starting_balance: 10000.0,
  currency: 'USD',
  stats: {
    net_profit_pct: -0.76,
    period_return_pct: -0.76,
    max_peak_drawdown_pct: -10.84,
    daily_var_95_pct: -1.13,
    daily_var_99_pct: -1.55,
    daily_cvar_99_pct: -1.75,
    max_recovery_days: 78.0,
    total_closed_trades: 47,
    win_rate_pct: 40.4,
    profit_factor: 0.96,
    expectancy_r: -0.02,
    avg_trade_duration_days: 0.09,
    avg_trade_duration_hours: 2.1,
    gini_coefficient: 0.43,
    max_consecutive_wins: 4,
    max_consecutive_losses: 11,
    avg_win_amt: 99.94,
    avg_loss_amt: -70.53,
    avg_rr_ratio: 1.42,
    max_win_single: 474.7,
    max_loss_single: -151.86,
  },
};

const payload = parseTearsheetPayload(sample);
assert.ok(payload, 'sample payload parses');

// $40 client: scale 0.004 → Avg Win $0.40, Max Win $1.90, % and PF unchanged
const small = scaleTearsheetStats(payload.stats, 40, payload.base_starting_balance);
assert.equal(formatUsd(small.avg_win_amt), '$0.40');
assert.equal(formatUsd(small.max_win_single), '$1.90');
assert.equal(formatPct(small.net_profit_pct), '-0.76%');
assert.equal(small.profit_factor, 0.96);
assert.equal(small.total_closed_trades, 47);

// $1,000 client on $10,000 base → Avg Win $9.99
const thousand = scaleTearsheetStats(payload.stats, 1000, 10000);
assert.equal(formatUsd(thousand.avg_win_amt), '$9.99');
assert.equal(formatUsd(thousand.avg_loss_amt), '-$7.05');

// Null undefined values stay null and render as dash
const noLosses = parseTearsheetPayload({
  ...sample,
  stats: { ...sample.stats, profit_factor: null },
});
assert.equal(noLosses.stats.profit_factor, null);
assert.equal(formatPct(null), '—');
assert.equal(formatUsd(null), '—');
assert.equal(
  scaleTearsheetStats(noLosses.stats, 1000, 10000).profit_factor,
  null
);

// No-trades shape: stats null + top-level total_closed_trades 0
const noTrades = classifyTearsheetResponse(200, {
  ...sample,
  total_closed_trades: 0,
  stats: null,
});
assert.equal(noTrades.kind, 'no_trades');
assert.equal(noTrades.payload.total_closed_trades, 0);
assert.equal(noTrades.payload.quarter_label, '2026 Q3');

// Not generated yet: settled 503 detail, distinct from no-trades
assert.equal(
  classifyTearsheetResponse(503, {
    detail: 'quarterly tearsheet not generated yet',
  }).kind,
  'not_generated'
);
// Wrong/absent token and other failures → unavailable, nothing leaked
assert.equal(classifyTearsheetResponse(401, { detail: 'bad token' }).kind, 'unavailable');
assert.equal(classifyTearsheetResponse(503, { detail: 'other' }).kind, 'unavailable');
assert.equal(classifyTearsheetResponse(200, { nope: true }).kind, 'unavailable');
assert.equal(classifyTearsheetResponse(200, sample).kind, 'ready');

// Dashboard superset role parses the same (template ignores role)
assert.equal(
  classifyTearsheetResponse(200, { ...sample, role: 'dashboard' }).kind,
  'ready'
);

// Capital at quarter start: mid-quarter money does not count
const txs = [
  { request_type: 'deposit', amount: 1000, date: '2027-01-01' },
  { request_type: 'deposit', amount: 500, date: '2027-02-01' },
  { request_type: 'withdraw_20', amount: 200, date: '2026-12-01' },
];
assert.equal(capitalAtQuarterStart(txs, '2027-01-01'), 800);
assert.equal(capitalAtQuarterStart(txs, '2027-04-01'), 1300);
assert.equal(capitalAtQuarterStart([], '2027-01-01', 1000, '2027-01-01'), 1000);
assert.equal(capitalAtQuarterStart([], '2027-01-01', 1000, '2027-02-01'), 0);

// account_id: opaque string top-level, internal only
const withAccount = classifyTearsheetResponse(200, {
  ...sample,
  account_id: 'fund-acct-01',
});
assert.equal(withAccount.kind, 'ready');
assert.equal(withAccount.payload.account_id, 'fund-acct-01');
// Stripped from client-facing state, other fields intact
const clientState = toClientTearsheetState(withAccount);
assert.equal('account_id' in clientState.payload, false);
assert.equal(clientState.payload.quarter_label, '2026 Q3');
assert.equal(clientState.payload.stats.total_closed_trades, 47);
// Cache keyed by (account_id, quarter)
assert.equal(tearsheetCacheKey(withAccount.payload), 'fund-acct-01:2026 Q3');
assert.notEqual(
  tearsheetCacheKey({ ...withAccount.payload, account_id: 'other-acct' }),
  tearsheetCacheKey(withAccount.payload)
);
// Number from an older payload normalises to string; absence tolerated
assert.equal(
  parseTearsheetPayload({ ...sample, account_id: 12345 }).account_id,
  '12345'
);
assert.equal(parseTearsheetPayload(sample).account_id, undefined);
assert.equal(classifyTearsheetResponse(200, sample).kind, 'ready');
// Null before fund account defined → not-configured, never ready/no-trades
assert.equal(
  parseTearsheetPayload({ ...sample, account_id: null }).account_id,
  null
);
assert.equal(
  classifyTearsheetResponse(200, { ...sample, account_id: null }).kind,
  'not_configured'
);
assert.equal(
  classifyTearsheetResponse(200, {
    ...sample,
    account_id: null,
    total_closed_trades: 0,
    stats: null,
  }).kind,
  'not_configured'
);
// No-trades with account_id also stripped for clients
const noTradesClient = toClientTearsheetState(
  classifyTearsheetResponse(200, {
    ...sample,
    account_id: 'fund-acct-01',
    total_closed_trades: 0,
    stats: null,
  })
);
assert.equal(noTradesClient.kind, 'no_trades');
assert.equal('account_id' in noTradesClient.payload, false);

console.log('tearsheet tests: all passed');
