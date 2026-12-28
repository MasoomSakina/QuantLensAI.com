import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  ClientAccountSummary,
  QuarterReportMetrics,
  generateTearsheetPdf,
} from '@/lib/quarterlyReportPdf';
import { sendQuarterlyReportEmail } from '@/lib/reportEmails';

export const runtime = 'nodejs';
export const maxDuration = 60;

interface ProfileRow {
  id: string;
  name: string | null;
  email: string;
  role: string;
  status: string | null;
  client_type: 'viewer' | 'first_time_investor' | 'investor';
  initial_capital: number | string | null;
  investment_start_date: string | null;
  investment_unit_price: number | string | null;
}

interface CapitalRequestRow {
  id: string;
  user_id: string;
  request_type: 'deposit' | 'withdraw_20' | 'withdraw_all';
  amount: number | string;
  replay_date: string;
  unit_price: number | string;
  after_trade_num: number;
  status: string;
  settled_date: string | null;
  settled_unit_price: number | string | null;
  settled_after_trade_num: number | null;
  settled_amount: number | string | null;
  created_at: string;
}

// Reference Q1 2024 demo preset matching QuantLensAI_2024_Q1_Tearsheet.pdf
const DEMO_Q1_2024_PRESET: QuarterReportMetrics = {
  quarterKey: '2024-Q1',
  quarterLabel: 'Q1 2024',
  periodStart: '2024-01-01',
  periodEnd: '2024-03-31',
  periodDisplay: 'Jan 01 - Mar 31, 2024',
  publishedDate: 'Apr 05, 2024',
  operationalMode: 'SINGLE (GMM Regime-Gated)',
  assetMapCore: 'US100.cash',
  strategyContext: 'Intraday_Noise_Band_Trend_Momentum',
  runningIntervals: '5M',
  baseCapitalUsd: 100000,
  startUnitPrice: 1.0,
  endUnitPrice: 1.1462,
  portfolioNetProfitPct: 14.62,
  benchmarkNetProfitPct: 8.49,
  portfolioCagrPct: 34.18,
  benchmarkCagrPct: 19.24,
  portfolioMaxDdPct: -4.18,
  benchmarkMaxDdPct: -6.92,
  portfolioSharpe: 1.84,
  benchmarkSharpe: 1.12,
  portfolioSortino: 0.92,
  benchmarkSortino: 1.18,
  portfolioCalmar: 8.18,
  benchmarkCalmar: 2.78,
  avgGrossExposurePct: 27.4,
  avgNetExposurePct: 5.12,
  paramVar95Pct: -0.05,
  intradayVar99Pct: -0.08,
  cvar99Pct: -0.19,
  maxRecoveryDays: 11.2,
  riskGatingStatus: 'ACTIVE (XGBoost)',
  regimeEngine: 'GMM (K=3 States)',
  slippageModel: '5M FIFO Tick-Exact',
  totalClosedTrades: 31,
  winRatePct: 48.4,
  profitFactor: 1.54,
  expectancyR: 0.24,
  avgTradeDurationLabel: '0.14 Days (3.4 Hrs)',
  giniCoefficient: 0.46,
  consecutiveWins: 5,
  consecutiveLosses: 4,
  avgWinAmtUsd: 3290.4,
  avgLossAmtUsd: -1840.25,
  avgRrRatio: 1.79,
  maxWinSingleUsd: 11420.8,
  maxLossSingleUsd: -3410.5,
  gmmRows: [
    {
      regime: 'State 0: Low-Volatility Directional Trend',
      gateAction: 'APPROVED (Full Sizing)',
      grossAttribution: '+11.24%',
      noiseFiltered: '-',
    },
    {
      regime: 'State 1: High-Momentum Volatility Expansion',
      gateAction: 'APPROVED (Volatility-Scaled)',
      grossAttribution: '+4.15%',
      noiseFiltered: '-',
    },
    {
      regime: 'State 2: Intraday Noise / Mean-Reversion Chop',
      gateAction: 'GATED/BLOCKED',
      grossAttribution: '-0.69% (slippage Cap)',
      noiseFiltered: '68.4%',
      isNegative: true,
    },
  ],
  sourceMode: 'demo',
};

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function getPreviousClosedQuarter(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const curQ = Math.floor(month / 3) + 1;
  const prevQ = curQ === 1 ? 4 : curQ - 1;
  const prevY = curQ === 1 ? year - 1 : year;
  const defs: Record<number, [string, string, string]> = {
    1: ['01-01', '03-31', `Jan 01 - Mar 31, ${prevY}`],
    2: ['04-01', '06-30', `Apr 01 - Jun 30, ${prevY}`],
    3: ['07-01', '09-30', `Jul 01 - Sep 30, ${prevY}`],
    4: ['10-01', '12-31', `Oct 01 - Dec 31, ${prevY}`],
  };
  const [s, e, disp] = defs[prevQ];
  return {
    quarterKey: `${prevY}-Q${prevQ}`,
    quarterLabel: `Q${prevQ} ${prevY}`,
    periodStart: `${prevY}-${s}`,
    periodEnd: `${prevY}-${e}`,
    periodDisplay: disp,
  };
}

function computeClientSummary(
  investor: ProfileRow,
  reqs: CapitalRequestRow[],
  metrics: QuarterReportMetrics
): ClientAccountSummary | null {
  const sorted = [...reqs]
    .filter((r) => r.status === 'approved')
    .sort((a, b) => {
      const da = a.settled_date || a.replay_date || '';
      const db = b.settled_date || b.replay_date || '';
      if (da !== db) return da.localeCompare(db);
      const ta = Number(a.settled_after_trade_num ?? a.after_trade_num ?? 0);
      const tb = Number(b.settled_after_trade_num ?? b.after_trade_num ?? 0);
      if (ta !== tb) return ta - tb;
      return (a.created_at || '').localeCompare(b.created_at || '');
    });

  let units = 0;
  let startingUnits = 0;
  let startedSnapshotDone = false;
  let periodDepositsUsd = 0;
  let periodWithdrawalsUsd = 0;
  let totalDepositsUsd = 0;
  let totalWithdrawalsUsd = 0;

  if (sorted.length > 0) {
    for (const r of sorted) {
      const effDate = r.settled_date || r.replay_date;
      if (!effDate || effDate > metrics.periodEnd) continue;

      if (!startedSnapshotDone && effDate >= metrics.periodStart) {
        startingUnits = units;
        startedSnapshotDone = true;
      }

      const up = Number(r.settled_unit_price ?? r.unit_price) || 1;
      const amt = Number(r.settled_amount ?? r.amount) || 0;
      const inQuarter = effDate >= metrics.periodStart && effDate <= metrics.periodEnd;

      if (r.request_type === 'deposit') {
        units += amt / up;
        totalDepositsUsd += amt;
        if (inQuarter) periodDepositsUsd += amt;
      } else if (r.request_type === 'withdraw_20') {
        const payout = Math.min(amt, units * up);
        units = Math.max(0, units - payout / up);
        totalWithdrawalsUsd += payout;
        if (inQuarter) periodWithdrawalsUsd += payout;
      } else if (r.request_type === 'withdraw_all') {
        const payout = units * up;
        units = 0;
        totalWithdrawalsUsd += payout;
        if (inQuarter) periodWithdrawalsUsd += payout;
      }
    }
    if (!startedSnapshotDone) {
      startingUnits = units;
    }
  } else {
    const initCap = Number(investor.initial_capital) || 0;
    const initDate = investor.investment_start_date || '';
    const initUp = Number(investor.investment_unit_price) || 1;
    if (initCap <= 0 || !initDate || initDate > metrics.periodEnd) {
      return null;
    }
    const u = initCap / initUp;
    units = u;
    totalDepositsUsd = initCap;
    if (initDate < metrics.periodStart) {
      startingUnits = u;
    } else {
      startingUnits = 0;
      periodDepositsUsd = initCap;
    }
  }

  if (startingUnits <= 0 && periodDepositsUsd <= 0) {
    return null;
  }

  const startingCapitalUsd = startingUnits * metrics.startUnitPrice;
  const endingCapitalUsd = Math.max(0, units * metrics.endUnitPrice);
  const periodProfitUsd = endingCapitalUsd - startingCapitalUsd - periodDepositsUsd + periodWithdrawalsUsd;
  const periodBase = startingCapitalUsd + periodDepositsUsd;
  const periodRoiPct = periodBase > 0 ? (periodProfitUsd / periodBase) * 100 : 0;
  const netInvestedCapitalUsd = totalDepositsUsd - totalWithdrawalsUsd;
  const allTimeProfitUsd = endingCapitalUsd + totalWithdrawalsUsd - totalDepositsUsd;
  const allocBase = startingCapitalUsd > 0 ? startingCapitalUsd : periodDepositsUsd;
  const scaleFactor = metrics.baseCapitalUsd > 0 ? allocBase / metrics.baseCapitalUsd : 1;

  return {
    clientIdLabel: `CL-${investor.id.slice(0, 4).toUpperCase()}`,
    clientName: investor.name?.trim() || investor.email.split('@')[0] || 'Client',
    clientEmail: investor.email,
    startingCapitalUsd: Number(startingCapitalUsd.toFixed(2)),
    periodDepositsUsd: Number(periodDepositsUsd.toFixed(2)),
    periodWithdrawalsUsd: Number(periodWithdrawalsUsd.toFixed(2)),
    endingCapitalUsd: Number(endingCapitalUsd.toFixed(2)),
    periodProfitUsd: Number(periodProfitUsd.toFixed(2)),
    periodRoiPct: Number(periodRoiPct.toFixed(2)),
    netInvestedCapitalUsd: Number(netInvestedCapitalUsd.toFixed(2)),
    allTimeProfitUsd: Number(allTimeProfitUsd.toFixed(2)),
    scaleFactor,
  };
}

export async function POST(request: Request) {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: 'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required on the server.' },
      { status: 500 }
    );
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  let triggerSource: 'cron' | 'admin' = 'admin';
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  const headerCron = (request.headers.get('x-cron-secret') || '').trim();
  const authHeader = (request.headers.get('authorization') || '').trim();

  if (cronSecret && headerCron && safeEqual(headerCron, cronSecret)) {
    triggerSource = 'cron';
  } else if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const { data: userRes, error: authErr } = await supabase.auth.getUser(token);
    if (authErr || !userRes?.user?.id) {
      return NextResponse.json({ error: 'Invalid authentication token.' }, { status: 401 });
    }
    const { data: prof } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userRes.user.id)
      .single();
    if (prof?.role !== 'admin') {
      return NextResponse.json({ error: 'Admin access required.' }, { status: 403 });
    }
  } else {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const sendEmails = body.sendEmails !== false;
  const dryRun = body.dryRun === true;
  const forceRegenerate = body.forceRegenerate === true;

  let metrics: QuarterReportMetrics | null = null;
  if (body.metrics && typeof body.metrics === 'object') {
    metrics = body.metrics as QuarterReportMetrics;
  } else if (body.useDemoQ1Preset === true || body.quarterKey === '2024-Q1') {
    metrics = DEMO_Q1_2024_PRESET;
  } else if (body.autoPreviousQuarter === true) {
    const prevQ = getPreviousClosedQuarter();
    const backendUrl = (process.env.BACKEND_INTERNAL_URL || process.env.NEXT_PUBLIC_BACKEND_API_URL || '').trim();
    if (backendUrl) {
      try {
        const res = await fetch(
          `${backendUrl.replace(/\/$/, '')}/api/reports/quarter-metrics?quarter=${encodeURIComponent(prevQ.quarterKey)}`,
          { cache: 'no-store' }
        );
        if (res.ok) {
          const json = (await res.json()) as { data?: QuarterReportMetrics };
          if (json?.data) metrics = json.data;
        }
      } catch {
        // Handled cleanly below
      }
    }
    if (!metrics) {
      return NextResponse.json(
        {
          error: `No quarter metrics endpoint available yet for ${prevQ.quarterKey}. Provide body.metrics or wire /api/reports/quarter-metrics on the backend engine.`,
        },
        { status: 400 }
      );
    }
  }

  if (!metrics || !/^\d{4}-Q[1-4]$/.test(metrics.quarterKey)) {
    return NextResponse.json(
      { error: 'Provide a valid metrics payload (with quarterKey like 2024-Q1) or useDemoQ1Preset: true.' },
      { status: 400 }
    );
  }

  const quarterKey = metrics.quarterKey;
  let capitalReportStatus: 'created' | 'skipped_exists' | 'dry_run' | 'error' = 'skipped_exists';
  let capitalError: string | undefined;

  const clientResults: Array<{
    email: string;
    name: string;
    status: 'created' | 'skipped_exists' | 'skipped_no_exposure' | 'dry_run' | 'error';
    startingCapitalUsd?: number;
    endingCapitalUsd?: number;
    periodProfitUsd?: number;
    emailSent?: boolean;
    error?: string;
  }> = [];

  // 1. WHOLE CAPITAL REPORT (visible to Admin, Viewers & Investors)
  const { data: existingCapital } = await supabase
    .from('reports')
    .select('id')
    .eq('report_scope', 'capital')
    .eq('quarter_key', quarterKey)
    .eq('source_mode', metrics.sourceMode)
    .limit(1);

  if (!existingCapital || existingCapital.length === 0 || forceRegenerate) {
    if (dryRun) {
      capitalReportStatus = 'dry_run';
    } else {
      try {
        const capitalPdf = await generateTearsheetPdf({ metrics, scope: 'capital' });
        const capitalFilePath = `capital/quarterly/${quarterKey}_${Date.now()}.pdf`;
        const fileSizeFormatted = `${(capitalPdf.byteLength / 1024).toFixed(1)} KB`;

        const { error: upErr } = await supabase.storage
          .from('reports')
          .upload(capitalFilePath, Buffer.from(capitalPdf), {
            contentType: 'application/pdf',
            upsert: false,
          });
        if (upErr) throw new Error(upErr.message);

        const rowPayload = {
          recipient_id: null,
          recipient_label: 'Our Capital - All Clients',
          title: `Quarterly Tier Sheet ${metrics.quarterLabel} (${metrics.periodDisplay})`,
          file_path: capitalFilePath,
          file_size: fileSizeFormatted,
          status: 'Delivered',
          report_scope: 'capital',
          quarter_key: quarterKey,
          period_start: metrics.periodStart,
          period_end: metrics.periodEnd,
          source_mode: metrics.sourceMode,
          client_name: null,
          starting_capital_usd: metrics.baseCapitalUsd,
          net_cash_flow_usd: 0,
          ending_capital_usd: Number((metrics.baseCapitalUsd * (1 + metrics.portfolioNetProfitPct / 100)).toFixed(2)),
          net_profit_usd: Number((metrics.baseCapitalUsd * (metrics.portfolioNetProfitPct / 100)).toFixed(2)),
          roi_pct: metrics.portfolioNetProfitPct,
        };

        if (existingCapital && existingCapital.length > 0 && forceRegenerate) {
          const { error: updErr } = await supabase
            .from('reports')
            .update(rowPayload)
            .eq('id', existingCapital[0].id);
          if (updErr) throw new Error(updErr.message);
        } else {
          const { error: insErr } = await supabase.from('reports').insert(rowPayload);
          if (insErr) {
            await supabase.storage.from('reports').remove([capitalFilePath]);
            throw new Error(insErr.message);
          }
        }
        capitalReportStatus = 'created';
      } catch (err: unknown) {
        capitalReportStatus = 'error';
        capitalError = err instanceof Error ? err.message : 'Failed to generate capital report';
      }
    }
  }

  // 2. PERSONALIZED INVESTOR REPORTS (one per active investor)
  const { data: investors, error: invErr } = await supabase
    .from('profiles')
    .select('id, name, email, role, status, client_type, initial_capital, investment_start_date, investment_unit_price')
    .eq('client_type', 'investor')
    .or('status.is.null,status.neq.left');

  if (invErr) {
    return NextResponse.json({ error: `Failed to fetch investors: ${invErr.message}` }, { status: 500 });
  }

  const investorList = (investors || []) as ProfileRow[];
  const investorIds = investorList.map((i) => i.id);

  let allRequests: CapitalRequestRow[] = [];
  if (investorIds.length > 0) {
    const { data: reqData, error: reqErr } = await supabase
      .from('capital_requests')
      .select('id, user_id, request_type, amount, replay_date, unit_price, after_trade_num, status, settled_date, settled_unit_price, settled_after_trade_num, settled_amount, created_at')
      .in('user_id', investorIds)
      .eq('status', 'approved');
    if (reqErr) {
      return NextResponse.json({ error: `Failed to fetch capital_requests: ${reqErr.message}` }, { status: 500 });
    }
    allRequests = (reqData || []) as CapitalRequestRow[];
  }

  for (const inv of investorList) {
    const displayName = inv.name?.trim() || inv.email.split('@')[0] || 'Client';
    const userReqs = allRequests.filter((r) => r.user_id === inv.id);
    const summary = computeClientSummary(inv, userReqs, metrics);

    if (!summary) {
      clientResults.push({ email: inv.email, name: displayName, status: 'skipped_no_exposure' });
      continue;
    }

    const { data: existingPersonal } = await supabase
      .from('reports')
      .select('id, email_sent_at')
      .eq('report_scope', 'personal')
      .eq('recipient_id', inv.id)
      .eq('quarter_key', quarterKey)
      .eq('source_mode', metrics.sourceMode)
      .limit(1);

    if (existingPersonal && existingPersonal.length > 0 && !forceRegenerate) {
      clientResults.push({
        email: inv.email,
        name: displayName,
        status: 'skipped_exists',
        startingCapitalUsd: summary.startingCapitalUsd,
        endingCapitalUsd: summary.endingCapitalUsd,
        periodProfitUsd: summary.periodProfitUsd,
      });
      continue;
    }

    if (dryRun) {
      clientResults.push({
        email: inv.email,
        name: displayName,
        status: 'dry_run',
        startingCapitalUsd: summary.startingCapitalUsd,
        endingCapitalUsd: summary.endingCapitalUsd,
        periodProfitUsd: summary.periodProfitUsd,
      });
      continue;
    }

    try {
      const pdfBytes = await generateTearsheetPdf({ metrics, scope: 'personal', client: summary });
      const safeNameSlug = displayName.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `QuantLensAI_${quarterKey}_${safeNameSlug}.pdf`;
      const storagePath = `${inv.id}/quarterly/${quarterKey}_${Date.now()}.pdf`;
      const fileSizeFormatted = `${(pdfBytes.byteLength / 1024).toFixed(1)} KB`;

      const { error: upErr } = await supabase.storage
        .from('reports')
        .upload(storagePath, Buffer.from(pdfBytes), {
          contentType: 'application/pdf',
          upsert: false,
        });
      if (upErr) throw new Error(upErr.message);

      const rowData = {
        recipient_id: inv.id,
        recipient_label: `${summary.clientIdLabel} (${summary.clientName}) - Investor`,
        title: `Client Tier Sheet ${metrics.quarterLabel} - ${summary.clientName}`,
        file_path: storagePath,
        file_size: fileSizeFormatted,
        status: 'Delivered',
        report_scope: 'personal',
        quarter_key: quarterKey,
        period_start: metrics.periodStart,
        period_end: metrics.periodEnd,
        source_mode: metrics.sourceMode,
        client_name: summary.clientName,
        starting_capital_usd: summary.startingCapitalUsd,
        net_cash_flow_usd: Number((summary.periodDepositsUsd - summary.periodWithdrawalsUsd).toFixed(2)),
        ending_capital_usd: summary.endingCapitalUsd,
        net_profit_usd: summary.periodProfitUsd,
        roi_pct: summary.periodRoiPct,
      };

      let reportRowId: string | null = null;
      if (existingPersonal && existingPersonal.length > 0 && forceRegenerate) {
        const { error: updErr } = await supabase
          .from('reports')
          .update(rowData)
          .eq('id', existingPersonal[0].id);
        if (updErr) throw new Error(updErr.message);
        reportRowId = existingPersonal[0].id;
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from('reports')
          .insert(rowData)
          .select('id')
          .single();
        if (insErr) {
          await supabase.storage.from('reports').remove([storagePath]);
          throw new Error(insErr.message);
        }
        reportRowId = inserted?.id ?? null;
      }

      let emailSent = false;
      let emailErr: string | undefined;
      if (sendEmails) {
        const sendRes = await sendQuarterlyReportEmail({
          to: inv.email,
          clientName: summary.clientName,
          quarterLabel: metrics.quarterLabel,
          periodDisplay: metrics.periodDisplay,
          startingCapitalUsd: summary.startingCapitalUsd,
          endingCapitalUsd: summary.endingCapitalUsd,
          periodProfitUsd: summary.periodProfitUsd,
          periodRoiPct: summary.periodRoiPct,
          filename: fileName,
          pdfBytes,
          idempotencyKey: `ql-report-${quarterKey}-${inv.id}-${forceRegenerate ? Date.now() : 'v1'}`,
        });
        emailSent = sendRes.sent;
        emailErr = sendRes.error;
        if (reportRowId) {
          await supabase
            .from('reports')
            .update(
              emailSent
                ? { email_sent_at: new Date().toISOString(), email_error: null }
                : { email_error: (emailErr || 'Unknown email failure').slice(0, 500) }
            )
            .eq('id', reportRowId);
        }
      }

      clientResults.push({
        email: inv.email,
        name: displayName,
        status: 'created',
        startingCapitalUsd: summary.startingCapitalUsd,
        endingCapitalUsd: summary.endingCapitalUsd,
        periodProfitUsd: summary.periodProfitUsd,
        emailSent,
        ...(emailErr ? { error: emailErr } : {}),
      });
    } catch (err: unknown) {
      clientResults.push({
        email: inv.email,
        name: displayName,
        status: 'error',
        error: err instanceof Error ? err.message : 'Unexpected generation error',
      });
    }
  }

  const { error: runLogErr } = await supabase.from('report_runs').insert({
    quarter_key: quarterKey,
    trigger_source: triggerSource,
    source_mode: metrics.sourceMode,
    capital_status: capitalReportStatus,
    investors_processed: clientResults.length,
    investors_created: clientResults.filter((r) => r.status === 'created').length,
    emails_sent: clientResults.filter((r) => r.emailSent).length,
    error_count: clientResults.filter((r) => r.status === 'error').length + (capitalReportStatus === 'error' ? 1 : 0),
    details: { capitalError: capitalError ?? null, clientResults },
  });
  if (runLogErr) {
    console.error('[generate-quarter] report_runs insert error:', runLogErr.message);
  }

  return NextResponse.json({
    success: true,
    quarterKey,
    dryRun,
    triggerSource,
    capitalReportStatus,
    ...(capitalError ? { capitalError } : {}),
    clientResults,
  });
}