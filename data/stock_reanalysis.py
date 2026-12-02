"""On-demand, closed-bar diagnostics and live buy/sell signal generation for momentum policy."""
from __future__ import annotations

import math
import struct
from datetime import date, timedelta
from typing import Any, Dict, List, Optional


def parse_bars(payload, ticker, basis):
    if payload.get("code") not in (0, "0"):
        raise ValueError("provider_error")
    node = payload.get("data", {}).get(ticker, {})
    rows = node.get("hfqday" if basis == "hfq" else "day")
    if not rows:
        raise ValueError("missing_verified_price_basis")
    bars = []
    for row in rows:
        day = date.fromisoformat(row[0]).isoformat()
        o, c, h, l, v = map(float, row[1:6])
        if (
            not all(math.isfinite(x) for x in (o, c, h, l, v))
            or min(o, c, h, l) <= 0
            or v < 0
            or h < max(o, c, l)
            or l > min(o, c, h)
        ):
            raise ValueError("invalid_ohlcv")
        if bars and day <= bars[-1][0]:
            raise ValueError("unordered_dates")
        bars.append([day, o, h, l, c, v])
    return bars


def simulate_live_trades(
    stock: List[List[Any]],
    benchmark: List[List[Any]],
    window_days: int = 240,
) -> Dict[str, Any]:
    """Generate rule-based buy/sell markers & active stop-loss over recent daily bars.

    Rules aligned with momentum + MA120 policy:
    - Market gate: CSI 300 prior close > CSI 300 MA120
    - Entry (买): Gate open + 60-day (~12-week) momentum >= 12% + close > MA20
    - Exit (卖): T+1 onward, -12% hard stop-loss OR 21 trading sessions expiry
    """
    bench_allow: Dict[str, bool] = {}
    b_closes = [float(b[4]) for b in benchmark]
    for i in range(120, len(benchmark)):
        prev_close = b_closes[i - 1]
        prev_ma120 = sum(b_closes[i - 120 : i]) / 120.0
        bench_allow[str(benchmark[i][0])] = prev_close > prev_ma120

    n = len(stock)
    start_idx = max(60, n - window_days)
    s_closes = [float(b[4]) for b in stock]

    trades: List[Dict[str, Any]] = []
    pos: Optional[Dict[str, Any]] = None

    for i in range(start_idx, n):
        day, o, h, l, c, _ = stock[i]
        o, h, l, c = float(o), float(h), float(l), float(c)

        if pos is not None:
            pos["held"] += 1
            stop_px = pos["entry_price"] * 0.88
            if l <= stop_px:
                exit_px = min(o, stop_px)
                ret_pct = ((exit_px / pos["entry_price"]) - 1.0) * 100.0
                trades.append({
                    "entry_date": pos["entry_date"],
                    "exit_date": day,
                    "entry_price": round(pos["entry_price"], 3),
                    "exit_price": round(exit_px, 3),
                    "exit_reason": "stop",
                    "ret_pct": round(ret_pct, 2),
                })
                pos = None
                continue
            if pos["held"] >= 21:
                ret_pct = ((c / pos["entry_price"]) - 1.0) * 100.0
                trades.append({
                    "entry_date": pos["entry_date"],
                    "exit_date": day,
                    "entry_price": round(pos["entry_price"], 3),
                    "exit_price": round(c, 3),
                    "exit_reason": "time",
                    "ret_pct": round(ret_pct, 2),
                })
                pos = None
                continue
        else:
            # Check entry conditions on closed bar
            if not bench_allow.get(day, False):
                continue
            if i < 60:
                continue
            ret60 = ((c / s_closes[i - 60]) - 1.0) * 100.0 if s_closes[i - 60] > 0 else 0.0
            ma20 = sum(s_closes[i - 19 : i + 1]) / 20.0
            if ret60 >= 12.0 and c > ma20:
                pos = {
                    "entry_date": day,
                    "entry_price": c,
                    "held": 0,
                }

    open_trade: Optional[Dict[str, Any]] = None
    if pos is not None:
        last_close = float(stock[-1][4])
        open_trade = {
            "entry_date": pos["entry_date"],
            "entry_price": round(pos["entry_price"], 3),
            "stop_price": round(pos["entry_price"] * 0.88, 3),
            "held_sessions": pos["held"],
            "unrealized_pct": round(((last_close / pos["entry_price"]) - 1.0) * 100.0, 2),
        }

    return {"trades": trades, "open_trade": open_trade}


def analyze(stock, benchmark, now):
    today = now.date().isoformat()

    def closed(rows):
        return [b for b in rows if b[0] < today or (b[0] == today and now.hour >= 15)]

    stock, benchmark = closed(stock), closed(benchmark)
    if len(stock) < 200 or len(benchmark) < 120:
        raise ValueError("insufficient_history")
    market_day = benchmark[-1][0]
    cutoff = date.fromisoformat(market_day)
    cutoff += timedelta(days=4 - cutoff.weekday())
    if cutoff.isoformat() > market_day:
        cutoff -= timedelta(days=7)
    weeks = {}
    for bar in stock:
        day = date.fromisoformat(bar[0])
        friday = day + timedelta(days=4 - day.weekday())
        if friday <= cutoff:
            weeks[friday.isoformat()] = bar[4]
    dates = sorted(weeks)
    momentum = None
    if len(dates) >= 40 and dates[-1] == cutoff.isoformat():
        value = weeks[dates[-1]] / weeks[dates[-13]] - 1
        momentum = struct.unpack("f", struct.pack("f", value))[0] * 100
    ma = sum(b[4] for b in benchmark[-120:]) / 120
    fresh = 0 <= (now.date() - date.fromisoformat(market_day)).days <= 3 and stock[-1][0] == market_day

    sim = simulate_live_trades(stock, benchmark, window_days=240)

    return dict(
        analyzed_at=now.isoformat(),
        bars=stock[-240:],
        price_basis="hfq",
        stock_as_of=stock[-1][0],
        signal_as_of=cutoff.isoformat(),
        momentum_pct=momentum,
        data_fresh=fresh,
        market=dict(as_of=market_day, close=benchmark[-1][4], ma=ma, allow_open=benchmark[-1][4] > ma),
        trades=sim["trades"],
        open_trade=sim["open_trade"],
        execution_ready=False,
        policy="momentum-ma120-selected-r2",
        note="基于实时拉取的600日后复权日线与沪深300 MA120门控动态计算买卖点（12%止损 / 21日到期）。",
    )
