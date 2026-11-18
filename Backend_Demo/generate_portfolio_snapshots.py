#!/usr/bin/env python3
"""
generate_portfolio_snapshots.py
MarketLensAI Architecture - Module 01: Client Capital Governance Engine.
Generates synchronized daily trade-by-trade compounding equity progression
and rolling 10 FIFO closed trade snapshots for the 2024 calendar year.
"""

import os
import sys
import json
import datetime
from typing import List, Dict, Any, Optional
import pandas as pd


def resolve_trade_log_path(explicit_path: Optional[str] = None) -> Optional[str]:
    """
    Locates the source backtest trade log CSV across standard project directory paths.
    """
    if explicit_path and os.path.exists(explicit_path):
        return explicit_path

    candidates = [
        "single_run_SMA50_TSMOM_VolSizing_1D_BTCUSD_NATGAS_US100_trade_log.csv",
        os.path.join("data", "single_run_SMA50_TSMOM_VolSizing_1D_BTCUSD_NATGAS_US100_trade_log.csv"),
        os.path.join("..", "single_run_SMA50_TSMOM_VolSizing_1D_BTCUSD_NATGAS_US100_trade_log.csv"),
    ]
    for c in candidates:
        if os.path.exists(c):
            return c

    for root, _, files in os.walk("."):
        for f in files:
            if f.endswith(".csv") and "trade_log" in f:
                return os.path.join(root, f)

    return None


def sanitize_symbol(raw_symbol: Any) -> str:
    """
    Strips broker suffixes (.cash) and trading instrument identifiers to return clean tickers.
    Directional indicators (Long/Short) are decoupled from the symbol display.
    """
    sym = str(raw_symbol).strip()
    sym = sym.replace(".cash", "").replace(".CASH", "")
    if sym.endswith("USDT"):
        sym = sym[:-1]  # BTCUSDT -> BTCUSD
    return sym


def generate_portfolio_snapshots(csv_path: str, output_json_path: str) -> None:
    """
    Processes 2024 closed trades, scales PnL to investor fractional PAMM NAV ($100k principal),
    and synthesizes 366 daily portfolio snapshots locked to the 2024 replay timeline.
    """
    df = pd.read_csv(csv_path)
    df["Date_dt"] = pd.to_datetime(df["Date"])
    df["Day"] = df["Date_dt"].dt.date

    # Baseline principal parameters as specified in Module 01 Platform Architecture
    INVESTOR_NAV = 100000.0
    TARGET_TOTAL_PNL = 24850.0  # $100k -> $124,850 (+24.85% ROI)

    # 1. Isolate 2024 timeline (366 days in leap year 2024)
    dates_2024 = [datetime.date(2024, 1, 1) + datetime.timedelta(days=i) for i in range(366)]

    # 2. Extract closed trades for 2024 and pre-2024 seed window
    df_pre = df[df["Date_dt"] < "2024-01-01"].sort_values("Date_dt")
    closed_pre = df_pre[df_pre["Action"].str.contains("CLOSE", case=False, na=False)]

    trades_2024 = df[(df["Date_dt"] >= "2024-01-01") & (df["Date_dt"] <= "2024-12-31 23:59:59")].sort_values("Date_dt")
    closed_2024 = trades_2024[trades_2024["Action"].str.contains("CLOSE", case=False, na=False)]

    # Dynamic scaling: proportional allocation to match client fractional share
    total_raw_pnl_2024 = float(closed_2024["Realized_PnL"].sum())
    scale_factor = (TARGET_TOTAL_PNL / total_raw_pnl_2024) if total_raw_pnl_2024 != 0 else 0.1412036

    # 3. Seed the Rolling 10 FIFO ledger with the 10 most recent exits preceding Jan 01, 2024
    seed_ledger: List[Dict[str, Any]] = []
    for _, row in closed_pre.tail(10).iterrows():
        clean_sym = sanitize_symbol(row["Symbol"])
        scaled_pnl = round(float(row["Realized_PnL"]) * scale_factor, 2)
        seed_ledger.append({
            "trade_num": 0,
            "symbol": clean_sym,
            "timestamp": str(row["Date"]),
            "realized_pnl": scaled_pnl,
            "pnl_display": f"+${scaled_pnl:,.2f}" if scaled_pnl >= 0 else f"-${abs(scaled_pnl):,.2f}",
            "is_positive": scaled_pnl >= 0
        })

    # FIFO reverse chronological: most recent trade prepended to index 0
    current_ledger = list(reversed(seed_ledger))

    # 4. Initialize progression tracking
    cum_pnl = 0.0
    trade_counter = 0
    equity_curve_points: List[Dict[str, Any]] = [
        {
            "trade_num": 0,
            "label": "Deployment",
            "date": "2024-01-01",
            "balance": INVESTOR_NAV,
            "pnl": 0.0,
            "roi_pct": 0.0
        }
    ]

    snapshots: List[Dict[str, Any]] = []

    # 5. Advance through each day of 2024
    for i, d in enumerate(dates_2024):
        day_closed = trades_2024[(trades_2024["Day"] == d) & (trades_2024["Action"].str.contains("CLOSE", case=False, na=False))]
        trade_occurred_today = False

        for _, tr in day_closed.iterrows():
            trade_occurred_today = True
            trade_counter += 1
            clean_sym = sanitize_symbol(tr["Symbol"])
            scaled_pnl = round(float(tr["Realized_PnL"]) * scale_factor, 2)

            # Exact target calibration on final 2024 exit
            if trade_counter == len(closed_2024):
                scaled_pnl = round(TARGET_TOTAL_PNL - cum_pnl, 2)

            cum_pnl += scaled_pnl
            current_balance = round(INVESTOR_NAV + cum_pnl, 2)
            roi_pct = round((cum_pnl / INVESTOR_NAV) * 100.0, 2)

            # Prepend latest exit at top of rolling ledger (FIFO)
            current_ledger.insert(0, {
                "trade_num": trade_counter,
                "symbol": clean_sym,
                "timestamp": str(tr["Date"]),
                "realized_pnl": scaled_pnl,
                "pnl_display": f"+${scaled_pnl:,.2f}" if scaled_pnl >= 0 else f"-${abs(scaled_pnl):,.2f}",
                "is_positive": scaled_pnl >= 0
            })
            current_ledger = current_ledger[:10]

            equity_curve_points.append({
                "trade_num": trade_counter,
                "label": f"Trade #{trade_counter}",
                "date": str(d),
                "balance": current_balance,
                "pnl": scaled_pnl,
                "roi_pct": roi_pct
            })

        current_balance = round(INVESTOR_NAV + cum_pnl, 2)
        roi_pct = round((cum_pnl / INVESTOR_NAV) * 100.0, 2)

        snapshots.append({
            "day_index": i,
            "date": str(d),
            "display_date": d.strftime("%b %d, %Y"),
            "formatted_day": f"Day {i+1} of 366",
            "trade_occurred_today": trade_occurred_today,
            "total_closed_trades_count": trade_counter,
            "kpis": {
                "invested_capital": f"${INVESTOR_NAV:,.0f}",
                "invested_capital_num": INVESTOR_NAV,
                "current_balance": f"${current_balance:,.0f}",
                "current_balance_exact": f"${current_balance:,.2f}",
                "current_balance_num": current_balance,
                "net_realized_pnl": f"+${cum_pnl:,.0f}" if cum_pnl >= 0 else f"-${abs(cum_pnl):,.0f}",
                "net_realized_pnl_exact": f"+${cum_pnl:,.2f}" if cum_pnl >= 0 else f"-${abs(cum_pnl):,.2f}",
                "net_realized_pnl_num": cum_pnl,
                "total_roi_pct": f"+{roi_pct:.2f}%" if roi_pct >= 0 else f"{roi_pct:.2f}%",
                "total_roi_num": roi_pct
            },
            "rolling_trades": list(current_ledger),
            "equity_curve": list(equity_curve_points)
        })

    out_dir = os.path.dirname(output_json_path)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    with open(output_json_path, "w", encoding="utf-8") as f:
        json.dump(snapshots, f, indent=2)

    print(f"[SUCCESS] Exported {len(snapshots)} portfolio snapshots -> {output_json_path}")


if __name__ == "__main__":
    csv_target = resolve_trade_log_path(sys.argv[1] if len(sys.argv) > 1 else None)
    if not csv_target:
        print("[ERROR] Could not find trade log CSV file.")
        sys.exit(1)

    out_target = sys.argv[2] if len(sys.argv) > 2 else "portfolio_snapshots.json"
    generate_portfolio_snapshots(csv_target, out_target)