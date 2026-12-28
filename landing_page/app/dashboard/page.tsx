'use client';

import { useCallback, useEffect, useState, useId, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabaseClient';
import ConsoleShell, { SidebarItem } from '@/components/ConsoleShell';
import TradeHistoryFilter from '@/components/TradeHistoryFilter';
import WithdrawInvestTab, { CapitalEquityPoint } from '@/components/WithdrawInvestTab';
import AppointmentTab from '@/components/AppointmentTab';
import BaselinePrincipalTab from '@/components/BaselinePrincipalTab';
import QuarterlyTearsheet from '@/components/QuarterlyTearsheet';
import { ClientType, normalizeClientType, todayIsoUTC } from '@/lib/roles';

export const dynamic = 'force-dynamic';

// --- Types: Module 01 Performance Telemetry ---
interface Trade {
  trade_num: number;
  symbol: string;
  timestamp: string;
  realized_pnl: number;
  pnl_display: string;
  is_positive: boolean;
}

interface EquityPoint {
  trade_num: number;
  label: string;
  date: string;
  balance: number;
  pnl: number;
  roi_pct: number;
}

interface PortfolioKPIs {
  invested_capital: string;
  invested_capital_num: number;
  current_balance: string;
  current_balance_exact: string;
  current_balance_num: number;
  net_realized_pnl: string;
  net_realized_pnl_exact: string;
  net_realized_pnl_num: number;
  total_roi_pct: string;
  total_roi_num: number;
}

interface PortfolioData {
  kpis: PortfolioKPIs;
  rolling_trades: Trade[];
  all_trades?: Trade[];
  equity_curve: EquityPoint[];
}

interface ApprovedCapitalTx {
  id: string;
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
  effective_date?: string | null;
  created_at: string;
}

interface InvestorMeta {
  startDate: string | null;
  unitPrice: number;
  afterTradeNum: number;
}

function fmtKpiUsd(val: number, signed = false): string {
  const abs = Math.abs(val);
  const decimals = abs < 10000 && !Number.isInteger(abs) ? 2 : 0;
  const body = `$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
  if (val < 0) return `-${body}`;
  if (signed) return `+${body}`;
  return body;
}

interface PooledInvestorBucket {
  id: string;
  txs: Array<{
    request_type: 'deposit' | 'withdraw_20' | 'withdraw_all';
    amount: number;
    date: string;
    unit_price: number;
    after_trade_num: number;
    created_at: string;
  }>;
}

function buildInvestorSeries(
  basePrincipal: number,
  rawCurve: EquityPoint[],
  txList: PooledInvestorBucket['txs']
) {
  // Approved deposits settle on their effective date (1st of next month).
  // Until that date arrives the money is in the fund but not yet added to
  // the investor account, so it must not count in balance or totals.
  const todayIso = todayIsoUTC();
  const dueTxs = txList.filter(
    (t) => !(t.request_type === 'deposit' && t.date > todayIso)
  );
  if (dueTxs.length === 0) return null;
  const safeBase = basePrincipal > 0 ? basePrincipal : 100000;
  const sortedTxs = [...dueTxs].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.after_trade_num !== b.after_trade_num) return a.after_trade_num - b.after_trade_num;
    return a.created_at.localeCompare(b.created_at);
  });

  let txIdx = 0;
  let units = 0;
  let totalDeposited = 0;
  let totalWithdrawn = 0;
  let prevValue: number | null = null;
  const curveOut: EquityPoint[] = [];
  const curveByIdx = new Map<number, { balance: number; pnl: number }>();

  const applyTx = (tx: PooledInvestorBucket['txs'][number], currentUp: number) => {
    const up = tx.unit_price > 0 ? tx.unit_price : currentUp > 0 ? currentUp : 1;
    const amt = tx.amount;
    if (tx.request_type === 'deposit' && amt > 0) {
      units += amt / up;
      totalDeposited += amt;
      prevValue = prevValue !== null ? prevValue + amt : units * up;
    } else if (tx.request_type === 'withdraw_20') {
      const curVal = units * up;
      const payout = Math.min(amt > 0 ? amt : curVal * 0.2, curVal);
      units = Math.max(0, units - payout / up);
      totalWithdrawn += payout;
      if (prevValue !== null) prevValue = Math.max(0, prevValue - payout);
    } else if (tx.request_type === 'withdraw_all') {
      const payout = units * up;
      units = 0;
      totalWithdrawn += payout;
      if (prevValue !== null) prevValue = 0;
    }
  };

  const txReadyBeforePoint = (tx: PooledInvestorBucket['txs'][number], pt: EquityPoint): boolean => {
    const ptDate = normalizeDateStr(pt.date || pt.label);
    if (tx.after_trade_num > 0) return pt.trade_num > tx.after_trade_num;
    if (tx.date && ptDate) return tx.date <= ptDate;
    return true;
  };

  for (let i = 0; i < rawCurve.length; i++) {
    const pt = rawCurve[i];
    const ptUp = pt.balance / safeBase;
    while (txIdx < sortedTxs.length && txReadyBeforePoint(sortedTxs[txIdx], pt)) {
      applyTx(sortedTxs[txIdx], ptUp);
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
  while (txIdx < sortedTxs.length) {
    const tx = sortedTxs[txIdx];
    if (tx.request_type === 'deposit' && tx.amount > 0) {
      postCashDelta += tx.amount;
    } else if (tx.request_type === 'withdraw_20') {
      const curEst = hasPostEntryCurve ? curveOut[curveOut.length - 1].balance + postCashDelta : 0;
      postCashDelta -= Math.min(tx.amount > 0 ? tx.amount : curEst * 0.2, curEst);
    } else if (tx.request_type === 'withdraw_all') {
      postCashDelta = hasPostEntryCurve ? -curveOut[curveOut.length - 1].balance : 0;
    }
    applyTx(tx, lastUp);
    txIdx += 1;
  }

  if (totalDeposited <= 0) return null;

  const netInvested = Math.round(Math.max(0, totalDeposited - totalWithdrawn) * 100) / 100;
  let endBalance = netInvested;
  let netRealizedPnl = 0;
  let totalRoiNum = 0;

  if (!hasPostEntryCurve) {
    const lastTx = sortedTxs[sortedTxs.length - 1];
    const entryDate = lastTx.date || new Date().toISOString().slice(0, 10);
    curveOut.push({
      trade_num: lastTx.after_trade_num || 0,
      label: entryDate,
      date: entryDate,
      balance: endBalance,
      pnl: 0,
      roi_pct: 0,
    });
  } else {
    const firstPt = curveOut[0];
    if (firstPt.pnl !== 0 && firstPt.balance - firstPt.pnl > 0) {
      const anchorBal = Math.round((firstPt.balance - firstPt.pnl) * 100) / 100;
      const anchorDate = sortedTxs[0].date || firstPt.date;
      curveOut.unshift({
        trade_num: Math.max(0, firstPt.trade_num - 1),
        label: anchorDate || 'Start',
        date: anchorDate,
        balance: anchorBal,
        pnl: 0,
        roi_pct: 0,
      });
    }
    endBalance = Math.round(Math.max(0, curveOut[curveOut.length - 1].balance + postCashDelta) * 100) / 100;
    netRealizedPnl = Math.round((endBalance + totalWithdrawn - totalDeposited) * 100) / 100;
    totalRoiNum = totalDeposited > 0 ? Math.round((netRealizedPnl / totalDeposited) * 10000) / 100 : 0;
  }

  return {
    netInvested,
    endBalance,
    netRealizedPnl,
    totalRoiNum,
    curveOut,
    curveByIdx,
  };
}

// --- Types: Module 03 Supabase Distributed Reports ---
interface DistributedReport {
  id: string;
  title: string;
  file_path: string;
  file_size: string;
  status: string;
  created_at: string;
  report_scope?: string | null;
  recipient_id?: string | null;
}

// SVG Canvas Geometry
const SVG_LEFT = 72;
const SVG_WIDTH = 795;
const SVG_TOP = 28;
const SVG_HEIGHT = 198;

const SYMBOL_LABELS: Record<string, string> = {
  XAUUSD: 'XAUUSD (Gold)',
  GOLD: 'GOLD (XAUUSD)',
  XAGUSD: 'XAGUSD (Silver)',
  NATGAS: 'NATGAS (Natural Gas)',
  US100: 'US100 (Nasdaq)',
  NAS100: 'NAS100 (Nasdaq)',
  US500: 'US500 (S&P 500)',
  WTI: 'WTI (Crude Oil)',
  USOIL: 'USOIL (WTI Crude)',
  EURUSD: 'EUR/USD',
  GBPUSD: 'GBP/USD',
  USDJPY: 'USD/JPY',
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
};

function formatInstrumentLabel(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  return SYMBOL_LABELS[upper] || symbol;
}

function normalizeDateStr(raw: string): string {
  if (!raw) return '';
  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return '';
}

function extractDatePart(timestamp: string): string {
  return normalizeDateStr(timestamp);
}

function extractTimeHHMM(timestamp: string): string {
  if (!timestamp) return '';
  const timeMatch = timestamp.match(/(\d{2}:\d{2})/);
  return timeMatch ? timeMatch[1] : '';
}

function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthIdx = parseInt(parts[1], 10) - 1;
  return `${months[monthIdx] || parts[1]} ${parts[2]}`;
}

function formatCompactCurrency(val: number): string {
  if (Math.abs(val) >= 1000) {
    return `$${(val / 1000).toFixed(1)}k`;
  }
  return `$${val.toFixed(0)}`;
}

export default function UnifiedClientPortal() {
  const router = useRouter();
  const supabase = createClient();
  const gradientId = useId();

  const [activeTab, setActiveTab] = useState<'performance' | 'baseline' | 'capital' | 'reporting' | 'appointment'>('performance');
  const [userId, setUserId] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string>('');
  const [userRole, setUserRole] = useState<'client' | 'admin'>('client');
  const [userName, setUserName] = useState<string>('');
  const [clientType, setClientType] = useState<ClientType>('viewer');
  const [initialCapital, setInitialCapital] = useState<number>(0);
  const [investorMeta, setInvestorMeta] = useState<InvestorMeta>({ startDate: null, unitPrice: 1, afterTradeNum: 0 });
  const [approvedCapitalTxs, setApprovedCapitalTxs] = useState<ApprovedCapitalTx[]>([]);
  const [profileLoaded, setProfileLoaded] = useState<boolean>(false);
  const [pooledInvestors, setPooledInvestors] = useState<PooledInvestorBucket[]>([]);
  const [portfolioData, setPortfolioData] = useState<PortfolioData | null>(null);

  // --- Dynamic Equity Curve Filter States ---
  const [equityStartDate, setEquityStartDate] = useState<string>('');
  const [equityEndDate, setEquityEndDate] = useState<string>('');
  const [curveSliceMode, setCurveSliceMode] = useState<'all' | '7d' | '30d' | 'last10' | 'custom'>('all');
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);

  // --- Live Supabase Reports State ---
  const [reports, setReports] = useState<DistributedReport[]>([]);
  const [loadingReports, setLoadingReports] = useState<boolean>(false);
  const [reportsError, setReportsError] = useState<string>('');
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  // 1. Session Verification Gate
  useEffect(() => {
    let isMounted = true;

    async function verifySession() {
      const params = new URLSearchParams(window.location.search);
      if (params.get('auth') === 'callback') {
        sessionStorage.setItem('ql_tab_active', '1');
        window.history.replaceState({}, '', '/dashboard');
      }

      const isTabActive = sessionStorage.getItem('ql_tab_active') === '1';
      const { data: authData } = await supabase.auth.getSession();
      if (!authData.session || !isTabActive) {
        if (authData.session) {
          await supabase.auth.signOut();
        }
        router.replace('/login');
        return;
      }

      if (isMounted) {
        setUserId(authData.session.user.id);
        setUserEmail(authData.session.user.email || 'Authenticated User');
      }

      const { data: extProfile, error: extProfileErr } = await supabase
        .from('profiles')
        .select('role, name, client_type, initial_capital')
        .eq('id', authData.session.user.id)
        .single();

      let resolvedRole: string | null = extProfile?.role ?? null;
      let resolvedName: string = extProfile?.name || '';
      let resolvedClientType: ClientType = normalizeClientType(extProfile?.client_type);
      let resolvedInitialCapital: number = Number(extProfile?.initial_capital) || 0;

      if (extProfileErr) {
        const { data: baseProfile } = await supabase
          .from('profiles')
          .select('role, name')
          .eq('id', authData.session.user.id)
          .single();
        resolvedRole = baseProfile?.role ?? null;
        resolvedName = baseProfile?.name || '';
      }

      if (isMounted) {
        if (resolvedRole === 'admin') {
          setUserRole('admin');
        }
        setUserName(resolvedName);
        setClientType(resolvedClientType);
        setInitialCapital(resolvedInitialCapital);
      }
    }

    verifySession();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        router.push('/login');
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [router, supabase]);

  // 1b. Refresh Investor Profile, Approved Transactions & Admin Pooled Investors
  const fetchInvestorContext = useCallback(async () => {
    if (!userId) return;

    const { data: profData, error: profErr } = await supabase
      .from('profiles')
      .select(
        'role, name, client_type, initial_capital, investment_start_date, investment_unit_price, investment_after_trade_num'
      )
      .eq('id', userId)
      .single();

    const isAdminUser = profData?.role === 'admin';

    if (!profErr && profData) {
      if (isAdminUser) setUserRole('admin');
      if (profData.name) setUserName(profData.name);
      setClientType(normalizeClientType(profData.client_type));
      setInitialCapital(Number(profData.initial_capital) || 0);
      setInvestorMeta({
        startDate: profData.investment_start_date || null,
        unitPrice: Number(profData.investment_unit_price) || 1,
        afterTradeNum: Number(profData.investment_after_trade_num) || 0,
      });
    }
    setProfileLoaded(true);

    if (isAdminUser) {
      // Admin ("Our Capital" view): keep base strategy untouched + add active non-admin Investors
      setApprovedCapitalTxs([]);
      const { data: invProfiles, error: invProfErr } = await supabase
        .from('profiles')
        .select(
          'id, role, status, client_type, initial_capital, investment_start_date, investment_unit_price, investment_after_trade_num'
        )
        .neq('role', 'admin')
        .eq('client_type', 'investor')
        .or('status.is.null,status.neq.left');

      if (!invProfErr && Array.isArray(invProfiles) && invProfiles.length > 0) {
        const invIds = invProfiles.map((p) => p.id);
        const { data: invReqs, error: invReqErr } = await supabase
          .from('capital_requests')
          .select(
            'id, user_id, request_type, amount, replay_date, unit_price, after_trade_num, status, settled_date, settled_unit_price, settled_after_trade_num, settled_amount, created_at'
          )
          .in('user_id', invIds)
          .eq('status', 'approved')
          .order('created_at', { ascending: true });

        const reqsByUser = new Map<string, ApprovedCapitalTx[]>();
        if (!invReqErr && Array.isArray(invReqs)) {
          for (const r of invReqs as Array<ApprovedCapitalTx & { user_id: string }>) {
            const list = reqsByUser.get(r.user_id) || [];
            list.push(r);
            reqsByUser.set(r.user_id, list);
          }
        }

        const buckets: PooledInvestorBucket[] = [];
        for (const p of invProfiles) {
          const userReqs = reqsByUser.get(p.id) || [];
          if (userReqs.length > 0) {
            buckets.push({
              id: p.id,
              txs: userReqs.map((r) => ({
                request_type: r.request_type,
                amount: Number(r.settled_amount ?? r.amount) || 0,
                date: r.settled_date || r.replay_date || '',
                unit_price: Number(r.settled_unit_price ?? r.unit_price) || 1,
                after_trade_num: Number(r.settled_after_trade_num ?? r.after_trade_num ?? 0),
                created_at: r.created_at || '',
              })),
            });
          } else if (Number(p.initial_capital) > 0) {
            buckets.push({
              id: p.id,
              txs: [
                {
                  request_type: 'deposit',
                  amount: Number(p.initial_capital),
                  date: p.investment_start_date || '',
                  unit_price: Number(p.investment_unit_price) > 0 ? Number(p.investment_unit_price) : 1,
                  after_trade_num: Number(p.investment_after_trade_num) || 0,
                  created_at: '',
                },
              ],
            });
          }
        }
        setPooledInvestors(buckets);
      } else {
        setPooledInvestors([]);
      }
      return;
    }

    // Non-admin client: only load their own approved ledger rows
    setPooledInvestors([]);
    const { data: reqData, error: reqErr } = await supabase
      .from('capital_requests')
      .select(
        'id, request_type, amount, replay_date, unit_price, after_trade_num, status, settled_date, settled_unit_price, settled_after_trade_num, settled_amount, effective_date, created_at'
      )
      .eq('user_id', userId)
      .eq('status', 'approved')
      .order('created_at', { ascending: true });

    if (!reqErr && Array.isArray(reqData)) {
      setApprovedCapitalTxs(reqData as ApprovedCapitalTx[]);
    }
  }, [supabase, userId]);

  useEffect(() => {
    if (userId) {
      fetchInvestorContext();
    }
  }, [userId, activeTab, fetchInvestorContext]);

  // 2. Fetch Assigned Reports from Supabase
  const fetchAssignedReports = useCallback(async () => {
    if (!userId) return;
    setLoadingReports(true);
    setReportsError('');

    const { data, error } = await supabase
      .from('reports')
      .select('id, title, file_path, file_size, status, created_at, report_scope, recipient_id')
      .or(`recipient_id.eq.${userId},report_scope.eq.capital`)
      .order('created_at', { ascending: false });

    if (error) {
      setReportsError(error.message);
    } else {
      setReports(data || []);
    }
    setLoadingReports(false);
  }, [supabase, userId]);

  useEffect(() => {
    if (userId) {
      fetchAssignedReports();
    }
  }, [userId, activeTab, fetchAssignedReports]);

  // Open or Download PDF & Mark as Viewed in Supabase
  const handleReportAccess = async (report: DistributedReport, downloadMode: boolean) => {
    setBusyReportId(report.id);
    setReportsError('');

    const cleanFileName = `${report.title.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
    const { data, error } = await supabase.storage
      .from('reports')
      .createSignedUrl(
        report.file_path,
        60,
        downloadMode ? { download: cleanFileName } : undefined
      );

    if (error || !data?.signedUrl) {
      setReportsError(`Unable to access PDF: ${error?.message || 'Signed URL error'}`);
      setBusyReportId(null);
      return;
    }

    if (downloadMode) {
      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.download = cleanFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    }

    if (report.status !== 'Viewed' && report.report_scope !== 'capital' && report.recipient_id === userId) {
      const { error: updateError } = await supabase
        .from('reports')
        .update({ status: 'Viewed' })
        .eq('id', report.id);

      if (!updateError) {
        setReports((prev) =>
          prev.map((item) => (item.id === report.id ? { ...item, status: 'Viewed' } : item))
        );
      }
    }

    setBusyReportId(null);
  };

  // 3. Dual Telemetry Polling (FastAPI localhost:8000)
  useEffect(() => {
    const backendUrl = (typeof window !== 'undefined' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) ? 'https://api.quantlensai.com' : (process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000');

    async function pollTelemetry() {
      if (typeof window !== 'undefined' && window.location.protocol === 'https:' && backendUrl.startsWith('http://')) return;
      try {
        const portRes = await fetch(`${backendUrl}/api/portfolio/current`, { cache: 'no-store' });

        if (portRes.ok) {
          const portJson = await portRes.json();
          if (portJson?.data) setPortfolioData(portJson.data);
        }

      } catch {
        // Silent retry on next polling interval
      }
    }

    pollTelemetry();
    const poller = setInterval(pollTelemetry, 1500);
    return () => clearInterval(poller);
  }, []);

  const handleSignOut = async () => {
    sessionStorage.removeItem('ql_tab_active');
    await supabase.auth.signOut();
    router.push('/login');
  };

  // Left Sidebar Navigation Items — tabs depend on the person's role:
  // Visitor: Dashboard, Reporting, Book a Meeting.
  // First-Time Investor: same + Baseline Principal Investment.
  // Investor: Dashboard, Reporting, Book a Meeting, Add Investment or Withdrawal.
  // Admin: Dashboard, Reporting, Book a Meeting, Add Investment or Withdrawal (pooled view).
  const isAdminUser = userRole === 'admin';
  const showBaselineTab = !isAdminUser && clientType === 'first_time_investor';
  const showCapitalTab = isAdminUser || clientType === 'investor';

  // If the role changed and the open tab is no longer allowed, show Dashboard.
  const effectiveActiveTab =
    profileLoaded &&
    ((activeTab === 'baseline' && !showBaselineTab) ||
      (activeTab === 'capital' && !showCapitalTab))
      ? 'performance'
      : activeTab;

  const allNavItems: SidebarItem[] = [
    {
      id: 'performance',
      label: 'Dashboard',
      active: effectiveActiveTab === 'performance',
      onClick: () => setActiveTab('performance'),
      icon: (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
        </svg>
      ),
    },
    {
      id: 'reporting',
      label: 'Reporting',
      active: effectiveActiveTab === 'reporting',
      onClick: () => setActiveTab('reporting'),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
    {
      id: 'appointment',
      label: 'Book a Meeting',
      active: effectiveActiveTab === 'appointment',
      onClick: () => setActiveTab('appointment'),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      ),
    },
    ...(showBaselineTab
      ? [
          {
            id: 'baseline',
            label: 'Baseline Principal Investment',
            active: effectiveActiveTab === 'baseline',
            onClick: () => setActiveTab('baseline' as const),
            icon: (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
          } as SidebarItem,
        ]
      : []),
    ...(showCapitalTab
      ? [
          {
            id: 'capital',
            label: 'Add Investment or Withdrawal',
            active: effectiveActiveTab === 'capital',
            onClick: () => setActiveTab('capital' as const),
            icon: (
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            ),
          } as SidebarItem,
        ]
      : []),
  ];
  const clientNavItems = allNavItems;

  const clientBottomItems: SidebarItem[] = [
    {
      id: 'landing',
      label: 'Public Website',
      href: '/',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    },
  ];

  // --- Performance Data & Dynamic Equity Curve Calculations ---
  const pKpis = portfolioData?.kpis;
  const rollingTrades = useMemo(() => portfolioData?.rolling_trades || [], [portfolioData]);
  const rawCurve = useMemo(() => portfolioData?.equity_curve || [], [portfolioData]);

  // --- Personal Investor Isolation & Admin Pooled "Our Capital + Investors" View ---
  const portfolioView = useMemo(() => {
    const basePrincipal = pKpis?.invested_capital_num || 100000;

    // 1. Non-admin active Investor -> ONLY their own capital and performance
    if (profileLoaded && userRole !== 'admin' && clientType === 'investor') {
      const txList: PooledInvestorBucket['txs'] =
        approvedCapitalTxs.length > 0
          ? approvedCapitalTxs.map((r) => ({
              request_type: r.request_type,
              amount: Number(r.settled_amount ?? r.amount) || 0,
              date: r.settled_date || r.replay_date || '',
              unit_price: Number(r.settled_unit_price ?? r.unit_price) || 1,
              after_trade_num: Number(r.settled_after_trade_num ?? r.after_trade_num ?? 0),
              created_at: r.created_at || '',
            }))
          : initialCapital > 0
          ? [
              {
                request_type: 'deposit',
                amount: initialCapital,
                date: investorMeta.startDate || '',
                unit_price: investorMeta.unitPrice > 0 ? investorMeta.unitPrice : 1,
                after_trade_num: investorMeta.afterTradeNum || 0,
                created_at: '',
              },
            ]
          : [];

      const res = buildInvestorSeries(basePrincipal, rawCurve, txList);
      if (res) {
        const kpis: PortfolioKPIs = {
          invested_capital: fmtKpiUsd(res.netInvested, false),
          invested_capital_num: res.netInvested,
          current_balance: fmtKpiUsd(res.endBalance, false),
          current_balance_exact: `$${res.endBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          current_balance_num: res.endBalance,
          net_realized_pnl: fmtKpiUsd(res.netRealizedPnl, true),
          net_realized_pnl_exact: `${res.netRealizedPnl >= 0 ? '+' : '-'}$${Math.abs(res.netRealizedPnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          net_realized_pnl_num: res.netRealizedPnl,
          total_roi_pct: `${res.totalRoiNum >= 0 ? '+' : ''}${res.totalRoiNum.toFixed(2)}%`,
          total_roi_num: res.totalRoiNum,
        };
        return {
          mode: 'personal' as const,
          kpis,
          curve: res.curveOut,
          baselineVal: res.netInvested || 1000,
          subtitle: 'Your own capital performance (only your money).',
        };
      }
    }

    // 2. Admin ("Our Capital" view) -> Keep base capital intact + automatically add active Investors
    if (userRole === 'admin' && pooledInvestors.length > 0) {
      const invResults = pooledInvestors
        .map((inv) => buildInvestorSeries(basePrincipal, rawCurve, inv.txs))
        .filter((r): r is NonNullable<typeof r> => r !== null);

      if (invResults.length > 0) {
        const totalInvNet = Math.round(invResults.reduce((s, r) => s + r.netInvested, 0) * 100) / 100;
        const totalInvEnd = Math.round(invResults.reduce((s, r) => s + r.endBalance, 0) * 100) / 100;
        const totalInvPnl = Math.round(invResults.reduce((s, r) => s + r.netRealizedPnl, 0) * 100) / 100;

        const houseEnd =
          rawCurve.length > 0
            ? rawCurve[rawCurve.length - 1].balance
            : pKpis?.current_balance_num || basePrincipal;
        const housePnl = houseEnd - basePrincipal;

        const pooledInvested = Math.round((basePrincipal + totalInvNet) * 100) / 100;
        const pooledEnd = Math.round((houseEnd + totalInvEnd) * 100) / 100;
        const pooledPnl = Math.round((housePnl + totalInvPnl) * 100) / 100;
        const pooledRoi = pooledInvested > 0 ? Math.round((pooledPnl / pooledInvested) * 10000) / 100 : 0;

        const pooledCurve: EquityPoint[] = rawCurve.map((pt, i) => {
          let addBal = 0;
          let addPnl = 0;
          for (const r of invResults) {
            const entry = r.curveByIdx.get(i);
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

        const kpis: PortfolioKPIs = {
          invested_capital: fmtKpiUsd(pooledInvested, false),
          invested_capital_num: pooledInvested,
          current_balance: fmtKpiUsd(pooledEnd, false),
          current_balance_exact: `$${pooledEnd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          current_balance_num: pooledEnd,
          net_realized_pnl: fmtKpiUsd(pooledPnl, true),
          net_realized_pnl_exact: `${pooledPnl >= 0 ? '+' : '-'}$${Math.abs(pooledPnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          net_realized_pnl_num: pooledPnl,
          total_roi_pct: `${pooledRoi >= 0 ? '+' : ''}${pooledRoi.toFixed(2)}%`,
          total_roi_num: pooledRoi,
        };

        return {
          mode: 'pooled' as const,
          kpis,
          curve: pooledCurve,
          baselineVal: pooledInvested,
          subtitle: `Our Capital (${fmtKpiUsd(basePrincipal)}) + Investors (${fmtKpiUsd(totalInvNet)})`,
        };
      }
    }

    // 3. Default (Visitor / First-Time Investor, or Admin with 0 active investors) -> fund-level view
    // Fund deployment starts 1 Jan 2027. For Visitor / First-Time Investor,
    // never show pre-deployment demo/replay points (e.g. a 2018 curve date):
    // only points on/after deployment count, and before any live point exists
    // show the honest start state ($100,000 base, 0%). Admin keeps the raw
    // benchmark view; investor own-capital and admin pooled views are above.
    if (userRole !== 'admin') {
      const DEPLOYMENT_DATE = '2027-01-01';
      const liveCurve = rawCurve.filter(
        (pt) => normalizeDateStr(pt.date || pt.label) >= DEPLOYMENT_DATE
      );
      const startPoint: EquityPoint = {
        trade_num: 0,
        label: DEPLOYMENT_DATE,
        date: DEPLOYMENT_DATE,
        balance: basePrincipal,
        pnl: 0,
        roi_pct: 0,
      };
      const curve =
        liveCurve.length === 0
          ? [startPoint]
          : normalizeDateStr(liveCurve[0].date || liveCurve[0].label) > DEPLOYMENT_DATE
          ? [startPoint, ...liveCurve]
          : liveCurve;
      const endBalance =
        liveCurve.length > 0 ? liveCurve[liveCurve.length - 1].balance : basePrincipal;
      const pnl = Math.round((endBalance - basePrincipal) * 100) / 100;
      const roi = basePrincipal > 0 ? Math.round((pnl / basePrincipal) * 10000) / 100 : 0;
      const kpis: PortfolioKPIs = {
        invested_capital: fmtKpiUsd(basePrincipal, false),
        invested_capital_num: basePrincipal,
        current_balance: fmtKpiUsd(endBalance, false),
        current_balance_exact: `$${endBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        current_balance_num: endBalance,
        net_realized_pnl: fmtKpiUsd(pnl, true),
        net_realized_pnl_exact: `${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        net_realized_pnl_num: pnl,
        total_roi_pct: `${roi >= 0 ? '+' : ''}${roi.toFixed(2)}%`,
        total_roi_num: roi,
      };
      return {
        mode: 'benchmark' as const,
        kpis,
        curve,
        baselineVal: basePrincipal,
        subtitle:
          liveCurve.length === 0
            ? 'Fund deployment starts 1 Jan 2027.'
            : 'Fund performance (whole fund) since 1 Jan 2027 deployment.',
      };
    }
    return {
      mode: 'benchmark' as const,
      kpis: pKpis,
      curve: rawCurve,
      baselineVal: basePrincipal,
      subtitle: 'Fund performance (whole fund) since 1 Jan 2027 deployment.',
    };
  }, [
    profileLoaded,
    userRole,
    clientType,
    approvedCapitalTxs,
    initialCapital,
    investorMeta,
    pooledInvestors,
    rawCurve,
    pKpis,
  ]);

  const displayKpis = portfolioView.kpis;
  const displayCurve = portfolioView.curve;
  const displayBaselineVal = portfolioView.baselineVal;

  // Available date bounds from equity curve
  const availableCurveDates = useMemo(() => {
    const dates = displayCurve.map((pt) => normalizeDateStr(pt.date || pt.label)).filter(Boolean);
    return {
      min: dates[0] || '',
      max: dates[dates.length - 1] || '',
    };
  }, [displayCurve]);

  const applyCurvePreset = (preset: 'all' | '7d' | '30d' | 'last10') => {
    setCurveSliceMode(preset);
    setHoveredPointIdx(null);

    if (preset === 'all' || preset === 'last10') {
      setEquityStartDate('');
      setEquityEndDate('');
      return;
    }

    if (availableCurveDates.max) {
      const endObj = new Date(`${availableCurveDates.max}T00:00:00Z`);
      const daysBack = preset === '7d' ? 7 : 30;
      const startObj = new Date(endObj.getTime() - daysBack * 24 * 60 * 60 * 1000);
      setEquityStartDate(startObj.toISOString().slice(0, 10));
      setEquityEndDate(availableCurveDates.max);
    }
  };

  // Filtered equity points based on custom date range or preset
  const filteredCurve = useMemo(() => {
    if (displayCurve.length === 0) return [];
    if (curveSliceMode === 'last10') {
      return displayCurve.slice(-10);
    }
    return displayCurve.filter((pt) => {
      const ptDate = normalizeDateStr(pt.date || pt.label);
      if (!ptDate) return true;
      if (equityStartDate && ptDate < equityStartDate) return false;
      if (equityEndDate && ptDate > equityEndDate) return false;
      return true;
    });
  }, [displayCurve, curveSliceMode, equityStartDate, equityEndDate]);

  // Dynamic Y-Axis Bounds & Coordinate Mapper
  const chartGeometry = useMemo(() => {
    const baselineVal = displayBaselineVal;
    if (filteredCurve.length === 0) {
      return {
        yMin: baselineVal * 0.98,
        yMax: baselineVal * 1.05,
        yTicks: [baselineVal * 1.05, baselineVal * 1.025, baselineVal, baselineVal * 0.98],
        baselineY: SVG_TOP + SVG_HEIGHT * 0.7,
        points: [] as Array<{
          x: number;
          y: number;
          pt: EquityPoint;
          isoDate: string;
        }>,
        curvePathD: '',
        areaPolygonPoints: '',
        xTicks: [] as Array<{ x: number; label: string }>,
      };
    }

    const balances = filteredCurve.map((p) => p.balance);
    const rawMin = Math.min(...balances);
    const rawMax = Math.max(...balances);
    const spread = Math.max(rawMax - rawMin, baselineVal * 0.005);
    const yMin = Math.max(0, rawMin - spread * 0.18);
    const yMax = rawMax + spread * 0.18;

    const mapY = (val: number) => {
      const norm = (val - yMin) / Math.max(0.01, yMax - yMin);
      return Math.round((SVG_TOP + SVG_HEIGHT - norm * SVG_HEIGHT) * 10) / 10;
    };

    const count = filteredCurve.length;
    const mappedPoints = filteredCurve.map((pt, idx) => {
      const x =
        count === 1
          ? SVG_LEFT + SVG_WIDTH / 2
          : Math.round((SVG_LEFT + (idx / (count - 1)) * SVG_WIDTH) * 10) / 10;
      const y = mapY(pt.balance);
      return {
        x,
        y,
        pt,
        isoDate: normalizeDateStr(pt.date || pt.label),
      };
    });

    let pathD = '';
    let polyPoints = '';
    if (mappedPoints.length > 0) {
      pathD = mappedPoints
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p.y}`)
        .join(' ');
      const firstX = mappedPoints[0].x;
      const lastX = mappedPoints[mappedPoints.length - 1].x;
      const bottomY = SVG_TOP + SVG_HEIGHT;
      polyPoints = `${firstX},${bottomY} ${mappedPoints.map((p) => `${p.x},${p.y}`).join(' ')} ${lastX},${bottomY}`;
    }

    const yTicks = [0, 1, 2, 3].map((step) => yMax - ((yMax - yMin) * step) / 3);
    const baselineY = baselineVal >= yMin && baselineVal <= yMax ? mapY(baselineVal) : null;

    // Generate up to 6 evenly spaced X-axis date ticks
    const tickCount = Math.min(6, mappedPoints.length);
    const xTicks: Array<{ x: number; label: string }> = [];
    if (tickCount === 1) {
      xTicks.push({
        x: mappedPoints[0].x,
        label: formatShortDate(mappedPoints[0].isoDate) || mappedPoints[0].pt.label || 'Point 1',
      });
    } else if (tickCount > 1) {
      for (let i = 0; i < tickCount; i++) {
        const ptIndex = Math.round((i * (mappedPoints.length - 1)) / (tickCount - 1));
        const target = mappedPoints[ptIndex];
        xTicks.push({
          x: target.x,
          label: formatShortDate(target.isoDate) || target.pt.label || `#${target.pt.trade_num}`,
        });
      }
    }

    return {
      yMin,
      yMax,
      yTicks,
      baselineY,
      points: mappedPoints,
      curvePathD: pathD,
      areaPolygonPoints: polyPoints,
      xTicks,
    };
  }, [filteredCurve, displayBaselineVal]);

  // Period performance summary for the selected date range
  const periodSummary = useMemo(() => {
    if (filteredCurve.length === 0) return null;
    const startPt = filteredCurve[0];
    const endPt = filteredCurve[filteredCurve.length - 1];
    const delta = endPt.balance - startPt.balance;
    const pct = startPt.balance > 0 ? (delta / startPt.balance) * 100 : 0;
    return {
      startBalance: startPt.balance,
      endBalance: endPt.balance,
      delta,
      pct,
      pointCount: filteredCurve.length,
    };
  }, [filteredCurve]);

  const activeInspectedPoint =
    hoveredPointIdx !== null && chartGeometry.points[hoveredPointIdx]
      ? chartGeometry.points[hoveredPointIdx]
      : chartGeometry.points[chartGeometry.points.length - 1] || null;


  const activeTitle =
    effectiveActiveTab === 'performance'
      ? 'Dashboard'
      : effectiveActiveTab === 'baseline'
      ? 'Baseline Principal Investment'
      : effectiveActiveTab === 'capital'
      ? 'Add Investment or Withdrawal'
      : effectiveActiveTab === 'reporting'
      ? 'Reporting'
      : 'Book a Meeting';

  const isOwnCapitalView = userRole !== 'admin' && clientType === 'investor';

  // Privacy: Investor sees only own tier sheets; Visitor / First-Time
  // Investor sees only fund tier sheets; Admin sees what was fetched.
  const visibleReports =
    userRole === 'admin'
      ? reports
      : isOwnCapitalView
      ? reports.filter((r) => r.recipient_id === userId)
      : reports.filter((r) => r.report_scope === 'capital');

  const formatPublishedDate = (isoDate: string) =>
    new Date(isoDate).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  return (
    <ConsoleShell
      navItems={clientNavItems}
      bottomItems={clientBottomItems}
      brandTitle="QuantLens"
      brandAccent="AI"
      brandSubtitle="Client Portal"
      userEmail={userEmail}
      headerBgClass="bg-[#080E1A]"
      accentBorderClass="border-[#10D692]"
      viewSwitchHref={userRole === 'admin' ? '/admin/management' : undefined}
      viewSwitchLabel={userRole === 'admin' ? 'Admin View' : undefined}
      onSignOut={handleSignOut}
    >
      <div className="space-y-6">
        {/* Breadcrumb & Section Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">Client Portal / {activeTitle}</div>
            <h1 className="mt-1 text-3xl font-semibold text-[#0F766E] tracking-tight">
              {activeTitle}
            </h1>
          </div>

          {effectiveActiveTab === 'reporting' && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={fetchAssignedReports}
                disabled={loadingReports}
                className="inline-flex items-center gap-2 rounded border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-700 shadow-sm transition disabled:opacity-50"
              >
                {loadingReports ? 'Syncing...' : 'Refresh Reports'}
              </button>
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* VIEW 1: PERFORMANCE DASHBOARD (MODULE 01)                                 */}
        {/* ========================================================================= */}
        {effectiveActiveTab === 'performance' && (
          <div className="space-y-6">
            {/* Top Capital Governance Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#6366F1] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Invested Capital</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {displayKpis?.invested_capital || '$100,000'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">{portfolioView.subtitle}</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#0284C7] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Current Balance</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {displayKpis?.current_balance || '$100,000'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Live compounded equity updated at every trade exit.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#10B981] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Net Realized PnL</span>
                  <div className={`text-3xl font-extrabold tracking-tight mt-1.5 mb-1.5 font-mono ${(displayKpis?.net_realized_pnl_num || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                    {displayKpis?.net_realized_pnl || '+$0'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Cumulative realized net profit on principal.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#F43F5E] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total ROI Percentage</span>
                  <div className={`text-3xl font-extrabold tracking-tight mt-1.5 mb-1.5 font-mono ${(displayKpis?.total_roi_num || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                    {displayKpis?.total_roi_pct || '+0.00%'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Compounded percentage return on capital.</p>
              </div>
            </div>

            {/* ===================================================================== */}
            {/* DYNAMIC INTERACTIVE EQUITY PROGRESSION CURVE (CUSTOM DATE RANGE)      */}
            {/* ===================================================================== */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 space-y-5">
              {/* Header + Custom Date Range Picker Bar */}
              <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Dynamic Equity Progression Curve (Custom Date Range)
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Select a custom date window to inspect compounded balance growth, drawdown recovery, and trade exits.
                  </p>
                </div>

                {/* Custom Date Range & Quick Presets */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
                    <label htmlFor="equity-start-date" className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      From
                    </label>
                    <input
                      id="equity-start-date"
                      type="date"
                      value={equityStartDate}
                      min={availableCurveDates.min || undefined}
                      max={equityEndDate || availableCurveDates.max || undefined}
                      onChange={(e) => {
                        setEquityStartDate(e.target.value);
                        setCurveSliceMode('custom');
                        setHoveredPointIdx(null);
                      }}
                      className="bg-transparent text-xs font-mono font-semibold text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5">
                    <label htmlFor="equity-end-date" className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      To
                    </label>
                    <input
                      id="equity-end-date"
                      type="date"
                      value={equityEndDate}
                      min={equityStartDate || availableCurveDates.min || undefined}
                      max={availableCurveDates.max || undefined}
                      onChange={(e) => {
                        setEquityEndDate(e.target.value);
                        setCurveSliceMode('custom');
                        setHoveredPointIdx(null);
                      }}
                      className="bg-transparent text-xs font-mono font-semibold text-slate-800 focus:outline-none"
                    />
                  </div>

                  {/* Quick Range Pills */}
                  <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => applyCurvePreset('all')}
                      className={`px-2.5 py-1 rounded transition ${
                        curveSliceMode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCurvePreset('7d')}
                      className={`px-2.5 py-1 rounded transition ${
                        curveSliceMode === '7d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      7D
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCurvePreset('30d')}
                      className={`px-2.5 py-1 rounded transition ${
                        curveSliceMode === '30d' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      30D
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCurvePreset('last10')}
                      className={`px-2.5 py-1 rounded transition ${
                        curveSliceMode === 'last10' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Last 10
                    </button>
                  </div>
                </div>
              </div>

              {/* Selected Period Telemetry & Active Point Readout Strip */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-lg bg-slate-50/90 border border-slate-200/80 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" />
                    <span className="font-medium text-slate-600">Equity Curve</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
                    <span className="font-medium text-slate-600">Positive Exit</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F43F5E]" />
                    <span className="font-medium text-slate-600">Drawdown Exit</span>
                  </div>
                  {periodSummary && (
                    <span className="font-mono text-[11px] text-slate-600 border-l border-slate-300 pl-3">
                      Window Change:{' '}
                      <strong className={periodSummary.delta >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                        {periodSummary.delta >= 0 ? '+' : '-'}$
                        {Math.abs(periodSummary.delta).toLocaleString('en-US', { maximumFractionDigits: 2 })} (
                        {periodSummary.pct >= 0 ? '+' : ''}
                        {periodSummary.pct.toFixed(2)}%)
                      </strong>
                    </span>
                  )}
                </div>

                {/* Live Inspected Node Telemetry */}
                {activeInspectedPoint && (
                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] bg-white px-3 py-1 rounded border border-slate-200 shadow-2xs">
                    <span className="text-slate-500">
                      Date: <strong className="text-slate-900">{activeInspectedPoint.isoDate || activeInspectedPoint.pt.label}</strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-500">
                      Balance:{' '}
                      <strong className="text-[#0284C7]">
                        ${activeInspectedPoint.pt.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-500">
                      Trade PnL:{' '}
                      <strong className={activeInspectedPoint.pt.pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                        {activeInspectedPoint.pt.pnl >= 0 ? '+' : '-'}$
                        {Math.abs(activeInspectedPoint.pt.pnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Dynamic Auto-Scaling SVG Chart */}
              {chartGeometry.points.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/50 py-14 px-4 text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    No equity curve data points found for the selected date range.
                  </p>
                  {availableCurveDates.min && availableCurveDates.max && (
                    <p className="mt-1 text-xs font-mono text-slate-500">
                      Available simulation window: {availableCurveDates.min} to {availableCurveDates.max}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => applyCurvePreset('all')}
                    className="mt-4 rounded-md bg-[#0F766E] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#0D9488] transition"
                  >
                    Reset Date Range
                  </button>
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox="0 0 900 275"
                    className="w-full h-auto min-w-[700px] select-none"
                    xmlns="http://www.w3.org/2000/svg"
                    onMouseLeave={() => setHoveredPointIdx(null)}
                  >
                    <defs>
                      <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0284C7" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#0284C7" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {/* Dynamic Horizontal Y-Axis Gridlines */}
                    {chartGeometry.yTicks.map((tickVal, i) => {
                      const yPos = SVG_TOP + (i / (chartGeometry.yTicks.length - 1)) * SVG_HEIGHT;
                      return (
                        <g key={i}>
                          <line x1={SVG_LEFT} y1={yPos} x2={SVG_LEFT + SVG_WIDTH} y2={yPos} stroke="#F1F5F9" strokeWidth="1.5" />
                          <text x="12" y={yPos + 4} fill="#64748B" fontSize="11" fontWeight="600" fontFamily="monospace">
                            {Math.abs(tickVal) >= 10000 ? formatCompactCurrency(tickVal) : '$' + Math.round(tickVal).toLocaleString('en-US')}
                          </text>
                        </g>
                      );
                    })}

                    {/* Principal Baseline Reference Line (when inside Y range) */}
                    {chartGeometry.baselineY !== null && (
                      <line
                        x1={SVG_LEFT}
                        y1={chartGeometry.baselineY}
                        x2={SVG_LEFT + SVG_WIDTH}
                        y2={chartGeometry.baselineY}
                        stroke="#94A3B8"
                        strokeDasharray="5,5"
                        strokeWidth="1.5"
                      />
                    )}

                    {/* Area Under Curve + Line */}
                    {chartGeometry.points.length > 1 && (
                      <>
                        <polygon points={chartGeometry.areaPolygonPoints} fill={`url(#${gradientId})`} />
                        <path
                          d={chartGeometry.curvePathD}
                          fill="none"
                          stroke="#0284C7"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </>
                    )}

                    {/* Hover Vertical Guide Line */}
                    {hoveredPointIdx !== null && chartGeometry.points[hoveredPointIdx] && (
                      <line
                        x1={chartGeometry.points[hoveredPointIdx].x}
                        y1={SVG_TOP}
                        x2={chartGeometry.points[hoveredPointIdx].x}
                        y2={SVG_TOP + SVG_HEIGHT}
                        stroke="#0284C7"
                        strokeDasharray="3,3"
                        strokeWidth="1.5"
                      />
                    )}

                    {/* Interactive Data Nodes */}
                    {chartGeometry.points.map((item, idx) => {
                      const isLatest = idx === chartGeometry.points.length - 1;
                      const isHovered = idx === hoveredPointIdx;
                      const markerStep = Math.max(1, Math.ceil(chartGeometry.points.length / 120));
                      if (!isLatest && !isHovered && chartGeometry.points.length > 120 && idx % markerStep !== 0) return null;
                      const dotColor = isLatest ? '#10B981' : item.pt.pnl < 0 ? '#F43F5E' : '#0284C7';
                      return (
                        <g
                          key={idx}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredPointIdx(idx)}
                        >
                          <circle
                            cx={item.x}
                            cy={item.y}
                            r={isHovered ? 7 : isLatest ? 5.5 : 4}
                            fill={dotColor}
                            stroke="#FFFFFF"
                            strokeWidth="2"
                          />
                          {/* Larger invisible hover target for effortless cursor tracking */}
                          <circle cx={item.x} cy={item.y} r="14" fill="transparent" />
                        </g>
                      );
                    })}

                    {/* Dynamic X-Axis Date Labels */}
                    {chartGeometry.xTicks.map((tick, idx) => (
                      <text
                        key={idx}
                        x={tick.x}
                        y="256"
                        textAnchor={idx === 0 ? 'start' : idx === chartGeometry.xTicks.length - 1 ? 'end' : 'middle'}
                        fill={idx === chartGeometry.xTicks.length - 1 ? '#0284C7' : '#64748B'}
                        fontSize="11"
                        fontWeight={idx === chartGeometry.xTicks.length - 1 ? '700' : '600'}
                        fontFamily="monospace"
                      >
                        {tick.label}
                      </text>
                    ))}
                  </svg>
                </div>
              )}
            </div>

            {/* Unified Replay-Synced Closed Trades Ledger (Latest 10 + Period Filter + Full CSV Export) */}
            <TradeHistoryFilter
              replayDate={
                portfolioView.mode === 'benchmark' && userRole !== 'admin'
                  ? null
                  : (portfolioData as unknown as { date?: string } | null)?.date || null
              }
              totalReplayTrades={
                portfolioView.mode === 'benchmark' && userRole !== 'admin'
                  ? rollingTrades.filter(
                      (tr) => normalizeDateStr(tr.timestamp) >= '2027-01-01'
                    ).length
                  : (portfolioData as unknown as { total_closed_trades_count?: number } | null)
                      ?.total_closed_trades_count ?? 0
              }
              rollingTrades={
                portfolioView.mode === 'benchmark' && userRole !== 'admin'
                  ? rollingTrades.filter(
                      (tr) => normalizeDateStr(tr.timestamp) >= '2027-01-01'
                    )
                  : rollingTrades
              }
            />
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW: BASELINE PRINCIPAL INVESTMENT (FIRST-TIME INVESTOR ONLY)            */}
        {/* ========================================================================= */}
        {effectiveActiveTab === 'baseline' && showBaselineTab && (
          <BaselinePrincipalTab
            userId={userId}
            userEmail={userEmail}
            userName={userName}
            unitPrice={
              pKpis && pKpis.invested_capital_num > 0
                ? pKpis.current_balance_num / pKpis.invested_capital_num
                : 1
            }
            latestTradeNum={Number(
              (rawCurve[rawCurve.length - 1] as unknown as { trade_num?: number } | undefined)
                ?.trade_num ?? 0
            )}
            onCapitalUpdated={fetchInvestorContext}
          />
        )}

        {/* ========================================================================= */}
        {/* VIEW: ADD INVESTMENT OR WITHDRAWAL (INVESTOR / ADMIN)                     */}
        {/* ========================================================================= */}
        {effectiveActiveTab === 'capital' && showCapitalTab && (
          <WithdrawInvestTab
            userId={userId}
            userEmail={userEmail}
            replayDate={(portfolioData as unknown as { date?: string } | null)?.date || null}
            replayDisplayDate={(portfolioData as unknown as { display_date?: string } | null)?.display_date || null}
            strategyStartDate={(rawCurve[0] as unknown as { date?: string } | undefined)?.date || null}
            basePrincipal={pKpis?.invested_capital_num || 100000}
            strategyBalance={(pKpis as unknown as { current_balance_num?: number } | undefined)?.current_balance_num ?? (pKpis?.invested_capital_num || 100000)}
            equityCurve={rawCurve as unknown as CapitalEquityPoint[]}
            isSynced={Boolean(portfolioData)}
            userRole={userRole}
            clientType={clientType}
            initialCapital={initialCapital}
            investorStartDate={investorMeta.startDate}
            investorUnitPrice={investorMeta.unitPrice}
            investorAfterTradeNum={investorMeta.afterTradeNum}
            onCapitalUpdated={fetchInvestorContext}
          />
        )}

        {/* ========================================================================= */}
        {/* VIEW 3: REPORTING (MODULE 03 - CONNECTED TO SUPABASE)                     */}
        {/* ========================================================================= */}
        {effectiveActiveTab === 'reporting' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                {isOwnCapitalView ? 'Your Tier Sheets (Your Capital)' : 'Fund Tier Sheets'}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {isOwnCapitalView
                  ? 'Quarterly tier sheets made on your own capital, with all metrics on your capital. A quarter report appears after that quarter is complete (for example Q1 Jan-Mar appears in April).'
                  : 'Fund quarterly tier sheets for each completed quarter (for example Q1 Jan-Mar appears in April, Q2 Apr-Jun appears in July). Fund-level numbers only.'}
              </p>
            </div>

            <QuarterlyTearsheet
              ownCapital={isOwnCapitalView}
              capitalTxs={approvedCapitalTxs.map((t) => ({
                request_type: t.request_type,
                amount: Number(t.settled_amount ?? t.amount) || 0,
                date: t.effective_date || t.settled_date || t.replay_date || '',
              }))}
              initialCapital={initialCapital}
              investmentStartDate={investorMeta.startDate}
            />

            {reportsError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {reportsError}
              </div>
            )}

            {loadingReports ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
                Loading your assigned reports from Supabase...
              </div>
            ) : visibleReports.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
                {isOwnCapitalView
                  ? 'No tier sheets for your account yet. Your first quarterly report will appear after the quarter is complete.'
                  : 'First quarterly report will be available after Q1 2027 (Jan-Mar) ends.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {visibleReports.map((report) => {
                  const isBusy = busyReportId === report.id;
                  const isNew = report.status !== 'Viewed';

                  return (
                    <div
                      key={report.id}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-slate-900">{report.title}</h3>{report.report_scope === 'capital' && (<span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0F766E] border border-teal-200">Our Capital</span>)}</div>
                          <p className="text-xs font-mono text-slate-500 mt-1">
                            Published: {formatPublishedDate(report.created_at)}
                          </p>
                        </div>
                        {isNew ? (
                          <span className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-600 border border-emerald-200">
                            New Release
                          </span>
                        ) : (
                          <span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 border border-slate-200">
                            Viewed
                          </span>
                        )}
                      </div>

                      <div className="mt-6 grid grid-cols-3 gap-4 rounded-lg border border-slate-100 bg-slate-50 p-4">
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Format</p>
                          <p className="mt-1 text-lg font-bold text-slate-900">PDF</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">File Size</p>
                          <p className="mt-1 text-lg font-bold text-slate-900">{report.file_size}</p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Status</p>
                          <p className="mt-1 text-lg font-bold text-slate-900">{report.status}</p>
                        </div>
                      </div>

                      <div className="mt-6 flex gap-3 pt-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReportAccess(report, false)}
                          className="flex-1 rounded-md bg-[#10D692] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#1AD1D7] shadow-sm disabled:opacity-50"
                        >
                          {isBusy ? 'Opening...' : 'View Report'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReportAccess(report, true)}
                          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                        >
                          Download PDF
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW: BOOK A MEETING                                                      */}
        {/* ========================================================================= */}
        {effectiveActiveTab === 'appointment' && (
          <AppointmentTab
            userId={userId}
            userEmail={userEmail}
            userName={userName}
            clientType={clientType}
            initialCapital={initialCapital}
            replayDate={(portfolioData as unknown as { date?: string } | null)?.date || null}
            strategyBalance={(pKpis as unknown as { current_balance_num?: number } | undefined)?.current_balance_num ?? (pKpis?.invested_capital_num || 100000)}
            basePrincipal={pKpis?.invested_capital_num || 100000}
            latestTradeNum={Number((rawCurve[rawCurve.length - 1] as unknown as { trade_num?: number } | undefined)?.trade_num ?? 0)}
          />
        )}
      </div>
    </ConsoleShell>
  );
}