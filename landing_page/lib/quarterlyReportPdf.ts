import { PDFDocument, StandardFonts, rgb, PDFFont, PDFPage, RGB } from 'pdf-lib';

export interface GmmRegimeRow {
  regime: string;
  gateAction: string;
  grossAttribution: string;
  noiseFiltered: string;
  isNegative?: boolean;
}

export interface QuarterReportMetrics {
  quarterKey: string;
  quarterLabel: string;
  periodStart: string;
  periodEnd: string;
  periodDisplay: string;
  publishedDate: string;
  operationalMode: string;
  assetMapCore: string;
  strategyContext: string;
  runningIntervals: string;
  baseCapitalUsd: number;
  startUnitPrice: number;
  endUnitPrice: number;
  // Section 1: Performance Comparison Matrix
  portfolioNetProfitPct: number;
  benchmarkNetProfitPct: number;
  portfolioCagrPct: number;
  benchmarkCagrPct: number;
  portfolioMaxDdPct: number;
  benchmarkMaxDdPct: number;
  portfolioSharpe: number;
  benchmarkSharpe: number;
  portfolioSortino: number;
  benchmarkSortino: number;
  portfolioCalmar: number;
  benchmarkCalmar: number;
  // Section 2: Exposure & Deviation Firewalls
  avgGrossExposurePct: number;
  avgNetExposurePct: number;
  paramVar95Pct: number;
  intradayVar99Pct: number;
  cvar99Pct: number;
  maxRecoveryDays: number;
  riskGatingStatus: string;
  regimeEngine: string;
  slippageModel: string;
  // Section 3: Trade Ledger (Bidirectional FIFO)
  totalClosedTrades: number;
  winRatePct: number;
  profitFactor: number;
  expectancyR: number;
  avgTradeDurationLabel: string;
  giniCoefficient: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  avgWinAmtUsd: number;
  avgLossAmtUsd: number;
  avgRrRatio: number;
  maxWinSingleUsd: number;
  maxLossSingleUsd: number;
  // Section 4: GMM Cluster Attribution
  gmmRows: GmmRegimeRow[];
  sourceMode: 'demo' | 'live';
}

export interface ClientAccountSummary {
  clientIdLabel: string;
  clientName: string;
  clientEmail: string;
  startingCapitalUsd: number;
  periodDepositsUsd: number;
  periodWithdrawalsUsd: number;
  endingCapitalUsd: number;
  periodProfitUsd: number;
  periodRoiPct: number;
  netInvestedCapitalUsd: number;
  allTimeProfitUsd: number;
  scaleFactor: number;
}

// Keep WinAnsi StandardFonts safe from Unicode encoding errors on client names
function safeText(input: string | number | null | undefined): string {
  const s = String(input ?? '');
  return s
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtUsd(val: number, showSign = false): string {
  const abs = Math.abs(val);
  const body = `$${abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  if (val < 0) return `-${body}`;
  if (showSign && val > 0) return `+${body}`;
  return body;
}

function fmtSignedPct(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${Math.abs(val).toFixed(decimals)}%`;
}

function fmtPct(val: number, decimals = 2): string {
  return `${val.toFixed(decimals)}%`;
}

function fmtSignedNum(val: number, decimals = 2): string {
  const sign = val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${Math.abs(val).toFixed(decimals)}`;
}

function drawTruncated(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  size: number,
  color: RGB
) {
  let clean = safeText(text);
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) {
    page.drawText(clean, { x, y, size, font, color });
    return;
  }
  while (clean.length > 3 && font.widthOfTextAtSize(`${clean}...`, size) > maxWidth) {
    clean = clean.slice(0, -1);
  }
  page.drawText(`${clean}...`, { x, y, size, font, color });
}

function drawRight(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: RGB
) {
  const clean = safeText(text);
  const w = font.widthOfTextAtSize(clean, size);
  page.drawText(clean, { x: rightX - w, y, size, font, color });
}

export async function generateTearsheetPdf(params: {
  metrics: QuarterReportMetrics;
  scope: 'capital' | 'personal';
  client?: ClientAccountSummary;
}): Promise<Uint8Array> {
  const { metrics, scope, client } = params;
  const isPersonal = scope === 'personal' && Boolean(client);

  const doc = await PDFDocument.create();
  doc.setTitle(
    isPersonal && client
      ? `QuantLensAI ${metrics.quarterLabel} Personal Report - ${safeText(client.clientName)}`
      : `QuantLensAI ${metrics.quarterLabel} Institutional Tearsheet (Whole Capital)`
  );
  doc.setAuthor('QuantLensAI Institutional Desk');
  doc.setSubject(`Quarterly Tier Sheet ${metrics.quarterLabel}`);

  const page = doc.addPage([612, 792]);
  const { width, height } = page.getSize();
  const M = 34;
  const W = width - M * 2;

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const obsidian = rgb(6 / 255, 11 / 255, 19 / 255);
  const deepSlate = rgb(15 / 255, 27 / 255, 41 / 255);
  const emerald = rgb(16 / 255, 214 / 255, 146 / 255);
  const emeraldDark = rgb(15 / 255, 118 / 255, 110 / 255);
  const emeraldBg = rgb(236 / 255, 253 / 255, 245 / 255);
  const emeraldBorder = rgb(167 / 255, 243 / 255, 208 / 255);
  const cyan = rgb(26 / 255, 209 / 255, 215 / 255);
  const rose = rgb(190 / 255, 18 / 255, 60 / 255);
  const roseBg = rgb(255 / 255, 241 / 255, 242 / 255);
  const slate900 = rgb(15 / 255, 23 / 255, 42 / 255);
  const slate600 = rgb(71 / 255, 85 / 255, 105 / 255);
  const slate500 = rgb(100 / 255, 116 / 255, 139 / 255);
  const slate200 = rgb(226 / 255, 232 / 255, 240 / 255);
  const slate50 = rgb(248 / 255, 250 / 255, 252 / 255);
  const white = rgb(1, 1, 1);

  page.drawRectangle({ x: 0, y: 0, width, height, color: white });

  let y = height - 26;

  // HEADER BANNER
  const headerH = 60;
  page.drawRectangle({ x: M, y: y - headerH, width: W, height: headerH, color: obsidian });
  page.drawRectangle({ x: M, y: y - headerH, width: W, height: 3, color: emerald });

  page.drawText('QUANTLENSAI  |  QUANT INSTITUTIONAL TEARSHEET', {
    x: M + 14,
    y: y - 20,
    size: 8,
    font: bold,
    color: emerald,
  });
  drawRight(page, 'REPORT PROFILE (V3.7)', M + W - 14, y - 20, bold, 7.5, cyan);

  const mainTitle = isPersonal && client
    ? `Client Tier Sheet ${metrics.quarterLabel} - ${safeText(client.clientName)}`
    : `Quarterly Tier Sheet ${metrics.quarterLabel} (${metrics.periodDisplay})`;
  drawTruncated(page, mainTitle, M + 14, y - 38, W - 135, bold, 12.5, white);

  const modeTag = metrics.sourceMode === 'demo' ? 'DEMO REPLAY' : 'LIVE REPORT';
  page.drawText(safeText(`Published: ${metrics.publishedDate}   |   ${modeTag}`), {
    x: M + 14,
    y: y - 51,
    size: 7.5,
    font,
    color: rgb(203 / 255, 213 / 255, 225 / 255),
  });

  const badgeW = 74;
  page.drawRectangle({
    x: M + W - badgeW - 14,
    y: y - 47,
    width: badgeW,
    height: 19,
    color: deepSlate,
    borderColor: emerald,
    borderWidth: 1,
  });
  const qText = safeText(metrics.quarterLabel);
  const qW = bold.widthOfTextAtSize(qText, 8.5);
  page.drawText(qText, {
    x: M + W - badgeW - 14 + (badgeW - qW) / 2,
    y: y - 40.5,
    size: 8.5,
    font: bold,
    color: emerald,
  });

  y -= headerH + 10;

  // METADATA GRID (3x2)
  const metaH = 54;
  page.drawRectangle({
    x: M,
    y: y - metaH,
    width: W,
    height: metaH,
    color: slate50,
    borderColor: slate200,
    borderWidth: 0.8,
  });

  const mandateVal =
    isPersonal && client
      ? `PERSONAL - ${safeText(client.clientName)} (${client.clientIdLabel})`
      : 'DISABLED (Unconstrained Strategy Run)';

  const metaRows: Array<[string, string, string, string]> = [
    ['Operational Mode:', metrics.operationalMode, 'Asset Map Core:', metrics.assetMapCore],
    ['Strategy Context:', metrics.strategyContext, 'Running Intervals:', metrics.runningIntervals],
    ['Investor Mandate:', mandateVal, 'Reporting Period:', `${metrics.quarterLabel} (${metrics.periodDisplay})`],
  ];

  const colMid = M + W * 0.53;
  metaRows.forEach(([k1, v1, k2, v2], idx) => {
    const ry = y - 14 - idx * 17;
    if (idx > 0) {
      page.drawLine({
        start: { x: M + 8, y: ry + 11 },
        end: { x: M + W - 8, y: ry + 11 },
        thickness: 0.4,
        color: slate200,
      });
    }
    page.drawText(safeText(k1), { x: M + 10, y: ry, size: 7.2, font: bold, color: slate500 });
    drawTruncated(page, v1, M + 92, ry, colMid - M - 102, bold, 7.2, slate900);
    page.drawText(safeText(k2), { x: colMid + 4, y: ry, size: 7.2, font: bold, color: slate500 });
    drawTruncated(page, v2, colMid + 84, ry, M + W - colMid - 92, bold, 7.2, slate900);
  });

  y -= metaH + 10;

  // ACCOUNT CAPITAL & DOLLAR PROFIT BANNER
  const summaryH = 62;
  const startCap = isPersonal && client ? client.startingCapitalUsd : metrics.baseCapitalUsd;
  const endCap = isPersonal && client
    ? client.endingCapitalUsd
    : Number((metrics.baseCapitalUsd * (1 + metrics.portfolioNetProfitPct / 100)).toFixed(2));
  const netProfitUsd = isPersonal && client
    ? client.periodProfitUsd
    : Number((endCap - startCap).toFixed(2));
  const roiPct = isPersonal && client ? client.periodRoiPct : metrics.portfolioNetProfitPct;
  const profitPos = netProfitUsd >= 0;

  page.drawRectangle({
    x: M,
    y: y - summaryH,
    width: W,
    height: summaryH,
    color: profitPos ? emeraldBg : roseBg,
    borderColor: profitPos ? emeraldBorder : rgb(254 / 255, 205 / 255, 211 / 255),
    borderWidth: 1,
  });

  const bannerHeader = isPersonal && client
    ? `CLIENT ACCOUNT SUMMARY  |  ${safeText(client.clientName).toUpperCase()} (${safeText(client.clientEmail)})`
    : 'WHOLE CAPITAL FUND SUMMARY  |  QUANTLENSAI MASTER BENCHMARK ACCOUNT';
  drawTruncated(page, bannerHeader, M + 12, y - 14, W - 24, bold, 7.5, profitPos ? emeraldDark : rose);

  const cards = [
    { label: isPersonal ? 'Starting Capital' : 'Base Capital', val: fmtUsd(startCap), color: slate900 },
    { label: isPersonal ? 'Ending Value' : 'Ending Fund Value', val: fmtUsd(endCap), color: slate900 },
    { label: `${metrics.quarterLabel} Net Profit ($)`, val: fmtUsd(netProfitUsd, true), color: profitPos ? emeraldDark : rose },
    { label: isPersonal ? 'Period ROI %' : 'Net Return %', val: fmtSignedPct(roiPct), color: profitPos ? emeraldDark : rose },
  ];

  const cardW = (W - 24) / 4;
  cards.forEach((c, idx) => {
    const cx = M + 12 + idx * cardW;
    if (idx > 0) {
      page.drawLine({
        start: { x: cx - 4, y: y - 22 },
        end: { x: cx - 4, y: y - 47 },
        thickness: 0.6,
        color: profitPos ? emeraldBorder : slate200,
      });
    }
    page.drawText(safeText(c.label), { x: cx + 2, y: y - 29, size: 6.8, font: bold, color: slate500 });
    drawTruncated(page, c.val, cx + 2, y - 44, cardW - 10, bold, 12.5, c.color);
  });

  const subFooter = isPersonal && client
    ? `Deposits: ${fmtUsd(client.periodDepositsUsd)}  |  Withdrawals: ${fmtUsd(client.periodWithdrawalsUsd)}  |  Net Invested: ${fmtUsd(client.netInvestedCapitalUsd)}  |  All-Time Profit: ${fmtUsd(client.allTimeProfitUsd, true)}`
    : `Audience: Shared Whole Capital Report (All Viewers & Investors)  |  Period Unit Price: ${metrics.startUnitPrice.toFixed(4)} -> ${metrics.endUnitPrice.toFixed(4)}`;
  drawTruncated(page, subFooter, M + 12, y - 56.5, W - 24, font, 6.7, slate600);

  y -= summaryH + 12;

  const drawSectionHeading = (title: string, sx: number, sy: number, sw: number) => {
    page.drawRectangle({ x: sx, y: sy - 14, width: 3, height: 11, color: emeraldDark });
    page.drawText(safeText(title), { x: sx + 8, y: sy - 11.5, size: 8.2, font: bold, color: slate900 });
    page.drawLine({
      start: { x: sx, y: sy - 16 },
      end: { x: sx + sw, y: sy - 16 },
      thickness: 0.7,
      color: slate200,
    });
  };

  // SECTION 1: PERFORMANCE COMPARISON MATRIX
  drawSectionHeading('1. PERFORMANCE COMPARISON MATRIX (PORTFOLIO vs BENCHMARK)', M, y, W);
  y -= 16;

  const s1Cols = [M, M + 215, M + 325, M + 435, M + W];
  const thH = 18;
  page.drawRectangle({ x: M, y: y - thH, width: W, height: thH, color: obsidian });
  page.drawText('Metric', { x: s1Cols[0] + 8, y: y - 12, size: 7.2, font: bold, color: white });
  drawRight(page, 'Portfolio', s1Cols[2] - 10, y - 12, bold, 7.2, white);
  drawRight(page, 'Benchmark', s1Cols[3] - 10, y - 12, bold, 7.2, white);
  drawRight(page, 'Outperformance', s1Cols[4] - 10, y - 12, bold, 7.2, emerald);
  y -= thH;

  const s1Rows: Array<[string, string, string, string, boolean]> = [
    ['Net Profit %', fmtPct(metrics.portfolioNetProfitPct), fmtPct(metrics.benchmarkNetProfitPct), fmtSignedPct(metrics.portfolioNetProfitPct - metrics.benchmarkNetProfitPct), metrics.portfolioNetProfitPct - metrics.benchmarkNetProfitPct >= 0],
    ['CAGR % (Annualized)', fmtPct(metrics.portfolioCagrPct), fmtPct(metrics.benchmarkCagrPct), fmtSignedPct(metrics.portfolioCagrPct - metrics.benchmarkCagrPct), metrics.portfolioCagrPct - metrics.benchmarkCagrPct >= 0],
    ['Max Peak Drawdown %', fmtPct(metrics.portfolioMaxDdPct), fmtPct(metrics.benchmarkMaxDdPct), fmtSignedPct(metrics.portfolioMaxDdPct - metrics.benchmarkMaxDdPct), metrics.portfolioMaxDdPct - metrics.benchmarkMaxDdPct >= 0],
    ['Sharpe Ratio', metrics.portfolioSharpe.toFixed(2), metrics.benchmarkSharpe.toFixed(2), fmtSignedNum(metrics.portfolioSharpe - metrics.benchmarkSharpe), metrics.portfolioSharpe - metrics.benchmarkSharpe >= 0],
    ['Sortino Ratio', metrics.portfolioSortino.toFixed(2), metrics.benchmarkSortino.toFixed(2), fmtSignedNum(metrics.portfolioSortino - metrics.benchmarkSortino), metrics.portfolioSortino - metrics.benchmarkSortino >= 0],
    ['Calmar Ratio', metrics.portfolioCalmar.toFixed(2), metrics.benchmarkCalmar.toFixed(2), fmtSignedNum(metrics.portfolioCalmar - metrics.benchmarkCalmar), metrics.portfolioCalmar - metrics.benchmarkCalmar >= 0],
  ];

  const rowH1 = 16;
  s1Rows.forEach(([metric, port, bench, outp, isPos], idx) => {
    page.drawRectangle({
      x: M,
      y: y - rowH1,
      width: W,
      height: rowH1,
      color: idx % 2 === 1 ? slate50 : white,
      borderColor: slate200,
      borderWidth: 0.4,
    });
    page.drawText(metric, { x: s1Cols[0] + 8, y: y - 11, size: 7.3, font: bold, color: slate900 });
    drawRight(page, port, s1Cols[2] - 10, y - 11, bold, 7.3, slate900);
    drawRight(page, bench, s1Cols[3] - 10, y - 11, font, 7.3, slate600);
    drawRight(page, outp, s1Cols[4] - 10, y - 11, bold, 7.3, isPos ? emeraldDark : rose);
    y -= rowH1;
  });

  y -= 14;

  // SECTIONS 2 & 3 SIDE-BY-SIDE
  const gap = 14;
  const halfW = (W - gap) / 2;
  const lx = M;
  const rx = M + halfW + gap;
  const scale = isPersonal && client ? client.scaleFactor : 1;

  drawSectionHeading('2. EXPOSURE & DEVIATION FIREWALLS', lx, y, halfW);
  drawSectionHeading(
    isPersonal ? '3. TRADE LEDGER (PRO-RATA SCALED)' : '3. TRADE LEDGER (BIDIRECTIONAL FIFO)',
    rx,
    y,
    halfW
  );
  y -= 16;

  page.drawRectangle({ x: lx, y: y - thH, width: halfW, height: thH, color: deepSlate });
  page.drawText('Risk Metric', { x: lx + 8, y: y - 12, size: 7.0, font: bold, color: white });
  drawRight(page, 'Value', lx + halfW - 8, y - 12, bold, 7.0, emerald);

  page.drawRectangle({ x: rx, y: y - thH, width: halfW, height: thH, color: deepSlate });
  page.drawText('Ledger Metric', { x: rx + 8, y: y - 12, size: 7.0, font: bold, color: white });
  drawRight(page, 'Value', rx + halfW - 8, y - 12, bold, 7.0, emerald);
  y -= thH;

  const s2Rows: Array<[string, string]> = [
    ['Avg Gross Exposure %', fmtPct(metrics.avgGrossExposurePct)],
    ['Avg Net Exposure %', fmtPct(metrics.avgNetExposurePct)],
    ['Max Peak Drawdown %', fmtPct(metrics.portfolioMaxDdPct)],
    ['95% Parametric VaR', fmtPct(metrics.paramVar95Pct)],
    ['99% Intraday VaR', fmtPct(metrics.intradayVar99Pct)],
    ['Conditional VaR (99%)', fmtPct(metrics.cvar99Pct)],
    ['Max Recovery (Days)', `${metrics.maxRecoveryDays.toFixed(1)} Days`],
    ['Risk Gating Filter Status', metrics.riskGatingStatus],
    ['Regime Clustering Engine', metrics.regimeEngine],
    ['Liquidity / Slippage Model', metrics.slippageModel],
  ];

  const s3Rows: Array<[string, string]> = [
    ['Total Closed Trades', String(metrics.totalClosedTrades)],
    ['Win Rate %', fmtPct(metrics.winRatePct, 1)],
    ['Profit Factor', metrics.profitFactor.toFixed(2)],
    ['Expectancy R / Trade', `${metrics.expectancyR.toFixed(2)} R`],
    ['Avg Trade Duration', metrics.avgTradeDurationLabel],
    ['Gini Coefficient', metrics.giniCoefficient.toFixed(2)],
    ['Consecutive Wins / Loss', `${metrics.consecutiveWins} / ${metrics.consecutiveLosses}`],
    ['Avg Win / Loss Amt', `${fmtUsd(metrics.avgWinAmtUsd * scale)} / ${fmtUsd(metrics.avgLossAmtUsd * scale)}`],
    ['Avg RR Ratio per Trade', metrics.avgRrRatio.toFixed(2)],
    ['Max Win / Max Loss Single', `${fmtUsd(metrics.maxWinSingleUsd * scale)} / ${fmtUsd(metrics.maxLossSingleUsd * scale)}`],
  ];

  const rowH23 = 16.5;
  for (let i = 0; i < 10; i++) {
    const bg = i % 2 === 1 ? slate50 : white;
    const [lk, lv] = s2Rows[i];
    page.drawRectangle({ x: lx, y: y - rowH23, width: halfW, height: rowH23, color: bg, borderColor: slate200, borderWidth: 0.4 });
    drawTruncated(page, lk, lx + 7, y - 11.2, 138, font, 6.9, slate600);
    drawRight(page, lv, lx + halfW - 7, y - 11.2, bold, 6.9, i === 7 ? emeraldDark : slate900);

    const [rk, rv] = s3Rows[i];
    page.drawRectangle({ x: rx, y: y - rowH23, width: halfW, height: rowH23, color: bg, borderColor: slate200, borderWidth: 0.4 });
    drawTruncated(page, rk, rx + 7, y - 11.2, 128, font, 6.9, slate600);
    drawRight(page, rv, rx + halfW - 7, y - 11.2, bold, 6.9, slate900);

    y -= rowH23;
  }

  y -= 14;

  // SECTION 4: GMM CLUSTER ATTRIBUTION & RISK GATING SUMMARY
  drawSectionHeading('4. GMM CLUSTER ATTRIBUTION & RISK GATING SUMMARY', M, y, W);
  y -= 16;

  const s4Cols = [M, M + 215, M + 365, M + 465, M + W];
  page.drawRectangle({ x: M, y: y - thH, width: W, height: thH, color: obsidian });
  page.drawText('GMM Market Regime State', { x: s4Cols[0] + 8, y: y - 12, size: 7.0, font: bold, color: white });
  page.drawText('Meta-Label Gate Action', { x: s4Cols[1] + 8, y: y - 12, size: 7.0, font: bold, color: white });
  drawRight(page, 'Gross Attribution', s4Cols[3] - 8, y - 12, bold, 7.0, white);
  drawRight(page, 'Noise Filtered', s4Cols[4] - 8, y - 12, bold, 7.0, emerald);
  y -= thH;

  const rowH4 = 20;
  metrics.gmmRows.slice(0, 3).forEach((g, idx) => {
    page.drawRectangle({
      x: M,
      y: y - rowH4,
      width: W,
      height: rowH4,
      color: idx % 2 === 1 ? slate50 : white,
      borderColor: slate200,
      borderWidth: 0.4,
    });
    drawTruncated(page, g.regime, s4Cols[0] + 8, y - 12.5, 202, bold, 6.9, slate900);
    drawTruncated(page, g.gateAction, s4Cols[1] + 8, y - 12.5, 145, font, 6.8, g.isNegative ? rose : emeraldDark);
    drawRight(page, g.grossAttribution, s4Cols[3] - 8, y - 12.5, bold, 6.9, g.isNegative ? rose : emeraldDark);
    drawRight(page, g.noiseFiltered || '-', s4Cols[4] - 8, y - 12.5, bold, 6.9, slate900);
    y -= rowH4;
  });

  y -= 14;

  // Notice box
  page.drawRectangle({ x: M, y: y - 24, width: W, height: 24, color: slate50, borderColor: slate200, borderWidth: 0.6 });
  const noteTxt = isPersonal
    ? 'Notice: Trade dollar figures are scaled pro-rata to client capital allocation. Unit-price profit reflects approved deposits/withdrawals.'
    : 'Notice: Whole capital report reflects unconstrained strategy benchmark performance. Individual client reports show personalized capital and net profit.';
  drawTruncated(page, noteTxt, M + 10, y - 15, W - 20, font, 6.7, slate600);

  // FOOTER
  page.drawLine({
    start: { x: M, y: 38 },
    end: { x: M + W, y: 38 },
    thickness: 0.7,
    color: slate200,
  });
  drawTruncated(
    page,
    `QuantLensAI Institutional Client Portal  |  Tearsheet Profile V3.7  |  ${metrics.quarterLabel}  |  Explainable Ensemble Learning Framework for Adaptive Financial Market Prediction (${metrics.assetMapCore} ${metrics.runningIntervals})`,
    M,
    25,
    W,
    font,
    6.4,
    slate500
  );

  return await doc.save();
}