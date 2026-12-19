#!/usr/bin/env python3
"""
generate_portfolio_snapshots.py
QuantLensAI - Multi-Year Portfolio Snapshot & Full Trade History Generator.
Handles any CSV span (2018-2026, etc.) and captures long (*CLOSE*) and short (*COVER*) exits.
"""

import os
import sys
import json
import datetime
from typing import List, Dict, Any, Optional
import pandas as pd

INVESTOR_NAV = 100000.0
SCALE_TO_TARGET_PNL: Optional[float] = None


def resolve_trade_log_path(explicit_path: Optional[str] = None) -> Optional[str]:
    if explicit_path and os.path.exists(explicit_path):
        return explicit_path

    candidates = [
        "single_run_Intraday_Noise_Band_Trend_Momentum_5M_US100_trade_log.csv",
        "single_run_Intraday_Noise_Band_Trend_Momentum_5M_US100_trade_log (1).csv",
        os.path.join("data", "single_run_Intraday_Noise_Band_Trend_Momentum_5M_US100_trade_log.csv"),
        os.path.join("..", "single_run_Intraday_Noise_Band_Trend_Momentum_5M_US100_trade_log.csv"),
    ]
    for c in candidates:
        if os.path.exists(c):
            return c

    for root, _, files in os.walk("."):
        for f in sorted(files):
            low = f.lower()
            if low.endswith(".csv") and "trade_log" in low and "labeled" not in low:
                return os.path.join(root, f)

    return None


def sanitize_symbol(raw_symbol: Any) -> str:
    sym = str(raw_symbol).strip()
    sym = sym.replace(".cash", "").replace(".CASH", "")
    if sym.endswith("USDT"):
        sym = sym[:-1]
    return sym


def generate_portfolio_data(
    csv_path: str,
    snapshots_json_path: str = "portfolio_snapshots.json",
    history_json_path: str = "trade_history.json",
) -> None:
    df = pd.read_csv(csv_path)
    df["Date_dt"] = pd.to_datetime(df["Date"])
    df["Day"] = df["Date_dt"].dt.date

    start_date = df["Date_dt"].min().date()
    end_date = df["Date_dt"].max().date()
    num_days = (end_date - start_date).days + 1
    all_dates = [start_date + datetime.timedelta(days=i) for i in range(num_days)]

    is_exit = df["Action"].astype(str).str.contains("CLOSE|COVER", case=False, na=False)
    closed_all = df[is_exit].sort_values("Date_dt").copy()

    raw_total_pnl = float(closed_all["Realized_PnL"].sum())
    scale_factor = (
        (SCALE_TO_TARGET_PNL / raw_total_pnl)
        if (SCALE_TO_TARGET_PNL is not None and raw_total_pnl != 0)
        else 1.0
    )

    cum_pnl = 0.0
    trade_history: List[Dict[str, Any]] = []
    equity_curve: List[Dict[str, Any]] = [{
        "trade_num": 0,
        "label": "Deployment",
        "date": str(start_date),
        "balance": INVESTOR_NAV,
        "pnl": 0.0,
        "roi_pct": 0.0,
    }]

    total_closed = len(closed_all)
    for idx, (_, tr) in enumerate(closed_all.iterrows(), start=1):
        pnl = round(float(tr["Realized_PnL"]) * scale_factor, 2)
        if SCALE_TO_TARGET_PNL is not None and idx == total_closed:
            pnl = round(SCALE_TO_TARGET_PNL - cum_pnl, 2)

        cum_pnl = round(cum_pnl + pnl, 2)
        bal = round(INVESTOR_NAV + cum_pnl, 2)
        roi = round((cum_pnl / INVESTOR_NAV) * 100.0, 2)
        sym = sanitize_symbol(tr["Symbol"])
        ts = str(tr["Date"])
        d_str = str(tr["Day"])

        trade_history.append({
            "trade_num": idx,
            "symbol": sym,
            "timestamp": ts,
            "date": d_str,
            "realized_pnl": pnl,
            "pnl_display": f"+${pnl:,.2f}" if pnl >= 0 else f"-${abs(pnl):,.2f}",
            "is_positive": pnl >= 0,
            "balance": bal,
            "roi_pct": roi,
        })
        equity_curve.append({
            "trade_num": idx,
            "label": f"Trade #{idx}",
            "date": d_str,
            "balance": bal,
            "pnl": pnl,
            "roi_pct": roi,
        })

    trades_by_day: Dict[str, List[Dict[str, Any]]] = {}
    for t in trade_history:
        trades_by_day.setdefault(t["date"], []).append(t)

    current_ledger: List[Dict[str, Any]] = []
    trade_counter = 0
    cum_pnl = 0.0
    snapshots: List[Dict[str, Any]] = []

    for i, d in enumerate(all_dates):
        d_str = str(d)
        day_trades = trades_by_day.get(d_str, [])
        for t in day_trades:
            trade_counter += 1
            cum_pnl = round(t["balance"] - INVESTOR_NAV, 2)
            current_ledger.insert(0, {
                "trade_num": t["trade_num"],
                "symbol": t["symbol"],
                "timestamp": t["timestamp"],
                "realized_pnl": t["realized_pnl"],
                "pnl_display": t["pnl_display"],
                "is_positive": t["is_positive"],
            })
            current_ledger = current_ledger[:10]

        bal = round(INVESTOR_NAV + cum_pnl, 2)
        roi = round((cum_pnl / INVESTOR_NAV) * 100.0, 2)
        snapshots.append({
            "day_index": i,
            "date": d_str,
            "display_date": d.strftime("%b %d, %Y"),
            "formatted_day": f"Day {i + 1} of {num_days}",
            "trade_occurred_today": len(day_trades) > 0,
            "total_closed_trades_count": trade_counter,
            "kpis": {
                "invested_capital": f"${INVESTOR_NAV:,.0f}",
                "invested_capital_num": INVESTOR_NAV,
                "current_balance": f"${bal:,.0f}",
                "current_balance_exact": f"${bal:,.2f}",
                "current_balance_num": bal,
                "net_realized_pnl": f"+${cum_pnl:,.0f}" if cum_pnl >= 0 else f"-${abs(cum_pnl):,.0f}",
                "net_realized_pnl_exact": f"+${cum_pnl:,.2f}" if cum_pnl >= 0 else f"-${abs(cum_pnl):,.2f}",
                "net_realized_pnl_num": cum_pnl,
                "total_roi_pct": f"+{roi:.2f}%" if roi >= 0 else f"{roi:.2f}%",
                "total_roi_num": roi,
            },
            "rolling_trades": list(current_ledger),
        })

    years = sorted({t["date"][:4] for t in trade_history})
    symbols = sorted({t["symbol"] for t in trade_history})
    ending_bal = trade_history[-1]["balance"] if trade_history else INVESTOR_NAV
    ending_roi = trade_history[-1]["roi_pct"] if trade_history else 0.0

    history_payload = {
        "meta": {
            "source_file": os.path.basename(csv_path),
            "start_date": str(start_date),
            "end_date": str(end_date),
            "total_days": num_days,
            "total_trades": len(trade_history),
            "starting_capital": INVESTOR_NAV,
            "ending_balance": ending_bal,
            "total_pnl": round(sum(t["realized_pnl"] for t in trade_history), 2),
            "total_roi_pct": ending_roi,
            "years": years,
            "symbols": symbols,
        },
        "trades": trade_history,
        "equity_curve": equity_curve,
    }

    with open(snapshots_json_path, "w", encoding="utf-8") as f:
        json.dump(snapshots, f, ensure_ascii=False, separators=(",", ":"))

    with open(history_json_path, "w", encoding="utf-8") as f:
        json.dump(history_payload, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"[SUCCESS] {len(snapshots)} daily snapshots ({start_date} -> {end_date}) "
        f"-> {snapshots_json_path}"
    )
    print(
        f"[SUCCESS] {len(trade_history)} closed trades (years: {years}, symbols: {symbols}, "
        f"end balance: ${ending_bal:,.2f}) -> {history_json_path}"
    )


if __name__ == "__main__":
    csv_target = resolve_trade_log_path(sys.argv[1] if len(sys.argv) > 1 else None)
    if not csv_target:
        print("[ERROR] Could not find trade log CSV file.")
        sys.exit(1)

    snap_out = sys.argv[2] if len(sys.argv) > 2 else "portfolio_snapshots.json"
    hist_out = sys.argv[3] if len(sys.argv) > 3 else "trade_history.json"
    generate_portfolio_data(csv_target, snap_out, hist_out)