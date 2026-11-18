'use client';

import { useCallback, useEffect, useState, useId, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabaseClient';
import ConsoleShell, { SidebarItem } from '@/components/ConsoleShell';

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

// --- Types: Module 02 Risk Telemetry ---
interface RiskKPIs {
  gross_exposure_pct: string;
  gross_dollar: string;
  net_directional_bias_pct: string;
  leverage_multiple: string;
  var_display: string;
  var_95_dollar: string;
  var_99_dollar: string;
  var_subtext: string;
}

interface StressScenario {
  scenario: string;
  subtext: string;
  simulated_vector: string;
  client_impact_dollar: string;
  solvency_status: string;
}

interface Forensics {
  beta: string;
  momentum_tilt: string;
  carry_tilt: string;
  alpha_pct: string;
  t_stat: string;
  info_ratio: string;
  win_rate: string;
  style_drift: string;
}

interface Liquidity {
  adv_part: string;
  peak_part: string;
  exit_days: string;
  conv_pct: string;
  hours_to_cash: string;
  slippage: string;
  lcr: string;
}

interface RiskData {
  kpis: RiskKPIs;
  stress_matrix: StressScenario[];
  forensics: Forensics;
  liquidity: Liquidity;
}

// --- Types: Module 03 Supabase Distributed Reports ---
interface DistributedReport {
  id: string;
  title: string;
  file_path: string;
  file_size: string;
  status: string;
  created_at: string;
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

  const [activeTab, setActiveTab] = useState<'performance' | 'risk' | 'reporting'>('performance');
  const [userId, setUserId] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string>('');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [portfolioData, setPortfolioData] = useState<PortfolioData | null>(null);
  const [riskData, setRiskData] = useState<RiskData | null>(null);

  // --- Dynamic Equity Curve Filter States ---
  const [equityStartDate, setEquityStartDate] = useState<string>('');
  const [equityEndDate, setEquityEndDate] = useState<string>('');
  const [curveSliceMode, setCurveSliceMode] = useState<'all' | '7d' | '30d' | 'last10' | 'custom'>('all');
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);

  // --- Closed Trades Table Filter States ---
  const [selectedSymbol, setSelectedSymbol] = useState<string>('ALL');
  const [tradeDateFilter, setTradeDateFilter] = useState<string>('');
  const [tradeTimeFrom, setTradeTimeFrom] = useState<string>('');
  const [tradeTimeTo, setTradeTimeTo] = useState<string>('');
  const [tradeRowLimit, setTradeRowLimit] = useState<number>(10);

  // --- Live Supabase Reports State ---
  const [reports, setReports] = useState<DistributedReport[]>([]);
  const [loadingReports, setLoadingReports] = useState<boolean>(false);
  const [reportsError, setReportsError] = useState<string>('');
  const [busyReportId, setBusyReportId] = useState<string | null>(null);

  // 1. Session & Role Verification Gate
  useEffect(() => {
    async function verifySession() {
      const { data: authData } = await supabase.auth.getSession();
      if (!authData.session) {
        router.push('/login');
        return;
      }

      const currentUserId = authData.session.user.id;
      setUserId(currentUserId);
      setUserEmail(authData.session.user.email || 'Authenticated User');

      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', currentUserId)
        .single();

      setIsAdmin(profile?.role === 'admin');
    }
    verifySession();
  }, [router, supabase]);

  // 2. Fetch Assigned Reports from Supabase
  const fetchAssignedReports = useCallback(async () => {
    if (!userId) return;
    setLoadingReports(true);
    setReportsError('');

    const { data, error } = await supabase
      .from('reports')
      .select('id, title, file_path, file_size, status, created_at')
      .eq('recipient_id', userId)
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

    if (report.status !== 'Viewed') {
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

  // 3. Dual Telemetry Polling
  useEffect(() => {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_API_URL || 'http://localhost:8000';

    async function pollTelemetry() {
      try {
        const [portRes, riskRes] = await Promise.all([
          fetch(`${backendUrl}/api/portfolio/current`, { cache: 'no-store' }),
          fetch(`${backendUrl}/api/risk/current`, { cache: 'no-store' }),
        ]);

        if (portRes.ok) {
          const portJson = await portRes.json();
          if (portJson?.data) setPortfolioData(portJson.data);
        }

        if (riskRes.ok) {
          const riskJson = await riskRes.json();
          if (riskJson?.data) setRiskData(riskJson.data);
        }
      } catch {
        // Silent retry on next polling interval
      }
    }

    pollTelemetry();
    const poller = setInterval(pollTelemetry, 300);
    return () => clearInterval(poller);
  }, []);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push('/login');
  };

  // Left Sidebar Navigation Items
  const clientNavItems: SidebarItem[] = [
    {
      id: 'performance',
      label: 'Performance Dashboard',
      active: activeTab === 'performance',
      onClick: () => setActiveTab('performance'),
      icon: (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
          <path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM11 13a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
        </svg>
      ),
    },
    {
      id: 'risk',
      label: 'Risk Monitoring Console',
      active: activeTab === 'risk',
      onClick: () => setActiveTab('risk'),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
    {
      id: 'reporting',
      label: 'Quarterly Reporting',
      active: activeTab === 'reporting',
      onClick: () => setActiveTab('reporting'),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    },
  ];

  const clientBottomItems: SidebarItem[] = useMemo(() => {
    const items: SidebarItem[] = [];

    if (isAdmin) {
      items.push({
        id: 'admin-portal',
        label: 'Admin Control Center',
        href: '/admin/management',
        icon: (
          <svg className="w-5 h-5 text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
            />
          </svg>
        ),
      });
    }

    items.push({
      id: 'landing',
      label: 'Public Website',
      href: '/',
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    });

    return items;
  }, [isAdmin]);

  // --- Performance Data & Dynamic Equity Curve Calculations ---
  const pKpis = portfolioData?.kpis;
  const rawTrades = useMemo(
    () => portfolioData?.all_trades || portfolioData?.rolling_trades || [],
    [portfolioData]
  );
  const rawCurve = useMemo(() => portfolioData?.equity_curve || [], [portfolioData]);

  // Available date bounds from equity curve
  const availableCurveDates = useMemo(() => {
    const dates = rawCurve.map((pt) => normalizeDateStr(pt.date || pt.label)).filter(Boolean);
    return {
      min: dates[0] || '',
      max: dates[dates.length - 1] || '',
    };
  }, [rawCurve]);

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
    if (rawCurve.length === 0) return [];
    if (curveSliceMode === 'last10') {
      return rawCurve.slice(-10);
    }
    return rawCurve.filter((pt) => {
      const ptDate = normalizeDateStr(pt.date || pt.label);
      if (!ptDate) return true;
      if (equityStartDate && ptDate < equityStartDate) return false;
      if (equityEndDate && ptDate > equityEndDate) return false;
      return true;
    });
  }, [rawCurve, curveSliceMode, equityStartDate, equityEndDate]);

  // Dynamic Y-Axis Bounds & Coordinate Mapper
  const chartGeometry = useMemo(() => {
    const baselineVal = pKpis?.invested_capital_num || 100000;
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
      const norm = (val - yMin) / Math.max(1, yMax - yMin);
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
  }, [filteredCurve, pKpis?.invested_capital_num]);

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

  // --- Per-Symbol Counts & Filtered Closed Trades Table ---
  const symbolCounts = useMemo(() => {
    const map = new Map<string, number>();
    rawTrades.forEach((t) => {
      const sym = t.symbol.trim().toUpperCase();
      map.set(sym, (map.get(sym) || 0) + 1);
    });
    return Array.from(map.entries()).map(([symbol, count]) => ({
      symbol,
      label: formatInstrumentLabel(symbol),
      count,
    }));
  }, [rawTrades]);

  const matchingTrades = useMemo(() => {
    return rawTrades.filter((t) => {
      const sym = t.symbol.trim().toUpperCase();
      if (selectedSymbol !== 'ALL' && sym !== selectedSymbol) {
        return false;
      }

      if (tradeDateFilter) {
        const tDate = extractDatePart(t.timestamp);
        if (tDate !== tradeDateFilter) return false;
      }

      if (tradeTimeFrom || tradeTimeTo) {
        const tTime = extractTimeHHMM(t.timestamp);
        if (!tTime) return false;
        if (tradeTimeFrom && tTime < tradeTimeFrom) return false;
        if (tradeTimeTo && tTime > tradeTimeTo) return false;
      }

      return true;
    });
  }, [rawTrades, selectedSymbol, tradeDateFilter, tradeTimeFrom, tradeTimeTo]);

  const visibleTrades = useMemo(() => {
    if (tradeRowLimit <= 0) return matchingTrades;
    return matchingTrades.slice(0, tradeRowLimit);
  }, [matchingTrades, tradeRowLimit]);

  const filteredTradesNetPnl = useMemo(() => {
    return matchingTrades.reduce((acc, t) => acc + (Number(t.realized_pnl) || 0), 0);
  }, [matchingTrades]);

  const hasActiveTradeFilters =
    selectedSymbol !== 'ALL' || Boolean(tradeDateFilter) || Boolean(tradeTimeFrom) || Boolean(tradeTimeTo);

  const resetTradeFilters = () => {
    setSelectedSymbol('ALL');
    setTradeDateFilter('');
    setTradeTimeFrom('');
    setTradeTimeTo('');
    setTradeRowLimit(10);
  };

  // Risk metrics references
  const rKpis = riskData?.kpis;
  const rStress = riskData?.stress_matrix || [];
  const rForensics = riskData?.forensics;
  const rLiquidity = riskData?.liquidity;

  const activeTitle =
    activeTab === 'performance'
      ? 'Performance Dashboard'
      : activeTab === 'risk'
      ? 'Risk Monitoring Console'
      : 'Quarterly Reporting';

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
      brandTitle="MarketLens"
      brandAccent="AI"
      brandSubtitle="Client Portal"
      brandBadgeText="M"
      userEmail={userEmail}
      headerBgClass="bg-[#0B1121]"
      accentBorderClass="border-[#10D692]"
      onSignOut={handleSignOut}
    >
      <div className="space-y-6">
        {/* Breadcrumb & Section Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500">Client Portal / {activeTitle}</div>
            <h1 className="mt-1 text-3xl font-normal text-[#0F766E] tracking-tight">
              {activeTitle}
            </h1>
          </div>

          {activeTab === 'reporting' && (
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
        {activeTab === 'performance' && (
          <div className="space-y-6">
            {/* Top Capital Governance Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#6366F1] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Invested Capital</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {pKpis?.invested_capital || '$100,000'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Principal deposited by client.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#0284C7] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Current Balance</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {pKpis?.current_balance || '$100,000'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Live compounded equity updated at every trade exit.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#10B981] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Net Realized PnL</span>
                  <div className={`text-3xl font-extrabold tracking-tight mt-1.5 mb-1.5 font-mono ${(pKpis?.net_realized_pnl_num || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                    {pKpis?.net_realized_pnl || '+$0'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Cumulative realized net profit on principal.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#F43F5E] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total ROI Percentage</span>
                  <div className={`text-3xl font-extrabold tracking-tight mt-1.5 mb-1.5 font-mono ${(pKpis?.total_roi_num || 0) >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>
                    {pKpis?.total_roi_pct || '+0.00%'}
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
                            {formatCompactCurrency(tickVal)}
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

            {/* ===================================================================== */}
            {/* FILTERABLE CLOSED TRADES LEDGER (PER SYMBOL, PER DAY, PER TIME)       */}
            {/* ===================================================================== */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
              {/* Top Title + Summary Bar */}
              <div className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between border-b border-slate-200 gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Closed Trades Execution Ledger
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Showing <strong className="text-slate-800">{visibleTrades.length}</strong> of{' '}
                    <strong className="text-slate-800">{matchingTrades.length}</strong> matching trades (FIFO Reverse Chronological)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="rounded bg-slate-100 px-3 py-1.5 text-xs font-mono font-bold text-slate-700 border border-slate-200">
                    Filtered PnL:{' '}
                    <span className={filteredTradesNetPnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                      {filteredTradesNetPnl >= 0 ? '+' : '-'}$
                      {Math.abs(filteredTradesNetPnl).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </span>

                  {hasActiveTradeFilters && (
                    <button
                      type="button"
                      onClick={resetTradeFilters}
                      className="rounded border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition"
                    >
                      ✕ Clear Filters
                    </button>
                  )}
                </div>
              </div>

              {/* Per-Instrument Trade Count Pills */}
              <div className="px-6 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                  Instruments:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSymbol('ALL')}
                  className={`px-3 py-1 rounded-full text-xs font-bold transition border ${
                    selectedSymbol === 'ALL'
                      ? 'bg-[#0B1121] text-white border-[#0B1121] shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  All ({rawTrades.length})
                </button>
                {symbolCounts.map((item) => (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => setSelectedSymbol(item.symbol)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition border font-mono ${
                      selectedSymbol === item.symbol
                        ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label} <span className="opacity-80">({item.count})</span>
                  </button>
                ))}
              </div>

              {/* Multi-Filter Controls: Symbol Dropdown, Specific Day, Time Range & Row Count */}
              <div className="px-6 py-3.5 bg-white border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {/* 1. Symbol / Instrument Dropdown */}
                <div>
                  <label htmlFor="filter-symbol" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Symbol / Instrument
                  </label>
                  <select
                    id="filter-symbol"
                    value={selectedSymbol}
                    onChange={(e) => setSelectedSymbol(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  >
                    <option value="ALL">All Instruments ({rawTrades.length})</option>
                    {symbolCounts.map((item) => (
                      <option key={item.symbol} value={item.symbol}>
                        {item.label} — {item.count} {item.count === 1 ? 'trade' : 'trades'}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Per-Day Date Filter */}
                <div>
                  <label htmlFor="filter-day" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Filter by Day (UTC)
                  </label>
                  <input
                    id="filter-day"
                    type="date"
                    value={tradeDateFilter}
                    onChange={(e) => setTradeDateFilter(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-800 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* 3. Per-Time Start (UTC) */}
                <div>
                  <label htmlFor="filter-time-from" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Time From (UTC)
                  </label>
                  <input
                    id="filter-time-from"
                    type="time"
                    value={tradeTimeFrom}
                    onChange={(e) => setTradeTimeFrom(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-800 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* 4. Per-Time End (UTC) */}
                <div>
                  <label htmlFor="filter-time-to" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Time To (UTC)
                  </label>
                  <input
                    id="filter-time-to"
                    type="time"
                    value={tradeTimeTo}
                    onChange={(e) => setTradeTimeTo(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-800 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* 5. Trade Count Limit (Last 10, 25, 50, All) */}
                <div>
                  <label htmlFor="filter-limit" className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Show Trades
                  </label>
                  <select
                    id="filter-limit"
                    value={tradeRowLimit}
                    onChange={(e) => setTradeRowLimit(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-[#0F766E] focus:bg-white focus:outline-none"
                  >
                    <option value={10}>Last 10 Trades</option>
                    <option value={25}>Last 25 Trades</option>
                    <option value={50}>Last 50 Trades</option>
                    <option value={0}>All Matching Trades</option>
                  </select>
                </div>
              </div>

              {/* Trades Table */}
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
                    {visibleTrades.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 px-6 text-center text-slate-500">
                          No closed trades match the selected instrument, day, or time filter.
                        </td>
                      </tr>
                    ) : (
                      visibleTrades.map((t, idx) => {
                        const dateStr = extractDatePart(t.timestamp) || t.timestamp;
                        const timeStr = extractTimeHHMM(t.timestamp);
                        return (
                          <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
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
                            <td className={`py-3 px-6 text-right font-extrabold font-mono text-[13px] ${t.is_positive ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {t.pnl_display}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 2: QUANTITATIVE RISK MONITORING CONSOLE (MODULE 02)                  */}
        {/* ========================================================================= */}
        {activeTab === 'risk' && (
          <div className="space-y-6">
            {/* Top Exposure & Risk Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#6366F1] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Gross Market Exposure</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {rKpis?.gross_exposure_pct || '142.5%'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">
                  Active committed capital: <strong className="font-mono text-slate-700">{rKpis?.gross_dollar || '$142,500'}</strong>.
                </p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#0284C7] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Net Directional Bias</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {rKpis?.net_directional_bias_pct || '+4.2%'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Confirming systematic market-neutral posture.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#F43F5E] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Leverage Multiple</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {rKpis?.leverage_multiple || '1.42×'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">Compliance buffer against 2.50× ceiling.</p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#10B981] p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">1-Day VaR (95% / 99%)</span>
                  <div className="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
                    {rKpis?.var_display || '0.82% / 1.45%'}
                  </div>
                </div>
                <p className="text-[12px] text-slate-500 leading-snug">
                  Max expected daily loss: <strong className="font-mono text-slate-700">{rKpis?.var_95_dollar || '-$820'}</strong> (95%).
                </p>
              </div>
            </div>

            {/* Scenario Stress Testing Matrix */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 gap-2">
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  Scenario Stress Testing (Black Swan Crash Simulation Matrix)
                </h2>
                <span className="text-xs font-bold text-[#DC2626] tracking-wide">Historical Replay Shocks</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                      <th className="py-3 px-6">Shock Scenario</th>
                      <th className="py-3 px-6">Simulated Vector</th>
                      <th className="py-3 px-6 text-center">Impact ($100k NAV)</th>
                      <th className="py-3 px-6 text-center">Solvency Buffer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {rStress.map((s, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                        <td className="py-3.5 px-6">
                          <div className="font-bold text-slate-900">{s.scenario}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{s.subtext}</div>
                        </td>
                        <td className="py-3.5 px-6 text-slate-600 font-medium">{s.simulated_vector}</td>
                        <td className="py-3.5 px-6 text-center font-extrabold text-slate-900 font-mono">
                          {s.client_impact_dollar}
                        </td>
                        <td className="py-3.5 px-6 text-center">
                          <span className="inline-block px-3 py-1 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-bold tracking-tight">
                            {s.solvency_status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Forensic Governance Panels (Attribution & Liquidity) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Factor Attribution &amp; Multi-Factor Risk
                  </h3>
                  <span className="text-[10px] font-extrabold text-[#6366F1] uppercase px-2 py-0.5 rounded bg-indigo-50 border border-indigo-100">
                    Barra Model
                  </span>
                </div>
                <ul className="space-y-3.5 text-xs text-slate-600 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="text-[#0284C7] font-bold select-none mt-0.5">■</span>
                    <span>
                      <strong className="font-semibold text-slate-900">Factor Decomposition:</strong> Market Beta (β = <span className="font-mono font-bold text-slate-900">{rForensics?.beta || '0.04'}</span>), Momentum (<span className="font-mono font-bold text-slate-900">{rForensics?.momentum_tilt || '+1.18σ'}</span>), and Carry (<span className="font-mono font-bold text-slate-900">{rForensics?.carry_tilt || '+0.32σ'}</span>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-[#0284C7] font-bold select-none mt-0.5">■</span>
                    <span>
                      <strong className="font-semibold text-slate-900">Quant Alpha vs Luck:</strong> Alpha: <span className="font-mono font-bold text-emerald-600">{rForensics?.alpha_pct || '+15.0%'}</span>, t-stat: <span className="font-mono font-bold text-slate-800">{rForensics?.t_stat || '2.88'}</span>, Win Rate: <span className="font-mono font-bold text-slate-800">{rForensics?.win_rate || '62.4%'}</span>.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Liquidity Profile &amp; Days to Liquidate
                  </h3>
                  <span className="text-[10px] font-extrabold text-[#059669] uppercase px-2 py-0.5 rounded bg-emerald-50 border border-emerald-100">
                    Order Book Depth
                  </span>
                </div>
                <ul className="space-y-3.5 text-xs text-slate-600 leading-relaxed">
                  <li className="flex items-start gap-2">
                    <span className="text-[#0284C7] font-bold select-none mt-0.5">■</span>
                    <span>
                      <strong className="font-semibold text-slate-900">Order Book ADV:</strong> Average participation <span className="font-mono font-bold text-slate-900">{rLiquidity?.adv_part || '0.43%'}</span> (Cap ≤ 5%).
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-[#0284C7] font-bold select-none mt-0.5">■</span>
                    <span>
                      <strong className="font-semibold text-slate-900">Orderly Exit Horizon:</strong> <span className="font-mono font-bold text-slate-900">{rLiquidity?.conv_pct || '98.5%'}</span> converted to USD within <span className="font-mono font-bold text-slate-900">{rLiquidity?.hours_to_cash || '5.0 hours'}</span>.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 3: REPORTING (MODULE 03 - CONNECTED TO SUPABASE)                     */}
        {/* ========================================================================= */}
        {activeTab === 'reporting' && (
          <div className="space-y-6">
            <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">Quarterly Tier Sheets</h2>
              <p className="mt-1 text-sm text-slate-500">
                Access your secure, institutional-grade quarterly performance reports. Each tier sheet contains aggregated returns, risk gating summaries, and GMM cluster attribution analysis.
              </p>
            </div>

            {reportsError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
                {reportsError}
              </div>
            )}

            {loadingReports ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
                Loading your assigned reports from Supabase...
              </div>
            ) : reports.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
                No reports have been distributed to your account yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {reports.map((report) => {
                  const isBusy = busyReportId === report.id;
                  const isNew = report.status !== 'Viewed';

                  return (
                    <div
                      key={report.id}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 shadow-sm transition hover:shadow-md"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <h3 className="text-lg font-bold text-slate-900">{report.title}</h3>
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
      </div>
    </ConsoleShell>
  );
}
