#!/usr/bin/env python3
"""
main.py
Unified FastAPI Application, Multi-Dashboard State Controller & Replay Engine.
QuantLensAI Architecture - Production Localhost Engine.
Provides:
  - Module 01: Client Performance Dashboard (/dashboard)
  - Module 02: Quantitative Risk Monitoring Console (/risk-monitoring)
  - Master Administrative Controller (/admin)
"""

import os
import json
import asyncio
from contextlib import asynccontextmanager
from typing import List, Dict, Any, Optional

from fastapi import FastAPI, Query, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import csv
import io
import re
import datetime
import time
import urllib.error
import urllib.request
from fastapi.responses import HTMLResponse, JSONResponse, StreamingResponse


class PlaybackEngineState:
    def __init__(self):
        self.is_playing: bool = False
        self.current_index: int = 0
        self.speed_seconds: float = 1.0
        self.risk_snapshots: List[Dict[str, Any]] = []
        self.portfolio_snapshots: List[Dict[str, Any]] = []
        self.trade_history: List[Dict[str, Any]] = []
        self.trade_meta: Dict[str, Any] = {}
        self.equity_curve: List[Dict[str, Any]] = []

    @property
    def total_days(self) -> int:
        return max(len(self.risk_snapshots), len(self.portfolio_snapshots))

    @property
    def current_risk_snapshot(self) -> Optional[Dict[str, Any]]:
        if not self.risk_snapshots or self.current_index >= len(self.risk_snapshots):
            return None
        return self.risk_snapshots[self.current_index]

    @property
    def current_portfolio_snapshot(self) -> Optional[Dict[str, Any]]:
        if not self.portfolio_snapshots or self.current_index >= len(self.portfolio_snapshots):
            return None
        return self.portfolio_snapshots[self.current_index]


engine = PlaybackEngineState()


def prepend_prestart_day_zero() -> None:
    """Ensure index 0 starts at $100,000 (or starting_capital) with 0 executed trades before Play."""
    if not engine.portfolio_snapshots:
        return
    first_p = engine.portfolio_snapshots[0]
    if int(first_p.get("total_closed_trades_count", 0)) == 0:
        return

    orig_days = len(engine.portfolio_snapshots)
    first_kpis = first_p.get("kpis", {})
    base_nav = float(
        first_kpis.get("invested_capital_num")
        or engine.trade_meta.get("starting_capital")
        or 100000.0
    )

    first_date_str = str(first_p.get("date") or "")
    try:
        pre_dt = datetime.date.fromisoformat(first_date_str) - datetime.timedelta(days=1)
        pre_date = pre_dt.isoformat()
        pre_display = pre_dt.strftime("%b %d, %Y")
    except ValueError:
        pre_date = first_date_str
        pre_display = str(first_p.get("display_date") or "Pre-Start")

    day_zero_portfolio = {
        "day_index": 0,
        "date": pre_date,
        "display_date": pre_display,
        "formatted_day": f"Day 0 of {orig_days}",
        "trade_occurred_today": False,
        "total_closed_trades_count": 0,
        "kpis": {
            "invested_capital": f"${base_nav:,.0f}",
            "invested_capital_num": base_nav,
            "current_balance": f"${base_nav:,.0f}",
            "current_balance_exact": f"${base_nav:,.2f}",
            "current_balance_num": base_nav,
            "net_realized_pnl": "+$0",
            "net_realized_pnl_exact": "+$0.00",
            "net_realized_pnl_num": 0.0,
            "total_roi_pct": "+0.00%",
            "total_roi_num": 0.0,
        },
        "rolling_trades": [],
    }
    engine.portfolio_snapshots.insert(0, day_zero_portfolio)
    for idx_s, snap in enumerate(engine.portfolio_snapshots):
        snap["day_index"] = idx_s

    if engine.risk_snapshots and len(engine.risk_snapshots) == orig_days:
        day_zero_risk = dict(engine.risk_snapshots[0])
        day_zero_risk["day_index"] = 0
        day_zero_risk["date"] = pre_date
        day_zero_risk["display_date"] = pre_display
        day_zero_risk["formatted_day"] = f"Day 0 of {orig_days}"
        day_zero_risk["kpis"] = {
            "gross_exposure_pct": "0.0%",
            "gross_dollar": "$0",
            "net_directional_bias_pct": "0.0%",
            "leverage_multiple": "0.00×",
            "var_display": "0.00% / 0.00%",
            "var_95_dollar": "$0",
            "var_99_dollar": "$0",
            "var_subtext": f"Awaiting demo start — no positions deployed on ${base_nav:,.0f} NAV.",
        }
        engine.risk_snapshots.insert(0, day_zero_risk)
        for idx_r, rsnap in enumerate(engine.risk_snapshots):
            rsnap["day_index"] = idx_r

    print(
        f"[INFO] Prepended Day 0 baseline ({pre_date}, ${base_nav:,.0f}, 0 trades). "
        f"Total playback steps: {engine.total_days}"
    )


def load_snapshots_into_memory() -> None:
    # 1. Ingest Quantitative Risk Snapshots (Module 02)
    risk_candidates = [
        "risk_snapshots_2024.json",
        os.path.join("data", "risk_snapshots_2024.json"),
        os.path.join("public", "data", "risk_snapshots_2024.json"),
        os.path.join("..", "risk_snapshots_2024.json"),
    ]
    for path in risk_candidates:
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                engine.risk_snapshots = json.load(f)
            print(f"[INFO] Loaded {len(engine.risk_snapshots)} risk snapshots from {path}")
            break

    # 2. Ingest Capital Governance & Portfolio Snapshots (Module 01)
    portfolio_candidates = [
        "portfolio_snapshots.json",
        os.path.join("data", "portfolio_snapshots.json"),
        os.path.join("public", "data", "portfolio_snapshots.json"),
        os.path.join("..", "portfolio_snapshots.json"),
    ]
    for path in portfolio_candidates:
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                engine.portfolio_snapshots = json.load(f)
            print(f"[INFO] Loaded {len(engine.portfolio_snapshots)} portfolio snapshots from {path}")
            break

    # 3. Ingest full client-safe Trade History & single Equity Curve
    history_candidates = [
        "trade_history.json",
        os.path.join("data", "trade_history.json"),
        os.path.join("public", "data", "trade_history.json"),
        os.path.join("..", "trade_history.json"),
    ]
    for path in history_candidates:
        if os.path.exists(path):
            with open(path, "r", encoding="utf-8") as f:
                payload = json.load(f)
            engine.trade_meta = payload.get("meta", {})
            engine.trade_history = payload.get("trades", [])
            engine.equity_curve = payload.get("equity_curve", [])
            print(
                f"[INFO] Loaded {len(engine.trade_history)} closed trades "
                f"({engine.trade_meta.get('start_date')} -> {engine.trade_meta.get('end_date')}) from {path}"
            )
            break

    prepend_prestart_day_zero()


async def eod_ticker_background_loop() -> None:
    while True:
        if engine.is_playing and engine.total_days > 0:
            engine.current_index = (engine.current_index + 1) % engine.total_days
        await asyncio.sleep(engine.speed_seconds)


@asynccontextmanager
async def lifespan(app: FastAPI):
    load_snapshots_into_memory()
    ticker_task = asyncio.create_task(eod_ticker_background_loop())
    yield
    ticker_task.cancel()


app = FastAPI(
    title="QuantLensAI Quantitative Risk & Performance Engine",
    version="2.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://quantlensai.com",
        "https://www.quantlensai.com",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)


@app.get("/")
def root():
    return {
        "service": "QuantLensAI Quantitative Risk & Performance Engine",
        "investor_dashboard": "http://localhost:8000/dashboard",
        "risk_monitoring_console": "http://localhost:8000/risk-monitoring",
        "client_reporting": "http://localhost:8000/reporting",  # <--- ADD THIS LINE
        "admin_console": "http://localhost:8000/admin",
        "api_endpoints": {
            "portfolio_current": "http://localhost:8000/api/portfolio/current",
            "risk_current": "http://localhost:8000/api/risk/current",
            "admin_state": "http://localhost:8000/api/admin/state"
        },
        "interactive_docs": "http://localhost:8000/docs"
    }


# =====================================================================
# API Telemetry & Playback Controller Endpoints
# =====================================================================


# =====================================================================
# FYP-Engine API connection (additive; playback/admin/risk unchanged)
# Env: FYP_ENGINE_API_URL, FYP_ENGINE_WEB_TOKEN (Render backend only).
# Optional: FYP_PORTAL_CAPITAL (default 10000),
#           FYP_ENGINE_BASE_CAPITAL (default 10000).
# When env is set, portfolio endpoints serve engine data (scaled);
# engine 503/unreachable -> honest pending zeros, never synthetic.
# When env is unset, legacy snapshot behaviour is untouched.
# =====================================================================

_engine_cache: Dict[str, Any] = {}

def _engine_configured() -> bool:
    return bool(os.environ.get("FYP_ENGINE_API_URL") and os.environ.get("FYP_ENGINE_WEB_TOKEN"))

def _engine_get(path: str) -> Optional[Dict[str, Any]]:
    now = time.time()
    hit = _engine_cache.get(path)
    if hit and now - hit[0] < 30:
        return hit[1]
    url = os.environ["FYP_ENGINE_API_URL"].rstrip("/") + path
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {os.environ['FYP_ENGINE_WEB_TOKEN']}",
        "Accept": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None
    _engine_cache[path] = (now, data)
    return data

def _engine_scale() -> tuple[float, float]:
    portal = float(os.environ.get("FYP_PORTAL_CAPITAL", "10000"))
    base = float(os.environ.get("FYP_ENGINE_BASE_CAPITAL", "10000"))
    return portal, (portal / base if base else 1.0)

def _engine_trade_rows() -> Optional[List[Dict[str, Any]]]:
    rows, cursor = [], None
    for _ in range(20):
        q = "/trades?limit=1000" + (f"&cursor={cursor}" if cursor else "")
        page = _engine_get(q)
        if page is None:
            return None
        rows.extend(page.get("trades", []))
        cursor = page.get("next_cursor")
        if not cursor:
            break
    portal, scale = _engine_scale()
    out, cum = [], 0.0
    for i, tr in enumerate(rows, 1):
        pnl = round(float(tr.get("pnl_usd") or 0.0) * scale, 2)
        cum = round(cum + pnl, 2)
        ts = str(tr.get("exit_ts") or tr.get("entry_ts") or "")
        out.append({
            "trade_num": i,
            "date": ts[:10],
            "timestamp": ts,
            "symbol": tr.get("symbol"),
            "realized_pnl": pnl,
            "balance": round(portal + cum, 2),
            "roi_pct": round((cum / portal) * 100.0, 2) if portal else 0.0,
            "pnl_display": (f"+${pnl:,.2f}" if pnl >= 0 else f"-${abs(pnl):,.2f}"),
            "is_positive": pnl >= 0,
        })
    return out

def _engine_portfolio_data() -> Optional[Dict[str, Any]]:
    metrics = _engine_get("/metrics")
    rows = _engine_trade_rows()
    if metrics is None or rows is None:
        return None
    portal, scale = _engine_scale()
    pnl = round(float(metrics.get("pnl_usd") or 0.0) * scale, 2)
    balance = round(portal + pnl, 2)
    roi = round((pnl / portal) * 100.0, 2) if portal else 0.0
    today = datetime.datetime.now(datetime.timezone.utc).date()
    curve = [{"trade_num": 0, "balance": portal, "pnl": 0.0, "roi_pct": 0.0}]
    curve += [{"trade_num": r["trade_num"], "balance": r["balance"],
               "pnl": r["realized_pnl"], "roi_pct": r["roi_pct"]} for r in rows]
    return {
        "day_index": 0,
        "date": today.isoformat(),
        "display_date": today.strftime("%b %d, %Y"),
        "formatted_day": "Live",
        "trade_occurred_today": bool(rows and rows[-1]["date"] == today.isoformat()),
        "total_closed_trades_count": int(metrics.get("closed_trades") or len(rows)),
        "kpis": {
            "invested_capital": f"${portal:,.0f}",
            "invested_capital_num": portal,
            "current_balance": f"${balance:,.0f}",
            "current_balance_exact": f"${balance:,.2f}",
            "current_balance_num": balance,
            "net_realized_pnl": (f"+${pnl:,.0f}" if pnl >= 0 else f"-${abs(pnl):,.0f}"),
            "net_realized_pnl_exact": (f"+${pnl:,.2f}" if pnl >= 0 else f"-${abs(pnl):,.2f}"),
            "net_realized_pnl_num": pnl,
            "total_roi_pct": f"{roi:+.2f}%",
            "total_roi_num": roi,
        },
        "rolling_trades": list(reversed(rows[-10:])),
        "equity_curve": curve,
        "source": "fyp-engine",
    }

def _pending_portfolio_data() -> Dict[str, Any]:
    portal, _ = _engine_scale()
    today = datetime.datetime.now(datetime.timezone.utc).date()
    return {
        "day_index": 0, "date": today.isoformat(),
        "display_date": today.strftime("%b %d, %Y"),
        "formatted_day": "Pending", "trade_occurred_today": False,
        "total_closed_trades_count": 0,
        "kpis": {
            "invested_capital": f"${portal:,.0f}", "invested_capital_num": portal,
            "current_balance": f"${portal:,.0f}",
            "current_balance_exact": f"${portal:,.2f}",
            "current_balance_num": portal,
            "net_realized_pnl": "+$0", "net_realized_pnl_exact": "+$0.00",
            "net_realized_pnl_num": 0.0,
            "total_roi_pct": "+0.00%", "total_roi_num": 0.0,
        },
        "rolling_trades": [],
        "equity_curve": [{"trade_num": 0, "balance": portal, "pnl": 0.0, "roi_pct": 0.0}],
        "source": "fyp-engine-pending",
    }

@app.get("/api/portfolio/current")
def get_current_portfolio_snapshot():
    if _engine_configured():
        data = _engine_portfolio_data() or _pending_portfolio_data()
        return {"status": "success", "is_playing": False,
                "speed_seconds": engine.speed_seconds, "current_index": 0,
                "total_days": 1, "data": data}
    snap = engine.current_portfolio_snapshot
    if not snap:
        raise HTTPException(status_code=503, detail="Portfolio snapshots not loaded.")
    payload_data = dict(snap)
    if "equity_curve" not in payload_data and engine.equity_curve:
        count = int(payload_data.get("total_closed_trades_count", 0))
        payload_data["equity_curve"] = engine.equity_curve[: count + 1]
    return {
        "status": "success",
        "is_playing": engine.is_playing,
        "speed_seconds": engine.speed_seconds,
        "current_index": engine.current_index,
        "total_days": engine.total_days,
        "data": payload_data
    }


@app.get("/api/risk/current")
def get_current_risk_snapshot():
    snap = engine.current_risk_snapshot
    if not snap:
        raise HTTPException(status_code=503, detail="Risk snapshots not loaded.")
    return {
        "status": "success",
        "is_playing": engine.is_playing,
        "speed_seconds": engine.speed_seconds,
        "current_index": engine.current_index,
        "total_days": engine.total_days,
        "data": snap
    }


@app.get("/api/admin/state")
def get_admin_state():
    risk_snap = engine.current_risk_snapshot
    port_snap = engine.current_portfolio_snapshot
    return {
        "is_playing": engine.is_playing,
        "current_index": engine.current_index,
        "total_days": engine.total_days,
        "speed_seconds": engine.speed_seconds,
        "date": risk_snap["date"] if risk_snap else (port_snap["date"] if port_snap else "N/A"),
        "display_date": risk_snap["display_date"] if risk_snap else (port_snap["display_date"] if port_snap else "N/A"),
        "day_label": risk_snap["formatted_day"] if risk_snap else (port_snap["formatted_day"] if port_snap else "N/A"),
        "current_balance": port_snap["kpis"]["current_balance"] if port_snap else "$100,000",
        "total_roi_pct": port_snap["kpis"]["total_roi_pct"] if port_snap else "+0.00%",
        "total_trades": port_snap["total_closed_trades_count"] if port_snap else 0,
        "total_trades_available": len(engine.trade_history),
        "start_date": engine.trade_meta.get("start_date"),
        "end_date": engine.trade_meta.get("end_date"),
        "years": engine.trade_meta.get("years", []),
        "symbols": engine.trade_meta.get("symbols", [])
    }


@app.post("/api/admin/toggle")
def toggle_playback():
    engine.is_playing = not engine.is_playing
    return {"status": "ok", "is_playing": engine.is_playing}


@app.post("/api/admin/seek")
def seek_day(day_index: int = Query(..., ge=0)):
    if day_index >= engine.total_days:
        raise HTTPException(status_code=400, detail="Invalid day index.")
    engine.current_index = day_index
    return {"status": "ok", "current_index": engine.current_index}


@app.post("/api/admin/speed")
def set_speed(seconds: float = Query(..., ge=0.05, le=10.0)):
    engine.speed_seconds = seconds
    return {"status": "ok", "speed_seconds": engine.speed_seconds}


@app.post("/api/admin/reset")
def reset_to_start():
    engine.is_playing = False
    engine.current_index = 0
    return {"status": "ok", "current_index": 0, "is_playing": False}




# =====================================================================
# Trade History Filter & Client-Safe CSV Export Endpoints
# =====================================================================

def _validate_iso_date(value: Optional[str], field_name: str) -> Optional[str]:
    if not value:
        return None
    val = value.strip()
    try:
        datetime.date.fromisoformat(val)
    except ValueError:
        raise HTTPException(status_code=400, detail=f"Invalid {field_name}; expected YYYY-MM-DD.")
    return val


def _csv_safe_text(val: Any) -> str:
    s = str(val)
    return ("'" + s) if s and s[0] in ("=", "+", "-", "@", "\t", "\r") else s


def _filter_trades(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    symbol: Optional[str] = None,
    source_rows: Optional[List[Dict[str, Any]]] = None,
) -> tuple[List[Dict[str, Any]], Optional[str], Optional[str], str]:
    s_date = _validate_iso_date(start_date, "start_date")
    e_date = _validate_iso_date(end_date, "end_date")
    if s_date and e_date and s_date > e_date:
        raise HTTPException(status_code=400, detail="start_date must be on or before end_date.")

    sym_filter = (symbol or "ALL").strip().upper()
    rows = source_rows if source_rows is not None else engine.trade_history
    if s_date:
        rows = [t for t in rows if t.get("date", "") >= s_date]
    if e_date:
        rows = [t for t in rows if t.get("date", "") <= e_date]
    if sym_filter and sym_filter != "ALL":
        rows = [t for t in rows if str(t.get("symbol", "")).upper() == sym_filter]

    return rows, s_date, e_date, sym_filter


def _fmt_usd(val: float) -> str:
    return f"+${val:,.2f}" if val >= 0 else f"-${abs(val):,.2f}"


@app.get("/api/portfolio/trades")
def get_filtered_trades(
    start_date: Optional[str] = Query(None, description="Inclusive start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="Inclusive end date (YYYY-MM-DD)"),
    symbol: Optional[str] = Query("ALL", description="Clean symbol ticker or ALL"),
    order: str = Query("desc", pattern="^(asc|desc)$"),
):
    engine_rows = _engine_trade_rows() if _engine_configured() else None
    if engine_rows is None and _engine_configured():
        engine_rows = []
    if engine_rows is None and not engine.trade_history:
        raise HTTPException(status_code=503, detail="Trade history not loaded. Run generate_portfolio_snapshots.py.")

    filtered, s_date, e_date, sym_filter = _filter_trades(start_date, end_date, symbol, source_rows=engine_rows)
    ordered = list(reversed(filtered)) if order == "desc" else list(filtered)

    count = len(filtered)
    net_pnl = round(sum(float(t["realized_pnl"]) for t in filtered), 2)
    wins = sum(1 for t in filtered if float(t["realized_pnl"]) > 0)
    losses = sum(1 for t in filtered if float(t["realized_pnl"]) < 0)
    win_rate = round((wins / count) * 100.0, 2) if count else 0.0
    best_val = max((float(t["realized_pnl"]) for t in filtered), default=0.0)
    worst_val = min((float(t["realized_pnl"]) for t in filtered), default=0.0)
    base_nav = float(engine.trade_meta.get("starting_capital", 100000.0))

    return {
        "status": "success",
        "meta": {
            "available_start_date": engine.trade_meta.get("start_date"),
            "available_end_date": engine.trade_meta.get("end_date"),
            "total_available_trades": len(engine_rows) if engine_rows is not None else len(engine.trade_history),
            "years": engine.trade_meta.get("years", []),
            "symbols": engine.trade_meta.get("symbols", []),
            "applied_start_date": s_date or engine.trade_meta.get("start_date"),
            "applied_end_date": e_date or engine.trade_meta.get("end_date"),
            "applied_symbol": sym_filter,
        },
        "summary": {
            "trade_count": count,
            "net_pnl": net_pnl,
            "net_pnl_display": _fmt_usd(net_pnl),
            "wins": wins,
            "losses": losses,
            "win_rate_pct": win_rate,
            "best_trade": round(best_val, 2),
            "best_trade_display": _fmt_usd(best_val) if count else "$0.00",
            "worst_trade": round(worst_val, 2),
            "worst_trade_display": _fmt_usd(worst_val) if count else "$0.00",
            "roi_pct_on_principal": round((net_pnl / base_nav) * 100.0, 2) if base_nav else 0.0,
        },
        "trades": ordered,
    }


@app.get("/api/portfolio/trades/export")
def export_filtered_trades_csv(
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    symbol: Optional[str] = Query("ALL"),
):
    engine_rows = _engine_trade_rows() if _engine_configured() else None
    if engine_rows is None and _engine_configured():
        engine_rows = []
    if engine_rows is None and not engine.trade_history:
        raise HTTPException(status_code=503, detail="Trade history not loaded.")

    filtered, s_date, e_date, sym_filter = _filter_trades(start_date, end_date, symbol, source_rows=engine_rows)
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow([
        "Trade_Number",
        "Timestamp_UTC",
        "Symbol",
        "Realized_PnL_USD",
        "Cumulative_Balance_USD",
        "Cumulative_ROI_Pct",
    ])
    for t in filtered:
        writer.writerow([
            int(t["trade_num"]),
            _csv_safe_text(t["timestamp"]),
            _csv_safe_text(t["symbol"]),
            f"{float(t['realized_pnl']):.2f}",
            f"{float(t['balance']):.2f}",
            f"{float(t['roi_pct']):.2f}",
        ])

    s_label = re.sub(r"[^0-9-]", "", s_date or str(engine.trade_meta.get("start_date", "start")))
    e_label = re.sub(r"[^0-9-]", "", e_date or str(engine.trade_meta.get("end_date", "end")))
    sym_label = re.sub(r"[^A-Za-z0-9_-]", "", sym_filter) or "ALL"
    filename = f"quantlensai_trades_{sym_label}_{s_label}_to_{e_label}.csv"

    return StreamingResponse(
        iter([buf.getvalue().encode("utf-8")]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# =====================================================================
# MODULE 01: Client Performance Dashboard (/dashboard)
# =====================================================================

@app.get("/dashboard", response_class=HTMLResponse)
def serve_dashboard_page():
    html_content = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>QuantLensAI | Client Performance Dashboard</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: #F8FAFC;
      color: #0F172A;
      -webkit-font-smoothing: antialiased;
    }
    .font-mono {
      font-family: 'JetBrains Mono', monospace;
    }
  </style>
</head>
<body class="min-h-screen p-4 md:p-8 flex flex-col items-center">
  <div class="w-full max-w-6xl space-y-6">

    <!-- COMPONENT 1: Top Capital Governance Metric Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      
      <!-- Invested Capital -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#6366F1] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Invested Capital</span>
          <div id="kpiInvestedCapital" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            $100,000
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          Principal deposited by client.
        </p>
      </div>

      <!-- Current Balance -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#0284C7] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Current Balance</span>
          <div id="kpiCurrentBalance" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            $100,000
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          Live, compounded equity balance updated at every trade exit.
        </p>
      </div>

      <!-- Net Realized PnL -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#10B981] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Net Realized PnL</span>
          <div id="kpiNetPnl" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            +$0
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          <span class="font-serif italic font-semibold text-slate-600">Current Balance − Invested Capital</span> cumulative earnings.
        </p>
      </div>

      <!-- Total ROI Percentage -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#F43F5E] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total ROI Percentage</span>
          <div id="kpiTotalRoi" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            +0.00%
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          All-time compounded percentage yield on starting deposit.
        </p>
      </div>

    </div>

    <!-- COMPONENT 2: Interactive Equity Progression Curve -->
    <div class="bg-white rounded-lg border border-slate-200 shadow-sm p-6 space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <h2 class="text-sm font-bold text-slate-900 uppercase tracking-wider">
          Interactive Equity Progression Curve (Compounded Trade-by-Trade Growth)
        </h2>
        <div class="flex flex-wrap items-center gap-4 text-[11px] font-medium text-slate-600">
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full bg-[#0284C7]"></span>
            <span>Compounded Client Equity ($)</span>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full bg-[#94A3B8]"></span>
            <span>Baseline Principal ($100k)</span>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 rounded-full bg-[#10B981]"></span>
            <span>Closed Trade Exit Point</span>
          </div>
        </div>
      </div>

      <!-- Scalable SVG Vector Chart Container -->
      <div class="w-full overflow-x-auto">
        <svg id="equityProgressionSvg" viewBox="0 0 900 280" class="w-full h-auto min-w-[700px] select-none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="equityGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0284C7" stop-opacity="0.22" />
              <stop offset="100%" stop-color="#0284C7" stop-opacity="0.01" />
            </linearGradient>
          </defs>

          <!-- Grid Background & Y-Axis Labels -->
          <!-- $126k -->
          <line x1="65" y1="30" x2="865" y2="30" stroke="#F1F5F9" stroke-width="1.5" />
          <text x="15" y="34" fill="#94A3B8" font-size="11" font-weight="600" font-family="'JetBrains Mono', monospace">$126k</text>

          <!-- $118k -->
          <line x1="65" y1="91" x2="865" y2="91" stroke="#F1F5F9" stroke-width="1.5" />
          <text x="15" y="95" fill="#94A3B8" font-size="11" font-weight="600" font-family="'JetBrains Mono', monospace">$118k</text>

          <!-- $110k -->
          <line x1="65" y1="153" x2="865" y2="153" stroke="#F1F5F9" stroke-width="1.5" />
          <text x="15" y="157" fill="#94A3B8" font-size="11" font-weight="600" font-family="'JetBrains Mono', monospace">$110k</text>

          <!-- $100k Baseline (Dashed Anchor) -->
          <line x1="65" y1="230" x2="865" y2="230" stroke="#94A3B8" stroke-dasharray="5,5" stroke-width="1.5" />
          <text x="15" y="234" fill="#475569" font-size="11" font-weight="700" font-family="'JetBrains Mono', monospace">$100k</text>

          <!-- Dynamic Polygon & Path (rendered via JS) -->
          <polygon id="svgAreaFill" points="65,230 65,230" fill="url(#equityGradient)" />
          <path id="svgCurvePath" d="M65,230" fill="none" stroke="#0284C7" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />

          <!-- Dynamic Markers & Callouts Group -->
          <g id="svgMarkersGroup"></g>

          <!-- X-Axis Labels -->
          <text x="65" y="260" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">Deployment</text>
          <text x="238" y="260" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">Trade #5</text>
          <text x="412" y="260" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">Trade #10</text>
          <text x="586" y="260" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">Trade #15</text>
          <text x="760" y="260" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">Trade #20</text>
          <text x="865" y="260" text-anchor="end" fill="#0284C7" font-size="11" font-weight="700">Current Exit</text>
        </svg>
      </div>
    </div>

    <!-- COMPONENT 3: Rolling 10 Closed Trades Table -->
    <div class="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 gap-2">
        <h2 class="text-sm font-bold text-slate-900 uppercase tracking-wider">
          Rolling 10 Closed Trades Table
        </h2>
        <span class="text-xs font-bold text-[#0284C7] tracking-wide">
          FIFO Reverse Chronological
        </span>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              <th class="py-3 px-6">Symbol</th>
              <th class="py-3 px-6 text-center">Timestamp (UTC)</th>
              <th class="py-3 px-6 text-right">Realized PnL</th>
            </tr>
          </thead>
          <tbody id="tradesTableBody" class="divide-y divide-slate-100 text-xs text-slate-700">
            <!-- 10 Dynamic Rows Pre-rendered via JS -->
          </tbody>
        </table>
      </div>

      <div class="px-6 py-3 bg-slate-50/50 border-t border-slate-200">
        <p class="text-[11px] text-slate-500 italic leading-relaxed">
          <strong class="font-semibold text-slate-600 not-italic">Ledger Rule:</strong> Displays the fund's 10 most recent trade exits. New exits prepend dynamically at the top while the 11th record drops off the active window.
        </p>
      </div>
    </div>

  </div>

  <!-- Real-Time Synchronized State Poller & Curve Renderer -->
  <script>
    const SVG_LEFT = 65;
    const SVG_WIDTH = 800;
    const SVG_TOP = 30;
    const SVG_HEIGHT = 200;
    let Y_MIN = 95000.0;
    let Y_MAX = 126000.0;
    let TOTAL_TRADES_SCALE = 1;

    function mapCoordinate(tradeNum, balance) {
      const x = SVG_LEFT + (Math.min(tradeNum, TOTAL_TRADES_SCALE) / TOTAL_TRADES_SCALE) * SVG_WIDTH;
      const normY = Math.max(0, Math.min(1, (balance - Y_MIN) / (Y_MAX - Y_MIN)));
      const y = (SVG_TOP + SVG_HEIGHT) - (normY * SVG_HEIGHT);
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }

    async function updateDashboard() {
      try {
        const response = await fetch('/api/portfolio/current');
        if (!response.ok) return;
        const result = await response.json();
        if (!result || !result.data) return;

        const data = result.data;
        const kpis = data.kpis;
        const trades = data.rolling_trades || [];
        const curve = data.equity_curve || [];

        // 1. Synchronize Top KPI Cards
        if (kpis) {
          if (document.getElementById('kpiInvestedCapital')) {
            document.getElementById('kpiInvestedCapital').innerText = kpis.invested_capital;
          }
          if (document.getElementById('kpiCurrentBalance')) {
            document.getElementById('kpiCurrentBalance').innerText = kpis.current_balance;
          }
          if (document.getElementById('kpiNetPnl')) {
            document.getElementById('kpiNetPnl').innerText = kpis.net_realized_pnl;
            document.getElementById('kpiNetPnl').className = kpis.net_realized_pnl_num >= 0 
              ? "text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono" 
              : "text-3xl font-extrabold text-rose-600 tracking-tight mt-1.5 mb-1.5 font-mono";
          }
          if (document.getElementById('kpiTotalRoi')) {
            document.getElementById('kpiTotalRoi').innerText = kpis.total_roi_pct;
            document.getElementById('kpiTotalRoi').className = kpis.total_roi_num >= 0 
              ? "text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono" 
              : "text-3xl font-extrabold text-rose-600 tracking-tight mt-1.5 mb-1.5 font-mono";
          }
        }

        // 2. Synchronize Interactive Equity Progression Vector Curve
        if (curve.length > 0) {
          TOTAL_TRADES_SCALE = Math.max(1, curve[curve.length - 1].trade_num);
          const balances = curve.map(p => p.balance);
          const bMin = Math.min(...balances);
          const bMax = Math.max(...balances);
          const pad = Math.max(1000, (bMax - bMin) * 0.08);
          Y_MIN = Math.floor(bMin - pad);
          Y_MAX = Math.ceil(bMax + pad);
          let pathD = "";
          let polyPoints = [`${SVG_LEFT},${SVG_TOP + SVG_HEIGHT}`];
          let markersHtml = "";

          curve.forEach((pt, idx) => {
            const coords = mapCoordinate(pt.trade_num, pt.balance);
            if (idx === 0) {
              pathD = `M${coords.x},${coords.y}`;
            } else {
              pathD += ` L${coords.x},${coords.y}`;
            }
            polyPoints.push(`${coords.x},${coords.y}`);

            // Deployment marker badge
            if (idx === 0) {
              markersHtml += `
                <circle cx="${coords.x}" cy="${coords.y}" r="4.5" fill="#0F172A" stroke="#FFFFFF" stroke-width="2" />
                <rect x="${coords.x + 8}" y="${coords.y - 20}" width="118" height="20" rx="4" fill="#0F172A" />
                <text x="${coords.x + 67}" y="${coords.y - 6}" fill="#FFFFFF" font-size="10" font-weight="700" font-family="'JetBrains Mono', monospace" text-anchor="middle">Initial Capital: $100k</text>
              `;
            } else {
              // Intermediate trade dots
              const isLatest = (idx === curve.length - 1);
              const dotColor = isLatest ? "#10B981" : (pt.pnl < 0 ? "#F43F5E" : "#0284C7");
              markersHtml += `<circle cx="${coords.x}" cy="${coords.y}" r="${isLatest ? 5.5 : 3.5}" fill="${dotColor}" stroke="#FFFFFF" stroke-width="1.5" />`;

              // Drawdown badge callout on notable intermediate loss (e.g. Trade #4)
              if (pt.trade_num === 4 && !isLatest) {
                markersHtml += `
                  <rect x="${coords.x - 48}" y="${coords.y - 28}" width="96" height="18" rx="4" fill="#FFF1F2" stroke="#FECDD3" stroke-width="1" />
                  <text x="${coords.x}" y="${coords.y - 15}" fill="#E11D48" font-size="9.5" font-weight="700" font-family="'JetBrains Mono', monospace" text-anchor="middle">Trade #4: -$331</text>
                `;
              }

              // Live Compounded Header Badge for current head
              if (isLatest && pt.trade_num > 0) {
                const badgeText = `Live Compounded: $${pt.balance.toLocaleString(undefined, {maximumFractionDigits:0})} (+${pt.roi_pct.toFixed(1)}%)`;
                const badgeWidth = 205;
                const badgeX = Math.min(865 - badgeWidth, coords.x - (badgeWidth / 2));
                markersHtml += `
                  <rect x="${badgeX}" y="${coords.y - 26}" width="${badgeWidth}" height="20" rx="4" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1" />
                  <text x="${badgeX + (badgeWidth / 2)}" y="${coords.y - 12}" fill="#065F46" font-size="10.5" font-weight="800" font-family="'JetBrains Mono', monospace" text-anchor="middle">${badgeText}</text>
                `;
              }
            }
          });

          const lastPt = curve[curve.length - 1];
          const lastCoords = mapCoordinate(lastPt.trade_num, lastPt.balance);
          polyPoints.push(`${lastCoords.x},${SVG_TOP + SVG_HEIGHT}`);

          document.getElementById('svgCurvePath').setAttribute('d', pathD);
          document.getElementById('svgAreaFill').setAttribute('points', polyPoints.join(" "));
          document.getElementById('svgMarkersGroup').innerHTML = markersHtml;
        }

        // 3. Synchronize Rolling 10 FIFO Closed Trades Table
        const tbody = document.getElementById('tradesTableBody');
        if (tbody && trades.length > 0) {
          let rowsHtml = "";
          trades.forEach(t => {
            const isPositive = t.is_positive;
            const pnlColorClass = isPositive ? "text-[#059669]" : "text-[#E11D48]";
            rowsHtml += `
              <tr class="hover:bg-slate-50/50 transition-colors">
                <td class="py-3 px-6 font-bold text-slate-900 font-mono tracking-tight">${t.symbol}</td>
                <td class="py-3 px-6 text-center text-slate-500 font-mono text-xs">${t.timestamp}</td>
                <td class="py-3 px-6 text-right font-extrabold font-mono ${pnlColorClass} text-[13px]">${t.pnl_display}</td>
              </tr>
            `;
          });
          tbody.innerHTML = rowsHtml;
        }

      } catch (err) {
        console.error("Module 01 Dashboard synchronization error:", err);
      }
    }

    setInterval(updateDashboard, 250);
    updateDashboard();
  </script>
</body>
</html>
"""
    return HTMLResponse(content=html_content)


# =====================================================================
# MODULE 02: Quantitative Risk Monitoring Console (/risk-monitoring)
# =====================================================================

@app.get("/risk-monitoring", response_class=HTMLResponse)
def serve_risk_monitoring_page():
    html_content = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>QuantLensAI | Quantitative Risk Monitoring</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background-color: #F8FAFC;
      color: #0F172A;
      -webkit-font-smoothing: antialiased;
    }
    .font-mono {
      font-family: 'JetBrains Mono', monospace;
    }
  </style>
</head>
<body class="min-h-screen p-4 md:p-8 flex flex-col items-center">
  <div class="w-full max-w-6xl space-y-6">

    <!-- COMPONENT 1: Top Exposure & Risk Metric Cards -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      
      <!-- Gross Market Exposure -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#6366F1] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Gross Market Exposure</span>
          <div id="kpiGrossExposure" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            142.5%
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          <span class="font-serif italic font-semibold text-slate-600">∑|Long| + ∑|Short|</span> (<strong id="kpiGrossDollar" class="font-mono text-slate-700">$142,500</strong>) total active capital committed across all venues.
        </p>
      </div>

      <!-- Net Directional Bias -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#0284C7] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Net Directional Bias</span>
          <div id="kpiNetBias" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            +4.2%
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          <span class="font-serif italic font-semibold text-slate-600">∑Long − ∑Short</span> confirming systematic market-neutral posture.
        </p>
      </div>

      <!-- Leverage Multiple -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#F43F5E] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Leverage Multiple</span>
          <div id="kpiLeverage" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            1.42×
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          Strict compliance buffer against the 2.50× institutional ceiling.
        </p>
      </div>

      <!-- 1-Day VaR (95% / 99%) -->
      <div class="bg-white rounded-lg border border-slate-200 border-t-[3px] border-t-[#10B981] p-5 shadow-sm flex flex-col justify-between">
        <div>
          <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">1-Day VaR (95% / 99%)</span>
          <div id="kpiVarDisplay" class="text-3xl font-extrabold text-slate-900 tracking-tight mt-1.5 mb-1.5 font-mono">
            0.82% / 1.45%
          </div>
        </div>
        <p class="text-[12px] text-slate-500 leading-snug">
          Max expected 1-day loss: <strong id="kpiVar95" class="font-mono text-slate-700">-$820</strong> (95%) and <strong id="kpiVar99" class="font-mono text-slate-700">-$1,450</strong> (99%) on $100k NAV.
        </p>
      </div>

    </div>

    <!-- COMPONENT 2: Scenario Stress Testing Matrix -->
    <div class="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden">
      <div class="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 gap-2">
        <h2 class="text-sm font-bold text-slate-900 uppercase tracking-wider">
          Scenario Stress Testing (Black Swan Crash Simulation Matrix)
        </h2>
        <span class="text-xs font-bold text-[#DC2626] tracking-wide">
          Overnight Historical Replay Shocks
        </span>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50/75 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              <th class="py-3 px-6">Historical Shock Scenario</th>
              <th class="py-3 px-6">Simulated Market Vector</th>
              <th class="py-3 px-6 text-center">Client Impact ($100K)</th>
              <th class="py-3 px-6 text-center">Solvency & Margin</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-xs text-slate-700">
            <!-- Row 1: COVID -->
            <tr class="hover:bg-slate-50/50 transition-colors">
              <td class="py-3.5 px-6">
                <div class="font-bold text-slate-900">2020 COVID Liquidity Crisis</div>
                <div class="text-[11px] text-slate-400 mt-0.5">Global liquidity squeeze & margin deleveraging</div>
              </td>
              <td class="py-3.5 px-6 text-slate-600 font-medium">
                Equities -12.4%, FX Vol +85%, Spread Dislocation
              </td>
              <td id="impactCovid" class="py-3.5 px-6 text-center font-extrabold text-slate-900 font-mono">
                -$3,850.00
              </td>
              <td class="py-3.5 px-6 text-center">
                <span id="solvencyCovid" class="inline-block px-3 py-1 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-bold tracking-tight">
                  Solvent (310% Buffer)
                </span>
              </td>
            </tr>

            <!-- Row 2: Lehman -->
            <tr class="hover:bg-slate-50/50 transition-colors">
              <td class="py-3.5 px-6">
                <div class="font-bold text-slate-900">2008 Lehman Credit Shock</div>
                <div class="text-[11px] text-slate-400 mt-0.5">Counterparty freeze & rapid flight to cash</div>
              </td>
              <td class="py-3.5 px-6 text-slate-600 font-medium">
                Interbank Freeze, High-Yield Spreads +400bps
              </td>
              <td id="impactLehman" class="py-3.5 px-6 text-center font-extrabold text-slate-900 font-mono">
                -$5,100.00
              </td>
              <td class="py-3.5 px-6 text-center">
                <span id="solvencyLehman" class="inline-block px-3 py-1 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-bold tracking-tight">
                  Resilient (No Call)
                </span>
              </td>
            </tr>

            <!-- Row 3: VIX Spike -->
            <tr class="hover:bg-slate-50/50 transition-colors">
              <td class="py-3.5 px-6">
                <div class="font-bold text-slate-900">Rapid Volatility Spike (VIX > 65)</div>
                <div class="text-[11px] text-slate-400 mt-0.5">Implied volatility explosion & gap openings</div>
              </td>
              <td class="py-3.5 px-6 text-slate-600 font-medium">
                Options Skew Inversion, Volatility 3.2x Spike
              </td>
              <td id="impactVix" class="py-3.5 px-6 text-center font-extrabold text-slate-900 font-mono">
                -$2,400.00
              </td>
              <td class="py-3.5 px-6 text-center">
                <span id="solvencyVix" class="inline-block px-3 py-1 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-bold tracking-tight">
                  Vega Hedged
                </span>
              </td>
            </tr>

            <!-- Row 4: Tech Flash -->
            <tr class="hover:bg-slate-50/50 transition-colors">
              <td class="py-3.5 px-6">
                <div class="font-bold text-slate-900">2024 Tech Flash Deleveraging</div>
                <div class="text-[11px] text-slate-400 mt-0.5">Algorithmic cascading stop-out cascade</div>
              </td>
              <td class="py-3.5 px-6 text-slate-600 font-medium">
                Nasdaq -6.5% Intraday, Liquidity Gap
              </td>
              <td id="impactTech" class="py-3.5 px-6 text-center font-extrabold text-slate-900 font-mono">
                -$1,750.00
              </td>
              <td class="py-3.5 px-6 text-center">
                <span id="solvencyTech" class="inline-block px-3 py-1 rounded bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] text-[11px] font-bold tracking-tight">
                  Circuit Breaker Safe
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="px-6 py-3 bg-slate-50/50 border-t border-slate-200">
        <p class="text-[11px] text-slate-500 italic leading-relaxed">
          <strong class="font-semibold text-slate-600 not-italic">Capital Solvency Guarantee:</strong> Stress models prove that under identical historical liquidity shocks, fund equity maintains excessive margin coverage without triggering broker liquidations or forced liquidations.
        </p>
      </div>
    </div>

    <!-- COMPONENT 3: Dual Forensic Governance Panels -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-6">

      <!-- Factor Attribution -->
      <div class="bg-white rounded-lg border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
            <h3 class="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Factor Attribution & Multi-Factor Risk
            </h3>
            <span class="text-[10px] font-extrabold text-[#6366F1] uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-50 border border-indigo-100">
              Barra-Style Model
            </span>
          </div>

          <ul class="space-y-3.5 text-xs text-slate-600 leading-relaxed">
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Systematic Factor Decomposition:</strong> Isolates performance into Market Beta (<span class="font-serif italic font-semibold">β = <span id="forensicBeta" class="font-mono font-bold text-slate-900">0.04</span></span>), Momentum (<span id="forensicMom" class="font-mono font-bold text-slate-900">+1.18σ</span>), and Carry (<span id="forensicCarry" class="font-mono font-bold text-slate-900">+0.32σ</span>) factor tilts versus genuine idiosyncratic alpha.
              </span>
            </li>
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Quant Alpha vs. Market Luck:</strong> Verifies statistically that returns (<span id="forensicAlpha" class="font-mono font-bold text-emerald-600">+15.0%</span> alpha, t-stat: <span id="forensicTStat" class="font-mono font-bold text-slate-800">2.88</span>, IR: <span id="forensicIR" class="font-mono font-bold text-slate-800">1.85</span>, Win Rate: <span id="forensicWin" class="font-mono font-bold text-slate-800">62.4%</span>) stem from predictive machine learning signals rather than passive macro tailwinds or unhedged beta.
              </span>
            </li>
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Factor Neutrality Mandate:</strong> Prevents style drift (<span id="forensicDrift" class="font-mono font-bold text-slate-800">0.03σ</span> variance bound) and unintended macro exposure concentrations during regime shifts.
              </span>
            </li>
          </ul>
        </div>
      </div>

      <!-- Liquidity Profile -->
      <div class="bg-white rounded-lg border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
        <div>
          <div class="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
            <h3 class="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Liquidity Profile & Days to Liquidate
            </h3>
            <span class="text-[10px] font-extrabold text-[#059669] uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 border border-emerald-100">
              Order Book Feasibility
            </span>
          </div>

          <ul class="space-y-3.5 text-xs text-slate-600 leading-relaxed">
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Order Book Depth & ADV:</strong> Evaluates position size against historical Average Daily Volume (ADV), maintaining average participation at <span id="liqAdv" class="font-mono font-bold text-slate-900">0.43%</span> (Peak: <span id="liqPeak" class="font-mono font-bold text-slate-900">1.12%</span>), strictly within the ≤ 5% maximum market participation cap.
              </span>
            </li>
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Orderly Exit Horizon (<span id="liqExit" class="font-mono font-bold text-slate-900">0.21 Days</span>):</strong> <span id="liqConv" class="font-mono font-bold text-slate-900">98.5%</span> of fund positions can be fully converted to USD within <span id="liqHours" class="font-mono font-bold text-slate-900">5.0 business hours</span> without adverse price impact.
              </span>
            </li>
            <li class="flex items-start gap-2">
              <span class="text-[#0284C7] font-bold select-none mt-0.5">■</span>
              <span>
                <strong class="font-semibold text-slate-900">Redemption Capital Protection:</strong> Proves capital can be extracted seamlessly during high-volume redemption cycles (Liquidation Slippage: <span id="liqSlippage" class="font-mono font-bold text-emerald-600">1.0 bps</span>, LCR: <span id="liqLcr" class="font-mono font-bold text-slate-900">419%</span>) without incurring slippage.
              </span>
            </li>
          </ul>
        </div>
      </div>

    </div>

  </div>

  <!-- Background Real-Time Poller -->
  <script>
    async function updateRiskDashboard() {
      try {
        const response = await fetch('/api/risk/current');
        if (!response.ok) return;
        const result = await response.json();
        if (!result || !result.data) return;

        const data = result.data;
        const kpis = data.kpis;
        const stress = data.stress_matrix;
        const forensics = data.forensics;
        const liquidity = data.liquidity;

        if (kpis) {
          if (document.getElementById('kpiGrossExposure')) document.getElementById('kpiGrossExposure').innerText = kpis.gross_exposure_pct;
          if (document.getElementById('kpiGrossDollar') && kpis.gross_dollar) document.getElementById('kpiGrossDollar').innerText = kpis.gross_dollar;
          if (document.getElementById('kpiNetBias')) document.getElementById('kpiNetBias').innerText = kpis.net_directional_bias_pct;
          if (document.getElementById('kpiLeverage')) document.getElementById('kpiLeverage').innerText = kpis.leverage_multiple;
          if (document.getElementById('kpiVarDisplay')) document.getElementById('kpiVarDisplay').innerText = kpis.var_display;
          if (document.getElementById('kpiVar95') && kpis.var_95_dollar) document.getElementById('kpiVar95').innerText = kpis.var_95_dollar;
          if (document.getElementById('kpiVar99') && kpis.var_99_dollar) document.getElementById('kpiVar99').innerText = kpis.var_99_dollar;
        }

        if (stress && stress.length >= 4) {
          if (document.getElementById('impactCovid')) document.getElementById('impactCovid').innerText = stress[0].client_impact_dollar;
          if (document.getElementById('solvencyCovid')) document.getElementById('solvencyCovid').innerText = stress[0].solvency_status;

          if (document.getElementById('impactLehman')) document.getElementById('impactLehman').innerText = stress[1].client_impact_dollar;
          if (document.getElementById('solvencyLehman')) document.getElementById('solvencyLehman').innerText = stress[1].solvency_status;

          if (document.getElementById('impactVix')) document.getElementById('impactVix').innerText = stress[2].client_impact_dollar;
          if (document.getElementById('solvencyVix')) document.getElementById('solvencyVix').innerText = stress[2].solvency_status;

          if (document.getElementById('impactTech')) document.getElementById('impactTech').innerText = stress[3].client_impact_dollar;
          if (document.getElementById('solvencyTech')) document.getElementById('solvencyTech').innerText = stress[3].solvency_status;
        }

        if (forensics) {
          if (document.getElementById('forensicBeta')) document.getElementById('forensicBeta').innerText = forensics.beta;
          if (document.getElementById('forensicMom')) document.getElementById('forensicMom').innerText = forensics.momentum_tilt;
          if (document.getElementById('forensicCarry')) document.getElementById('forensicCarry').innerText = forensics.carry_tilt;
          if (document.getElementById('forensicAlpha')) document.getElementById('forensicAlpha').innerText = forensics.alpha_pct;
          if (document.getElementById('forensicTStat')) document.getElementById('forensicTStat').innerText = forensics.t_stat;
          if (document.getElementById('forensicIR')) document.getElementById('forensicIR').innerText = forensics.info_ratio;
          if (document.getElementById('forensicWin')) document.getElementById('forensicWin').innerText = forensics.win_rate;
          if (document.getElementById('forensicDrift')) document.getElementById('forensicDrift').innerText = forensics.style_drift;
        }

        if (liquidity) {
          if (document.getElementById('liqAdv')) document.getElementById('liqAdv').innerText = liquidity.adv_part;
          if (document.getElementById('liqPeak')) document.getElementById('liqPeak').innerText = liquidity.peak_part;
          if (document.getElementById('liqExit')) document.getElementById('liqExit').innerText = liquidity.exit_days;
          if (document.getElementById('liqConv')) document.getElementById('liqConv').innerText = liquidity.conv_pct;
          if (document.getElementById('liqHours')) document.getElementById('liqHours').innerText = liquidity.hours_to_cash;
          if (document.getElementById('liqSlippage')) document.getElementById('liqSlippage').innerText = liquidity.slippage;
          if (document.getElementById('liqLcr')) document.getElementById('liqLcr').innerText = liquidity.lcr;
        }

      } catch (err) {
        console.error("Risk Dashboard synchronization error:", err);
      }
    }

    setInterval(updateRiskDashboard, 250);
    updateRiskDashboard();
  </script>
</body>
</html>
"""
    return HTMLResponse(content=html_content)

# =====================================================================
# MODULE 03: Client Reporting & Tier Sheets (/reporting)
# =====================================================================

@app.get("/reporting", response_class=HTMLResponse)
def serve_reporting_page():
    html_content = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>QuantLensAI | Quarterly Tier Sheets</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    tailwind.config = {
      theme: {
        extend: {
          colors: {
            brand: { emerald: '#10D692', cyan: '#1AD1D7' }
          }
        }
      }
    }
  </script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Inter', -apple-system, sans-serif; }
    .font-mono { font-family: 'JetBrains Mono', monospace; }
  </style>
</head>
<body class="min-h-screen bg-[#050A12] text-white">

  <div class="relative pb-20 pt-16 sm:pt-20">
    <!-- Ambient Background Glow -->
    <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <div class="absolute left-1/2 top-0 h-[400px] w-[800px] -translate-x-1/2 rounded-full opacity-20 blur-[130px]"
           style="background: radial-gradient(circle, #10D692 0%, #1AD1D7 50%, transparent 70%)"></div>
    </div>

    <div class="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      
      <!-- Page Header -->
      <div class="mb-12 border-b border-slate-800/80 pb-8">
        <span class="text-[11px] font-mono font-bold tracking-widest uppercase text-brand-cyan">Client Portal</span>
        <h1 class="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Quarterly Tier Sheets</h1>
        <p class="mt-4 max-w-2xl text-sm leading-relaxed text-slate-400">
          Access your secure, institutional-grade quarterly performance reports. Each tier sheet contains aggregated returns, risk gating summaries, and GMM cluster attribution analysis.
        </p>
      </div>

      <!-- Tier Sheets Grid -->
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-8">
        
        <!-- Sheet 1: Q3 2026 -->
        <div class="relative flex flex-col justify-between rounded-2xl border border-slate-700/60 bg-gradient-to-br from-[#0A1624]/90 to-[#050B12]/90 p-6 shadow-xl backdrop-blur-xl transition duration-300 hover:border-brand-emerald/50 hover:shadow-[0_0_20px_rgba(16,214,146,0.1)]">
          <div class="flex items-start justify-between">
            <div class="flex items-center gap-3">
              <div class="flex h-12 w-12 items-center justify-center rounded-xl border border-brand-emerald/30 bg-brand-emerald/10 text-brand-emerald">
                <svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <div>
                <h3 class="text-lg font-bold text-white">Q3 2026</h3>
                <p class="text-[11px] font-mono text-slate-400">Published: Oct 5, 2026</p>
              </div>
            </div>
            <span class="rounded border border-brand-emerald/40 bg-brand-emerald/10 px-2 py-1 font-mono text-[9px] font-bold tracking-widest uppercase text-brand-emerald shadow-[0_0_10px_rgba(16,214,146,0.2)]">New Release</span>
          </div>

          <div class="mt-6 grid grid-cols-3 gap-4 rounded-xl border border-slate-800/80 bg-[#04080F]/60 p-4">
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Net Return</p>
              <p class="mt-1 text-sm font-bold text-brand-emerald">+4.25%</p>
            </div>
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Max Drawdown</p>
              <p class="mt-1 text-sm font-bold text-white">-1.12%</p>
            </div>
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Sharpe Ratio</p>
              <p class="mt-1 text-sm font-bold text-white">2.1</p>
            </div>
          </div>

          <div class="mt-6 flex items-center gap-4 border-t border-slate-800/80 pt-5">
            <button class="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand-emerald px-4 py-2.5 text-sm font-bold text-[#050A12] transition hover:bg-brand-cyan shadow-[0_0_15px_rgba(16,214,146,0.2)]">
              View Report
            </button>
            <button class="flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-transparent px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white">
              PDF
            </button>
          </div>
        </div>

        <!-- Sheet 2: Q2 2026 -->
        <div class="relative flex flex-col justify-between rounded-2xl border border-slate-700/60 bg-gradient-to-br from-[#0A1624]/90 to-[#050B12]/90 p-6 shadow-xl backdrop-blur-xl transition duration-300 hover:border-brand-cyan/50 hover:shadow-[0_0_20px_rgba(26,209,215,0.1)]">
          <div class="flex items-start justify-between">
            <div class="flex items-center gap-3">
              <div class="flex h-12 w-12 items-center justify-center rounded-xl border border-brand-cyan/30 bg-brand-cyan/10 text-brand-cyan">
                <svg class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <div>
                <h3 class="text-lg font-bold text-white">Q2 2026</h3>
                <p class="text-[11px] font-mono text-slate-400">Published: Jul 5, 2026</p>
              </div>
            </div>
            <span class="rounded bg-slate-800/80 px-2 py-1 font-mono text-[9px] font-bold tracking-widest uppercase text-slate-400">Available</span>
          </div>

          <div class="mt-6 grid grid-cols-3 gap-4 rounded-xl border border-slate-800/80 bg-[#04080F]/60 p-4">
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Net Return</p>
              <p class="mt-1 text-sm font-bold text-brand-emerald">+5.80%</p>
            </div>
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Max Drawdown</p>
              <p class="mt-1 text-sm font-bold text-white">-2.35%</p>
            </div>
            <div>
              <p class="font-mono text-[9px] uppercase tracking-wider text-slate-500">Sharpe Ratio</p>
              <p class="mt-1 text-sm font-bold text-white">1.9</p>
            </div>
          </div>

          <div class="mt-6 flex items-center gap-4 border-t border-slate-800/80 pt-5">
            <button class="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-800 text-white px-4 py-2.5 text-sm font-bold transition hover:bg-slate-700">
              View Report
            </button>
            <button class="flex items-center justify-center gap-2 rounded-lg border border-slate-600 bg-transparent px-4 py-2.5 text-sm font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white">
              PDF
            </button>
          </div>
        </div>

      </div>
    </div>
  </div>
</body>
</html>
"""
    return HTMLResponse(content=html_content)
# =====================================================================
# ADMINISTRATIVE CONTROLLER (/admin)
# =====================================================================

@app.get("/admin", response_class=HTMLResponse)
def serve_admin_panel():
    html_content = """<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8">
  <title>QuantLensAI | Risk & Portfolio Engine Controller</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    body { background-color: #0B0F19; font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .glass { background: rgba(17, 24, 39, 0.7); backdrop-filter: blur(12px); border: 1px solid rgba(55, 65, 81, 0.5); }
    input[type=range]::-webkit-slider-thumb {
      -webkit-appearance: none;
      height: 22px; width: 22px; border-radius: 9999px;
      background: #3B82F6; cursor: pointer; border: 2px solid #FFFFFF;
      box-shadow: 0 0 10px rgba(59, 130, 246, 0.5);
    }
  </style>
</head>
<body class="text-gray-100 flex items-center justify-center min-h-screen p-6">
  <div class="glass w-full max-w-2xl rounded-2xl p-8 shadow-2xl space-y-7">
    
    <!-- Header -->
    <div class="flex items-center justify-between border-b border-gray-800 pb-5">
      <div>
        <h1 class="text-xl font-bold tracking-tight text-white">Unified Engine Playback Console</h1>
        <p class="text-xs text-gray-400 mt-0.5">Dual-Portal Central Replay Controller &bull; QuantLensAI Architecture</p>
      </div>
      <div id="engineStatusBadge" class="flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-red-950 text-red-400 border border-red-800">
        <span class="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
        <span id="engineStatusText">ENGINE STOPPED</span>
      </div>
    </div>

    <!-- Quick Navigation to Portals -->
    <div class="grid grid-cols-2 gap-3">
      <a href="/dashboard" target="_blank" class="py-2.5 px-4 rounded-xl text-xs font-bold bg-blue-600/20 text-blue-400 border border-blue-500/40 hover:bg-blue-600/30 transition flex items-center justify-center gap-2">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
        <span>Open Investor Dashboard</span>
      </a>
      <a href="/risk-monitoring" target="_blank" class="py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600/20 text-emerald-400 border border-emerald-500/40 hover:bg-emerald-600/30 transition flex items-center justify-center gap-2">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
        <span>Open Risk Diligence Console</span>
      </a>
    </div>

    <!-- Live Status HUD -->
    <div class="grid grid-cols-4 gap-3">
      <div class="bg-gray-900/90 border border-gray-800 rounded-xl p-3 text-center">
        <span class="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Current Date</span>
        <span id="hudDate" class="text-sm font-extrabold text-white mt-0.5 block">Jan 01, 2024</span>
      </div>
      <div class="bg-gray-900/90 border border-gray-800 rounded-xl p-3 text-center">
        <span class="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Replay Progress</span>
        <span id="hudDay" class="text-sm font-extrabold text-blue-400 mt-0.5 block">Day 1 / 366</span>
      </div>
      <div class="bg-gray-900/90 border border-gray-800 rounded-xl p-3 text-center">
        <span class="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Live Balance</span>
        <span id="hudBalance" class="text-sm font-extrabold text-emerald-400 mt-0.5 block font-mono">$100,000</span>
      </div>
      <div class="bg-gray-900/90 border border-gray-800 rounded-xl p-3 text-center">
        <span class="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">Closed Trades</span>
        <span id="hudTrades" class="text-sm font-extrabold text-amber-400 mt-0.5 block font-mono">0 / 23</span>
      </div>
    </div>

    <!-- Timeline Scrubber -->
    <div class="space-y-2">
      <div class="flex justify-between text-xs font-medium text-gray-400">
        <span>Master Timeline Scrubber</span>
        <span id="scrubberPercent" class="text-blue-400 font-mono">0.0%</span>
      </div>
      <input type="range" id="daySlider" min="0" max="365" value="0" class="w-full h-2 bg-gray-800 rounded-lg appearance-none cursor-pointer accent-blue-500 focus:outline-none">
      <div class="flex justify-between text-[10px] text-gray-500 uppercase font-mono">
        <span>2024-01-01</span>
        <span>2024-06-30</span>
        <span>2024-12-31</span>
      </div>
    </div>

    <!-- Master Controls -->
    <div class="grid grid-cols-2 gap-4">
      <button id="toggleBtn" onclick="toggleEngine()" class="w-full py-3 px-4 rounded-xl font-bold text-sm transition-all duration-150 shadow-lg flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white active:scale-[0.98]">
        <svg id="toggleIcon" class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" clip-rule="evenodd"/></svg>
        <span id="toggleText">START REPLAY (1s / DAY)</span>
      </button>

      <button onclick="resetEngine()" class="w-full py-3 px-4 rounded-xl font-bold text-sm bg-gray-800 hover:bg-gray-700 text-gray-300 transition-all border border-gray-700 hover:text-white flex items-center justify-center gap-2">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
        <span>REWIND TO START</span>
      </button>
    </div>

    <!-- Speed Multipliers -->
    <div class="pt-2 border-t border-gray-800">
      <span class="text-xs font-semibold text-gray-400 block mb-2.5 uppercase tracking-wider">Tick Frequency</span>
      <div class="grid grid-cols-3 gap-3">
        <button onclick="setSpeed(1.0)" id="speed1x" class="py-2 rounded-lg text-xs font-bold border border-blue-500 bg-blue-950/60 text-blue-300">1.0s (Normal Demo)</button>
        <button onclick="setSpeed(0.2)" id="speed5x" class="py-2 rounded-lg text-xs font-bold border border-gray-800 bg-gray-900 text-gray-400 hover:text-white">0.2s (Fast Forward)</button>
        <button onclick="setSpeed(0.05)" id="speedMax" class="py-2 rounded-lg text-xs font-bold border border-gray-800 bg-gray-900 text-gray-400 hover:text-white">0.05s (Sprint)</button>
      </div>
    </div>

    <!-- Bookmarks -->
    <div class="pt-2 border-t border-gray-800">
      <span class="text-xs font-semibold text-gray-400 block mb-2.5 uppercase tracking-wider">Key Timeline Bookmarks</span>
      <div class="grid grid-cols-4 gap-2">
        <button onclick="seekTo(0)" class="py-1.5 px-2 rounded text-[11px] font-medium bg-gray-800 hover:bg-gray-700 text-gray-300">Jan 01 (Start)</button>
        <button onclick="seekTo(14)" class="py-1.5 px-2 rounded text-[11px] font-medium bg-gray-800 hover:bg-gray-700 text-gray-300">Jan 15 (BTC Trade)</button>
        <button onclick="seekTo(95)" class="py-1.5 px-2 rounded text-[11px] font-medium bg-gray-800 hover:bg-gray-700 text-gray-300">Apr 05 (Q2 US100)</button>
        <button onclick="seekTo(362)" class="py-1.5 px-2 rounded text-[11px] font-medium bg-gray-800 hover:bg-gray-700 text-gray-300">Dec 28 (Final Exit)</button>
      </div>
    </div>

  </div>

  <script>
    let isUserDragging = false;
    const slider = document.getElementById('daySlider');

    slider.addEventListener('mousedown', () => { isUserDragging = true; });
    slider.addEventListener('mouseup', () => {
      isUserDragging = false;
      seekTo(slider.value);
    });
    slider.addEventListener('change', () => seekTo(slider.value));

    async function fetchState() {
      try {
        const res = await fetch('/api/admin/state');
        const data = await res.json();
        
        document.getElementById('hudDate').innerText = data.display_date;
        document.getElementById('hudDay').innerText = `Day ${data.current_index + 1} / ${data.total_days}`;
        document.getElementById('hudBalance').innerText = data.current_balance;
        document.getElementById('hudTrades').innerText = `${data.total_trades} / ${data.total_trades_available || data.total_trades}`;
        
        if (!isUserDragging) {
          slider.max = Math.max(0, data.total_days - 1);
          slider.value = data.current_index;
          document.getElementById('scrubberPercent').innerText = `${((data.current_index / Math.max(1, data.total_days - 1)) * 100).toFixed(1)}%`;
        }

        const badge = document.getElementById('engineStatusBadge');
        const badgeText = document.getElementById('engineStatusText');
        const toggleBtn = document.getElementById('toggleBtn');
        const toggleText = document.getElementById('toggleText');

        if (data.is_playing) {
          badge.className = "flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-950 text-emerald-400 border border-emerald-800";
          badge.querySelector('span').className = "w-2 h-2 rounded-full bg-emerald-500 animate-ping";
          badgeText.innerText = "ENGINE RUNNING";
          toggleBtn.className = "w-full py-3 px-4 rounded-xl font-bold text-sm transition-all duration-150 shadow-lg flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-500 text-white active:scale-[0.98]";
          toggleText.innerText = "PAUSE REPLAY";
        } else {
          badge.className = "flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-red-950 text-red-400 border border-red-800";
          badge.querySelector('span').className = "w-2 h-2 rounded-full bg-red-500 animate-pulse";
          badgeText.innerText = "ENGINE STOPPED";
          toggleBtn.className = "w-full py-3 px-4 rounded-xl font-bold text-sm transition-all duration-150 shadow-lg flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-500 text-white active:scale-[0.98]";
          toggleText.innerText = "START REPLAY (1s / DAY)";
        }

        ['speed1x', 'speed5x', 'speedMax'].forEach(id => {
          document.getElementById(id).className = "py-2 rounded-lg text-xs font-bold border border-gray-800 bg-gray-900 text-gray-400 hover:text-white";
        });
        if (data.speed_seconds === 1.0) document.getElementById('speed1x').className = "py-2 rounded-lg text-xs font-bold border border-blue-500 bg-blue-950/60 text-blue-300";
        if (data.speed_seconds === 0.2) document.getElementById('speed5x').className = "py-2 rounded-lg text-xs font-bold border border-blue-500 bg-blue-950/60 text-blue-300";
        if (data.speed_seconds === 0.05) document.getElementById('speedMax').className = "py-2 rounded-lg text-xs font-bold border border-blue-500 bg-blue-950/60 text-blue-300";

      } catch (err) {
        console.error("State polling error:", err);
      }
    }

    async function toggleEngine() {
      await fetch('/api/admin/toggle', { method: 'POST' });
      fetchState();
    }

    async function seekTo(idx) {
      await fetch(`/api/admin/seek?day_index=${idx}`, { method: 'POST' });
      fetchState();
    }

    async function setSpeed(sec) {
      await fetch(`/api/admin/speed?seconds=${sec}`, { method: 'POST' });
      fetchState();
    }

    async function resetEngine() {
      await fetch('/api/admin/reset', { method: 'POST' });
      fetchState();
    }

    setInterval(fetchState, 300);
    fetchState();
  </script>
</body>
</html>
"""
    return HTMLResponse(content=html_content)
