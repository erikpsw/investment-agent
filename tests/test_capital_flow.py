"""Comprehensive quantitative unit tests for capital_flow & institutional accumulation."""
from __future__ import annotations

import math
import pytest
from data.capital_flow import compute_capital_flow, _detect_market, _normalize_cn


def _make_bars(closes, volumes=None, spread=0.5, close_pos=0.8):
    """Build synthetic OHLCV bars with controlled close position in [0, 1] inside [low, high]."""
    if volumes is None:
        volumes = [1000.0] * len(closes)
    bars = []
    for i, (c, v) in enumerate(zip(closes, volumes)):
        low = c - spread * close_pos
        high = low + spread
        bars.append({
            "date": f"2026-10-{i + 1:02d}",
            "open": round(c - 0.1, 4),
            "high": round(high, 4),
            "low": round(low, 4),
            "close": round(c, 4),
            "volume": float(v),
        })
    return bars


def test_market_detection_and_normalization():
    assert _detect_market("sh600519") == "CN"
    assert _detect_market("600519") == "CN"
    assert _detect_market("000001") == "CN"
    assert _detect_market("hk00700") == "HK"
    assert _detect_market("00700.HK") == "HK"
    assert _detect_market("AAPL") == "US"
    assert _normalize_cn("600519") == "sh600519"
    assert _normalize_cn("000001") == "sz000001"


def test_cmf20_and_vwap20_exact_math():
    # Every bar closes at the exact high (close_pos=1.0) -> MFM = +1.0 -> CMF20 = +1.0
    closes = [10.0 + i * 0.1 for i in range(25)]
    bars = _make_bars(closes, volumes=[500.0] * 25, spread=1.0, close_pos=1.0)
    res = compute_capital_flow("AAPL", bars, [], "US")
    assert res["metrics"]["cmf_20"] == pytest.approx(1.0, abs=1e-3)
    assert res["metrics"]["vwap_20"] is not None
    # Verify VWAP-20 equals mean of typical price (H+L+C)/3 for uniform volume
    recent = bars[-20:]
    expected_vwap = sum((b["high"] + b["low"] + b["close"]) / 3.0 for b in recent) / 20.0
    assert res["metrics"]["vwap_20"] == pytest.approx(expected_vwap, abs=0.02)
    assert 0.0 <= res["score"] <= 100.0


def test_doji_bars_and_zero_volume_never_divide_by_zero():
    # high == low on all bars
    bars = [
        {"date": f"2026-10-{i + 1:02d}", "open": 10.0, "high": 10.0, "low": 10.0, "close": 10.0, "volume": 0.0}
        for i in range(25)
    ]
    res = compute_capital_flow("sh600519", bars, [], "CN")
    assert math.isfinite(res["score"])
    assert res["metrics"]["cmf_20"] is None
    assert res["metrics"]["vwap_20"] is None


def test_stealth_accumulation_detected_on_flat_price_rising_obv():
    # Price oscillates in a tight flat band (+2% over 20d), up-days have 2x volume of down-days
    closes = [10.0] * 20
    volumes = [1000.0] * 20
    pattern = [10.0, 10.2, 10.05, 10.25, 10.1, 10.3, 10.15, 10.35, 10.2, 10.4,
               10.25, 10.45, 10.3, 10.5, 10.35, 10.55, 10.4, 10.6, 10.45, 10.5]
    for i, p in enumerate(pattern):
        closes.append(p)
        volumes.append(2400.0 if (i == 0 or p >= pattern[i - 1]) else 900.0)

    bars = _make_bars(closes, volumes=volumes, spread=0.4, close_pos=0.85)
    res = compute_capital_flow("sh688018", bars, [], "CN")
    assert res["stealth_accumulation"] is True
    assert res["metrics"]["up_down_vol_ratio"] > 2.0
    assert res["stage"] == "accumulating"
    assert res["score"] >= 70.0


def test_main_force_inflow_with_retail_outflow_signals_accumulation():
    closes = [20.0 + i * 0.05 for i in range(25)]
    bars = _make_bars(closes, volumes=[1500.0] * 25, spread=0.6, close_pos=0.75)
    fflow = [
        {
            "date": f"2026-11-{i + 1:02d}",
            "main_net": 5e7,
            "small_net": -4e7,
            "medium_net": -1e7,
            "large_net": 2e7,
            "super_large_net": 3e7,
            "main_ratio": 8.5,
        }
        for i in range(10)
    ]
    res = compute_capital_flow("sh688018", bars, fflow, "CN")
    assert res["retail_divergence"] is True
    assert res["metrics"]["inflow_days_10d"] == 10
    assert res["metrics"]["main_net_5d"] == pytest.approx(2.5e8)
    assert res["stage"] == "accumulating"
    assert res["score"] >= 75.0


def test_distribution_scenario_triggers_risk_warning():
    # Down-days have 2.5x volume of up-days, closes near lows (close_pos=0.1), heavy main-force outflow
    closes = []
    volumes = []
    px = 30.0
    for i in range(25):
        if i % 3 == 0:
            px += 0.2
            volumes.append(800.0)
        else:
            px -= 0.5
            volumes.append(2200.0)
        closes.append(round(px, 2))
    bars = _make_bars(closes, volumes=volumes, spread=0.8, close_pos=0.1)
    fflow = [
        {
            "date": f"2026-11-{i + 1:02d}",
            "main_net": -6e7,
            "small_net": 5e7,
            "medium_net": 1e7,
            "large_net": -2e7,
            "super_large_net": -4e7,
            "main_ratio": -9.0,
        }
        for i in range(10)
    ]
    res = compute_capital_flow("sz000001", bars, fflow, "CN")
    assert res["stage"] == "distributing"
    assert res["score"] < 42.0
    assert res["metrics"]["inflow_days_10d"] == 0
    assert res["metrics"]["up_down_vol_ratio"] < 0.7


def test_empty_inputs_return_safe_neutral_payload():
    res = compute_capital_flow("UNKNOWN", [], [], "US")
    assert res["score"] == 50.0
    assert res["stage"] == "neutral"
    assert res["data_sources"]["bars_count"] == 0
    assert len(res["evidences"]) >= 1
