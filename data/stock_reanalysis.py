"""On-demand, closed-bar diagnostics and structural breakout/pullback buy-sell signals."""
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
    """Generate structurally sound breakout & pullback buy/sell points with trailing stops.

    Buy rules (non-chasing):
    - Pattern A (突破买): Flat/rising MA20 above MA60, close breaks 20-day high with >=1.4x volume,
      extension above MA20 <= 12%, 5-day gain < 20%.
    - Pattern B (回踩买): Strong uptrend (MA20 > MA60 * 1.03 & rising), pulled back near MA20 in last 5 bars,
      closes strongly back above MA10 (+2.5%+, volume >= 1.05x MA20).

    Sell rules (risk-controlled, lets winners run):
    - stop: -10% hard stop-loss from entry
    - take_profit: after >=15% gain, trailing drawdown >=10% from peak (or <MA10 after >=25% gain)
    - trend_break: 2 consecutive closes below MA20
    """
    bench_allow: Dict[str, bool] = {}
    b_closes = [float(b[4]) for b in benchmark]
    for i in range(120, len(benchmark)):
        prev_close = b_closes[i - 1]
        prev_ma120 = sum(b_closes[i - 120 : i]) / 120.0
        bench_allow[str(benchmark[i][0])] = prev_close > prev_ma120

    n = len(stock)
    start_idx = max(60, n - window_days)
    closes = [float(b[4]) for b in stock]
    highs = [float(b[2]) for b in stock]
    lows = [float(b[3]) for b in stock]
    vols = [float(b[5]) for b in stock]

    trades: List[Dict[str, Any]] = []
    pos: Optional[Dict[str, Any]] = None
    cooldown_until = -1
    below_ma20_streak = 0

    for i in range(start_idx, n):
        day, o, h, l, c, v = stock[i]
        o, h, l, c, v = float(o), float(h), float(l), float(c), float(v)

        ma10 = sum(closes[i - 9 : i + 1]) / 10.0
        ma20 = sum(closes[i - 19 : i + 1]) / 20.0
        ma20_prev = sum(closes[i - 24 : i - 4]) / 20.0
        ma60 = sum(closes[i - 59 : i + 1]) / 60.0
        v20 = sum(vols[i - 19 : i + 1]) / 20.0
        hhv20_prev = max(highs[i - 20 : i])

        if pos is not None:
            pos["held"] += 1
            pos["peak"] = max(pos["peak"], h)
            peak_gain = ((pos["peak"] / pos["entry_price"]) - 1.0) * 100.0
            dd_from_peak = (1.0 - (c / pos["peak"])) * 100.0
            below_ma20_streak = below_ma20_streak + 1 if c < ma20 else 0

            stop_px = pos["entry_price"] * 0.90
            reason: Optional[str] = None
            exit_px = c

            if l <= stop_px:
                reason = "stop"
                exit_px = min(o, stop_px)
            elif peak_gain >= 25.0 and (dd_from_peak >= 12.0 or c < ma10):
                reason = "take_profit" if c > pos["entry_price"] else "trend_break"
            elif peak_gain >= 15.0 and dd_from_peak >= 10.0:
                reason = "take_profit" if c > pos["entry_price"] else "trend_break"
            elif below_ma20_streak >= 2:
                reason = "trend_break"

            if reason is not None:
                ret_pct = ((exit_px / pos["entry_price"]) - 1.0) * 100.0
                trades.append({
                    "entry_date": pos["entry_date"],
                    "exit_date": day,
                    "entry_price": round(pos["entry_price"], 3),
                    "exit_price": round(exit_px, 3),
                    "entry_reason": pos["signal"],
                    "exit_reason": reason,
                    "ret_pct": round(ret_pct, 2),
                })
                pos = None
                below_ma20_streak = 0
                cooldown_until = i + 4
        else:
            if i < cooldown_until or v20 <= 0 or ma20 <= 0:
                continue
            ext_ma20 = ((c / ma20) - 1.0) * 100.0
            ret5 = ((c / closes[i - 5]) - 1.0) * 100.0 if closes[i - 5] > 0 else 0.0

            breakout = (
                c > ma20
                and ma20 >= ma20_prev * 0.995
                and c > ma60
                and ma20 >= ma60 * 0.98
                and c > hhv20_prev
                and v >= v20 * 1.4
                and c > o
                and c >= closes[i - 1] * 1.02
                and 0.0 <= ext_ma20 <= 12.0
                and ret5 < 20.0
            )
            pullback_reclaim = (
                ma20 > ma60 * 1.03
                and ma20 > ma20_prev
                and min(lows[i - 5 : i + 1]) <= ma20 * 1.04
                and c > ma10
                and c > o
                and c >= closes[i - 1] * 1.025
                and v >= v20 * 1.05
                and 0.0 <= ext_ma20 <= 14.0
            )
            if breakout or pullback_reclaim:
                pos = {
                    "entry_date": day,
                    "entry_price": c,
                    "peak": h,
                    "held": 0,
                    "signal": "突破买" if breakout else "回踩买",
                    "gate": bench_allow.get(day, False),
                }
                below_ma20_streak = 0

    open_trade: Optional[Dict[str, Any]] = None
    if pos is not None:
        last_close = float(stock[-1][4])
        open_trade = {
            "entry_date": pos["entry_date"],
            "entry_price": round(pos["entry_price"], 3),
            "entry_reason": pos["signal"],
            "stop_price": round(pos["entry_price"] * 0.90, 3),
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
        note="基于放量平台突破/回踩企稳买点 + 10%硬止损/移动止盈/MA20破位卖出规则实时计算。",
    )
