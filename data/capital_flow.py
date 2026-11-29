"""Quantitative capital-flow & institutional chip-accumulation analyzer.

Combines:
1. A-share main-force / super-large / retail daily capital flow (Eastmoney Push2)
2. Cross-market price-volume accumulation structure (CMF-20, Up/Down volume ratio,
   OBV trend vs price consolidation stealth-accumulation, VWAP-20 cost position)
"""
from __future__ import annotations

import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests

_CACHE_TTL = 120.0
_CACHE_MAX = 128
_cache_lock = threading.Lock()
_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}


def _detect_market(ticker: str) -> str:
    t = ticker.strip().lower()
    if t.startswith(("sh", "sz", "bj")) or (t.isdigit() and len(t) == 6):
        return "CN"
    if t.startswith("hk") or t.endswith(".hk") or (t.isdigit() and len(t) in (4, 5)):
        return "HK"
    return "US"


def _normalize_cn(ticker: str) -> str:
    t = ticker.strip().lower()
    if t.startswith(("sh", "sz", "bj")):
        return t
    if t.isdigit() and len(t) == 6:
        return ("sh" if t.startswith("6") else "sz") + t
    return t


def _eastmoney_secid(cn_ticker: str) -> str:
    code = cn_ticker[2:] if cn_ticker[:2] in ("sh", "sz", "bj") else cn_ticker
    prefix = "1" if cn_ticker.startswith("sh") or code.startswith("6") else "0"
    return f"{prefix}.{code}"


def _fetch_eastmoney_fflow(cn_ticker: str) -> List[Dict[str, Any]]:
    """Fetch last 20 trading days of A-share main-force / super-large / retail net flow."""
    secid = _eastmoney_secid(cn_ticker)
    resp = requests.get(
        "https://push2his.eastmoney.com/api/qt/stock/fflow/daykline/get",
        params={
            "lmt": "20",
            "klt": "101",
            "secid": secid,
            "fields1": "f1,f2,f3,f7",
            "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f62,f63",
        },
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=5,
    )
    resp.raise_for_status()
    klines = ((resp.json().get("data") or {}).get("klines")) or []
    rows: List[Dict[str, Any]] = []
    for line in klines:
        parts = str(line).split(",")
        if len(parts) < 12:
            continue
        try:
            rows.append({
                "date": parts[0],
                "main_net": float(parts[1]),       # 主力净流入（元）
                "small_net": float(parts[2]),      # 小单/散户净流入（元）
                "medium_net": float(parts[3]),     # 中单净流入（元）
                "large_net": float(parts[4]),      # 大单净流入（元）
                "super_large_net": float(parts[5]),  # 超大单净流入（元）
                "main_ratio": float(parts[6]),     # 主力净占比 (%)
            })
        except (ValueError, IndexError):
            continue
    return rows


def _fetch_ohlcv_bars(ticker: str, market: str) -> List[Dict[str, Any]]:
    """Fetch last ~60 daily OHLCV bars via Tencent (CN) or Yahoo v8 (US/HK)."""
    if market == "CN":
        code = _normalize_cn(ticker)
        resp = requests.get(
            "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
            params={"param": f"{code},day,,,60,qfq"},
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=5,
        )
        resp.raise_for_status()
        stock_data = (resp.json().get("data") or {}).get(code) or {}
        raw = stock_data.get("qfqday") or stock_data.get("day") or []
        bars: List[Dict[str, Any]] = []
        for row in raw:
            if len(row) < 6:
                continue
            try:
                bars.append({
                    "date": str(row[0]),
                    "open": float(row[1]),
                    "close": float(row[2]),
                    "high": float(row[3]),
                    "low": float(row[4]),
                    "volume": float(row[5]),
                })
            except (ValueError, TypeError):
                continue
        return bars

    # US / HK via Yahoo v8 chart
    if market == "HK":
        digits = re.sub(r"\D", "", ticker).lstrip("0") or "0"
        symbol = f"{digits.zfill(4)}.HK"
    else:
        symbol = ticker.strip().upper()

    resp = requests.get(
        f"https://query1.finance.yahoo.com/v8/finance/chart/{quote(symbol, safe='')}",
        params={"range": "3mo", "interval": "1d"},
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=5,
    )
    resp.raise_for_status()
    result = ((resp.json().get("chart") or {}).get("result") or [None])[0] or {}
    timestamps = result.get("timestamp") or []
    q = ((result.get("indicators") or {}).get("quote") or [{}])[0]
    opens = q.get("open") or []
    highs = q.get("high") or []
    lows = q.get("low") or []
    closes = q.get("close") or []
    volumes = q.get("volume") or []
    bars = []
    for i, ts in enumerate(timestamps):
        try:
            o, h, l, c, v = opens[i], highs[i], lows[i], closes[i], volumes[i]
            if None in (o, h, l, c, v) or c <= 0 or v < 0:
                continue
            bars.append({
                "date": datetime.fromtimestamp(ts, tz=ZoneInfo("UTC")).strftime("%Y-%m-%d"),
                "open": float(o),
                "high": float(h),
                "low": float(l),
                "close": float(c),
                "volume": float(v),
            })
        except (IndexError, TypeError, ValueError):
            continue
    return bars[-60:]


def _format_yuan(val: float) -> str:
    sign = "+" if val >= 0 else "-"
    av = abs(val)
    if av >= 1e8:
        return f"{sign}{av / 1e8:.2f}亿"
    if av >= 1e4:
        return f"{sign}{av / 1e4:.0f}万"
    return f"{sign}{av:.0f}"


def compute_capital_flow(
    ticker: str,
    bars: List[Dict[str, Any]],
    fflow: List[Dict[str, Any]],
    market: str,
) -> Dict[str, Any]:
    """Pure computation of institutional accumulation score, stage, and evidence."""
    score = 50.0
    evidences: List[str] = []

    # --- 1. Price-Volume Accumulation Structure (20D) ---
    cmf_20: Optional[float] = None
    up_down_vol_ratio: Optional[float] = None
    vwap_20: Optional[float] = None
    price_vs_vwap_pct: Optional[float] = None
    vol_ratio_20: Optional[float] = None
    stealth_accumulation = False
    obv_rising = False

    if len(bars) >= 20:
        recent = bars[-20:]
        mfv_sum = 0.0
        vol_sum = 0.0
        pv_sum = 0.0
        up_vols: List[float] = []
        down_vols: List[float] = []

        for idx, b in enumerate(recent):
            h, l, c, v = b["high"], b["low"], b["close"], b["volume"]
            if h > l and v > 0:
                mfm = ((c - l) - (h - c)) / (h - l)
                mfv_sum += mfm * v
            vol_sum += v
            typical = (h + l + c) / 3.0
            pv_sum += typical * v
            prev_c = bars[len(bars) - 20 + idx - 1]["close"] if (len(bars) - 20 + idx) > 0 else b["open"]
            if c >= prev_c:
                up_vols.append(v)
            else:
                down_vols.append(v)

        if vol_sum > 0:
            cmf_20 = round(mfv_sum / vol_sum, 3)
            vwap_20 = round(pv_sum / vol_sum, 2)
            last_close = recent[-1]["close"]
            if vwap_20 > 0:
                price_vs_vwap_pct = round(((last_close / vwap_20) - 1.0) * 100.0, 2)

        if up_vols and down_vols:
            avg_up = sum(up_vols) / len(up_vols)
            avg_down = sum(down_vols) / len(down_vols)
            if avg_down > 0:
                up_down_vol_ratio = round(avg_up / avg_down, 2)

        # Volume expansion vs prior 20 days
        if len(bars) >= 40:
            prev_vol = sum(b["volume"] for b in bars[-40:-20]) / 20.0
            cur_vol = vol_sum / 20.0
            if prev_vol > 0:
                vol_ratio_20 = round(cur_vol / prev_vol, 2)

        # OBV trend over last 20 bars
        obv_series: List[float] = []
        obv = 0.0
        for i in range(1, len(bars)):
            if bars[i]["close"] > bars[i - 1]["close"]:
                obv += bars[i]["volume"]
            elif bars[i]["close"] < bars[i - 1]["close"]:
                obv -= bars[i]["volume"]
            obv_series.append(obv)
        if len(obv_series) >= 20:
            obv_20 = obv_series[-20:]
            obv_rising = obv_20[-1] > obv_20[0] and obv_20[-1] >= max(obv_20) * 0.96
            price_20d_ret = ((recent[-1]["close"] / recent[0]["close"]) - 1.0) * 100.0 if recent[0]["close"] > 0 else 0.0
            if obv_rising and -8.0 <= price_20d_ret <= 10.0 and (up_down_vol_ratio or 0) >= 1.15:
                stealth_accumulation = True

        # Score contributions from price-volume structure
        if cmf_20 is not None:
            score += max(-18.0, min(18.0, cmf_20 * 90.0))
            if cmf_20 >= 0.10:
                evidences.append(f"20日 CMF 资金流量 {cmf_20:+.2f}，收盘买盘承接较强")
            elif cmf_20 <= -0.10:
                evidences.append(f"20日 CMF 资金流量 {cmf_20:+.2f}，收盘承压偏弱")

        if up_down_vol_ratio is not None:
            if up_down_vol_ratio >= 1.35:
                score += min(14.0, (up_down_vol_ratio - 1.0) * 18.0)
                evidences.append(f"近20日上涨均量是下跌均量的 {up_down_vol_ratio:.2f} 倍（涨放量跌缩量）")
            elif up_down_vol_ratio <= 0.78:
                score -= min(14.0, (1.0 - up_down_vol_ratio) * 28.0)
                evidences.append(f"近20日下跌放量、反弹缩量（涨跌量比 {up_down_vol_ratio:.2f}）")

        if stealth_accumulation:
            score += 10.0
            evidences.append("股价横盘但 OBV 资金线走高，存在低位温和吸筹特征")

        if price_vs_vwap_pct is not None:
            if 0.0 <= price_vs_vwap_pct <= 10.0:
                score += 4.0
                evidences.append(f"现价位于20日筹码均价(VWAP {vwap_20})上方 {price_vs_vwap_pct:+.1f}%，成本支撑良好")
            elif price_vs_vwap_pct > 22.0:
                score -= 5.0
                evidences.append(f"现价高于20日均价成本 {price_vs_vwap_pct:+.1f}%，短线获利盘偏重")

    # --- 2. A-share Main-Force Capital Flow (Eastmoney) ---
    main_net_5d: Optional[float] = None
    main_net_10d: Optional[float] = None
    super_large_net_5d: Optional[float] = None
    inflow_days_10d: Optional[int] = None
    retail_divergence = False

    if fflow:
        last5 = fflow[-5:]
        last10 = fflow[-10:]
        main_net_5d = round(sum(r["main_net"] for r in last5), 2)
        main_net_10d = round(sum(r["main_net"] for r in last10), 2)
        super_large_net_5d = round(sum(r["super_large_net"] for r in last5), 2)
        small_net_5d = sum(r["small_net"] for r in last5)
        inflow_days_10d = sum(1 for r in last10 if r["main_net"] > 0)
        avg_ratio_5d = sum(r["main_ratio"] for r in last5) / len(last5)

        if main_net_5d > 0 and small_net_5d < 0:
            retail_divergence = True
            score += 8.0
            evidences.insert(0, f"近5日主力净流入 {_format_yuan(main_net_5d)} 且散户净流出，筹码向机构集中")
        elif main_net_5d > 0:
            score += 5.0
            evidences.insert(0, f"近5日主力净流入 {_format_yuan(main_net_5d)}（超大单 {_format_yuan(super_large_net_5d)}）")
        elif main_net_5d < 0:
            score -= 8.0
            evidences.insert(0, f"近5日主力净流出 {_format_yuan(main_net_5d)}，短期资金偏离场")

        score += max(-12.0, min(12.0, avg_ratio_5d * 1.5))
        if inflow_days_10d >= 6:
            score += 6.0
            evidences.append(f"近{len(last10)}个交易日中有 {inflow_days_10d} 天主力净流入")
        elif inflow_days_10d <= 2 and len(last10) >= 8:
            score -= 6.0
            evidences.append(f"近{len(last10)}个交易日仅 {inflow_days_10d} 天主力净流入")

    final_score = round(max(0.0, min(100.0, score)), 1)

    if final_score >= 70:
        stage = "accumulating"
        stage_label = "主力吸筹 / 筹码集中"
        trade_impact = "买点加分：量价与资金面支持机构承接，回踩 20 日均价线附近性价比更高。"
    elif final_score >= 56:
        stage = "inflow"
        stage_label = "温和流入 / 偏多承接"
        trade_impact = "买点中性偏正：资金无明显背离，可按原策略趋势与止损纪律执行。"
    elif final_score >= 42:
        stage = "neutral"
        stage_label = "筹码震荡 / 多空平衡"
        trade_impact = "无显著资金优势：严格等待大盘门控与趋势信号，不提前博弈。"
    else:
        stage = "distributing"
        stage_label = "主力派发 / 资金流出"
        trade_impact = "风控警示：资金面偏流出，新开仓慎追高；已有持仓需紧盯 12% 止损线。"

    if not evidences:
        evidences.append("量价与资金数据平稳，暂无极端吸筹或派发信号")

    return {
        "ticker": ticker,
        "market": market,
        "score": final_score,
        "stage": stage,
        "stage_label": stage_label,
        "trade_impact": trade_impact,
        "stealth_accumulation": stealth_accumulation,
        "retail_divergence": retail_divergence,
        "metrics": {
            "cmf_20": cmf_20,
            "up_down_vol_ratio": up_down_vol_ratio,
            "vwap_20": vwap_20,
            "price_vs_vwap_pct": price_vs_vwap_pct,
            "vol_ratio_20": vol_ratio_20,
            "main_net_5d": main_net_5d,
            "main_net_10d": main_net_10d,
            "super_large_net_5d": super_large_net_5d,
            "inflow_days_10d": inflow_days_10d,
            "flow_days_total": len(fflow[-10:]) if fflow else 0,
        },
        "evidences": evidences[:4],
        "daily_flow": [
            {
                "date": r["date"],
                "main_net": round(r["main_net"], 2),
                "main_ratio": round(r["main_ratio"], 2),
            }
            for r in fflow[-10:]
        ],
        "data_sources": {
            "has_main_force_flow": bool(fflow),
            "bars_count": len(bars),
            "as_of": bars[-1]["date"] if bars else (fflow[-1]["date"] if fflow else ""),
        },
        "updated_at": datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds"),
    }


def get_stock_capital_flow(ticker: str, force_refresh: bool = False) -> Dict[str, Any]:
    """Fetch and compute capital-flow & institutional accumulation analysis with 120s TTL cache."""
    key = ticker.strip().lower()
    now = time.time()
    if not force_refresh:
        with _cache_lock:
            entry = _cache.get(key)
            if entry and now < entry[0]:
                return entry[1]

    market = _detect_market(ticker)
    bars: List[Dict[str, Any]] = []
    fflow: List[Dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_bars = pool.submit(_fetch_ohlcv_bars, ticker, market)
        f_flow = pool.submit(_fetch_eastmoney_fflow, _normalize_cn(ticker)) if market == "CN" else None
        try:
            bars = f_bars.result()
        except Exception:
            bars = []
        if f_flow is not None:
            try:
                fflow = f_flow.result()
            except Exception:
                fflow = []

    result = compute_capital_flow(ticker, bars, fflow, market)
    with _cache_lock:
        if len(_cache) >= _CACHE_MAX:
            oldest = min(_cache.items(), key=lambda item: item[1][0])[0]
            _cache.pop(oldest, None)
        _cache[key] = (now + _CACHE_TTL, result)
    return result
