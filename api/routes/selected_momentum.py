"""Selected policy snapshot, true real-time momentum re-ranking, and non-executing scenarios."""
from __future__ import annotations

import json
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional, Tuple
from zoneinfo import ZoneInfo

import requests
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from investment.data.live_decision_quote import parse_quote
from investment.data.selected_momentum import entry_size, holding_action
from investment.data.stock_reanalysis import analyze, parse_bars

router = APIRouter()
REPORT = Path(__file__).resolve().parents[1] / "research_reports/momentum-selected.json"

_LIVE_CACHE_TTL = 45.0
_live_cache_lock = threading.Lock()
_live_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}


def _fetch_live_csi300_gate() -> Optional[Dict[str, Any]]:
    """Fetch live CSI 300 daily closes + realtime quote to compute live MA120 gate."""
    resp = requests.get(
        "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
        params={"param": "sh000300,day,,,150,"},
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=5,
        verify=True,
    )
    resp.raise_for_status()
    bars = parse_bars(resp.json(), "sh000300", "")
    if len(bars) < 120:
        return None
    closes = [float(b[4]) for b in bars]
    latest_date = str(bars[-1][0])
    latest_close = closes[-1]

    change_pct: Optional[float] = None
    try:
        q_resp = requests.get(
            "https://qt.gtimg.cn/q=sh000300",
            headers={"User-Agent": "Mozilla/5.0"},
            timeout=4,
            verify=True,
        )
        q_resp.raise_for_status()
        q_resp.encoding = "gb18030"
        if '="' in q_resp.text:
            parts = q_resp.text.split('="', 1)[1].rstrip('";\r\n').split("~")
            if len(parts) > 32:
                live_px = float(parts[3])
                if math.isfinite(live_px) and live_px > 0:
                    latest_close = live_px
                    closes[-1] = live_px
                if parts[32]:
                    pct = float(parts[32])
                    if math.isfinite(pct):
                        change_pct = round(pct, 2)
    except Exception:
        pass

    ma120 = sum(closes[-120:]) / 120.0
    distance_pct = ((latest_close / ma120) - 1.0) * 100.0 if ma120 > 0 else 0.0
    return {
        "as_of": latest_date,
        "close": round(latest_close, 2),
        "ma": round(ma120, 2),
        "distance_pct": round(distance_pct, 2),
        "change_pct": change_pct,
        "allow_open": bool(latest_close > ma120),
        "is_live": True,
    }


_EM_CLIST_HOSTS = (
    "https://push2.eastmoney.com/api/qt/clist/get",
    "https://82.push2.eastmoney.com/api/qt/clist/get",
    "https://17.push2.eastmoney.com/api/qt/clist/get",
)


def _fetch_eastmoney_momentum_page(fs: str, pn: int) -> Tuple[List[Dict[str, Any]], int]:
    last_exc: Optional[Exception] = None
    for url in _EM_CLIST_HOSTS:
        try:
            resp = requests.get(
                url,
                params={
                    "pn": str(pn),
                    "pz": "100",
                    "po": "1",
                    "np": "1",
                    "fltt": "2",
                    "fid": "f24",  # 60-day (~12-week) momentum descending
                    "fs": fs,
                    "fields": "f2,f3,f8,f12,f14,f24,f26",
                },
                headers={"User-Agent": "Mozilla/5.0"},
                timeout=4,
                verify=True,
            )
            resp.raise_for_status()
            data = resp.json().get("data") or {}
            diff = data.get("diff") or []
            if diff:
                return diff, int(data.get("total") or 0)
        except Exception as exc:
            last_exc = exc
    if last_exc is not None:
        raise last_exc
    return [], 0


def _fetch_live_momentum_ranking(
    scope: Literal["all", "mainboard", "reference793"],
    universe: Optional[Dict[str, str]],
) -> Tuple[List[Dict[str, Any]], int]:
    """Live 60-trading-day (~12-week) momentum re-ranking via Eastmoney Push2."""
    total_count = 0
    if scope == "all":
        fs = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
        diff, total_count = _fetch_eastmoney_momentum_page(fs, 1)
        pages = [diff]
    elif scope == "mainboard":
        fs = "m:0+t:6,m:1+t:2"
        diff, total_count = _fetch_eastmoney_momentum_page(fs, 1)
        pages = [diff]
    else:
        fs = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23"
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(
                pool.map(lambda p: _fetch_eastmoney_momentum_page(fs, p), range(1, 9))
            )
        pages = [r[0] for r in results]
        total_count = len(universe) if universe else 793

    seen: set[str] = set()
    rows: List[Dict[str, Any]] = []
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    for diff in pages:
        for row in diff:
            code = str(row.get("f12") or "")
            if not code.isdigit() or len(code) != 6:
                continue
            name = str(row.get("f14") or code)
            if "ST" in name.upper():
                continue
            # Exclude sub-new IPO stocks listed < 90 calendar days (~60 trading days)
            ipo_raw = str(row.get("f26") or "")
            if len(ipo_raw) == 8 and ipo_raw.isdigit():
                try:
                    ipo_dt = date(int(ipo_raw[:4]), int(ipo_raw[4:6]), int(ipo_raw[6:8]))
                    if (today - ipo_dt).days < 90:
                        continue
                except ValueError:
                    pass
            ticker = ("sh" if code.startswith("6") else "sz") + code
            if ticker in seen:
                continue
            if scope == "reference793" and universe is not None and ticker not in universe:
                continue
            px = row.get("f2")
            m60 = row.get("f24")
            pct = row.get("f3")
            turnover = row.get("f8")
            if (
                not isinstance(px, (int, float))
                or not isinstance(m60, (int, float))
                or not math.isfinite(px)
                or not math.isfinite(m60)
                or px <= 0
            ):
                continue
            seen.add(ticker)
            rows.append({
                "ticker": ticker,
                "name": name,
                "momentum_pct": round(float(m60), 2),
                "live_price": round(float(px), 2),
                "live_change_pct": round(float(pct), 2)
                if isinstance(pct, (int, float)) and math.isfinite(pct)
                else None,
                "turnover_rate": round(float(turnover), 2)
                if isinstance(turnover, (int, float)) and math.isfinite(turnover)
                else None,
                "is_live_quote": True,
                "native_quote": None,
            })

    rows.sort(key=lambda r: -r["momentum_pct"])
    limit = 100 if scope in ("all", "mainboard") else 40
    return [dict(r, rank=i + 1) for i, r in enumerate(rows[:limit])], total_count


def _fetch_batch_quotes(tickers: List[str]) -> Dict[str, Dict[str, Any]]:
    """Fallback batched Tencent real-time quotes for snapshot candidates."""
    if not tickers:
        return {}
    resp = requests.get(
        f"https://qt.gtimg.cn/q={','.join(tickers)}",
        headers={"User-Agent": "Mozilla/5.0"},
        timeout=5,
        verify=True,
    )
    resp.raise_for_status()
    resp.encoding = "gb18030"
    quotes: Dict[str, Dict[str, Any]] = {}
    for line in resp.text.splitlines():
        if '="' not in line:
            continue
        left, right = line.split('="', 1)
        code = left.replace("v_", "").strip()
        parts = right.rstrip('";').split("~")
        if len(parts) < 39:
            continue
        try:
            price = float(parts[3])
            prev_close = float(parts[4])
            if not math.isfinite(price) or price <= 0:
                continue
            change_pct = (
                float(parts[32])
                if parts[32]
                else (((price / prev_close) - 1.0) * 100.0 if prev_close > 0 else 0.0)
            )
            turnover = float(parts[38]) if parts[38] else None
            quotes[code] = {
                "price": round(price, 2),
                "change_pct": round(change_pct, 2),
                "turnover_rate": round(turnover, 2)
                if turnover is not None and math.isfinite(turnover)
                else None,
            }
        except (ValueError, IndexError):
            continue
    return quotes


def _normalize_a_ticker(raw: str) -> str:
    t = raw.strip().lower()
    if re.fullmatch(r"\d{6}", t):
        return ("sh" if t.startswith("6") else "sz") + t
    return t


@router.get("/strategy/reanalyze/{ticker}")
def reanalyze(ticker: str):
    ticker = _normalize_a_ticker(ticker)
    if not re.fullmatch(r"(?:sh(?:60|68)\d{4}|sz(?:00|30)\d{4})", ticker):
        raise HTTPException(422, "不支持的A股代码")

    def fetch(item):
        code, basis = item
        response = requests.get(
            "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get",
            params={"param": f"{code},day,,,600,{basis}"},
            timeout=10,
            verify=True,
        )
        response.raise_for_status()
        return parse_bars(response.json(), code, basis)

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            stock, market = list(pool.map(fetch, [(ticker, "hfq"), ("sh000300", "")]))
        result = analyze(stock, market, datetime.now(ZoneInfo("Asia/Shanghai")))
        universe = json.loads(
            REPORT.with_name("momentum-universe.json").read_text(encoding="utf-8")
        )["universe"]
        result.update(
            name=universe.get(ticker, ticker),
            in_reference793=ticker in universe,
            eligibility="eligible"
            if re.fullmatch(r"(?:sh60|sz00)\d{4}", ticker)
            else "excluded_board",
        )
        return result
    except Exception as exc:
        raise HTTPException(
            503, "重新分析未取得足够的可验证行情；不能据此生成当前买点，请重试"
        ) from exc


@router.get("/strategy/live-quote/{ticker}")
def live_quote(ticker: str):
    ticker = _normalize_a_ticker(ticker)
    if not re.fullmatch(r"(?:sh(?:60|68)\d{4}|sz(?:00|30)\d{4})", ticker):
        raise HTTPException(422, "不支持的A股代码")
    try:
        response = requests.get("https://qt.gtimg.cn/q=" + ticker, timeout=8, verify=True)
        response.raise_for_status()
        response.encoding = "gb18030"
        return parse_quote(response.text, ticker)
    except Exception as exc:
        raise HTTPException(503, "未取得可验证的原始行情，请稍后重试") from exc


@router.get("/strategy/momentum-live")
def live_momentum_dashboard(
    response: Response,
    scope: Literal["all", "mainboard", "reference793"] = "all",
    refresh: bool = False,
):
    """Real-time momentum workbench: live CSI 300 MA120 gate + live 60-day momentum re-ranking."""
    now = time.time()
    if not refresh:
        with _live_cache_lock:
            cached = _live_cache.get(scope)
            if cached and now < cached[0]:
                response.headers["Cache-Control"] = (
                    "public, max-age=20, s-maxage=45, stale-while-revalidate=180"
                )
                return cached[1]

    path = REPORT.with_name("momentum-mainboard.json") if scope == "mainboard" else REPORT
    if not path.exists():
        raise HTTPException(503, "策略数据尚未通过完整性校验")

    report = json.loads(path.read_text(encoding="utf-8"))
    report.pop("_rankings", None)
    universe: Optional[Dict[str, str]] = None
    if scope == "reference793":
        u_path = REPORT.with_name("momentum-universe.json")
        if u_path.exists():
            universe = json.loads(u_path.read_text(encoding="utf-8")).get("universe")

    live_market: Optional[Dict[str, Any]] = None
    live_ranked: List[Dict[str, Any]] = []
    live_total = 0
    with ThreadPoolExecutor(max_workers=2) as pool:
        f_market = pool.submit(_fetch_live_csi300_gate)
        f_rank = pool.submit(_fetch_live_momentum_ranking, scope, universe)
        try:
            live_market = f_market.result()
        except Exception:
            live_market = None
        try:
            live_ranked, live_total = f_rank.result()
        except Exception:
            live_ranked, live_total = [], 0

    if live_market is None:
        fallback = report.get("market") or {}
        close = float(fallback.get("close") or 0)
        ma = float(fallback.get("ma") or 0)
        dist = ((close / ma) - 1.0) * 100.0 if ma > 0 else 0.0
        live_market = {
            "as_of": fallback.get("as_of", ""),
            "close": round(close, 2),
            "ma": round(ma, 2),
            "distance_pct": round(dist, 2),
            "change_pct": None,
            "allow_open": bool(fallback.get("allow_open", False)),
            "is_live": False,
        }

    ranking_is_live = len(live_ranked) >= 20
    if ranking_is_live:
        base_candidates = live_ranked
        signal_as_of = live_market["as_of"] or report.get("signal_as_of")
    else:
        # Fallback to snapshot list + Tencent live quotes
        snap_candidates = report.get("candidates") or []
        tickers = [c["ticker"] for c in snap_candidates if c.get("ticker")]
        try:
            live_quotes = _fetch_batch_quotes(tickers)
        except Exception:
            live_quotes = {}
        base_candidates = []
        for c in snap_candidates:
            q = live_quotes.get(c["ticker"])
            fallback_px = (c.get("native_quote") or {}).get("price")
            base_candidates.append({
                **c,
                "live_price": q["price"] if q else fallback_px,
                "live_change_pct": q["change_pct"] if q else None,
                "turnover_rate": q.get("turnover_rate") if q else None,
                "is_live_quote": q is not None,
            })
        signal_as_of = report.get("signal_as_of")

    allow_open = bool(live_market["allow_open"])
    enriched_candidates: List[Dict[str, Any]] = []
    for c in base_candidates:
        live_px = c.get("live_price")
        change_pct = c.get("live_change_pct")
        ref_stop = round(live_px * 0.88, 2) if live_px else None

        if not allow_open:
            signal = "gate_closed"
            signal_label = "大盘禁开"
        elif change_pct is not None and change_pct >= 9.5:
            signal = "limit_up_caution"
            signal_label = "涨停慎追"
        elif c["rank"] <= 20:
            signal = "buy_priority"
            signal_label = "优先买点"
        else:
            signal = "watch_backup"
            signal_label = "备选观察"

        enriched_candidates.append({
            **c,
            "reference_stop": ref_stop,
            "signal": signal,
            "signal_label": signal_label,
        })

    fetched_at = datetime.now(ZoneInfo("Asia/Shanghai")).isoformat(timespec="seconds")
    payload = {
        "version": report.get("version"),
        "scope": scope,
        "signal_as_of": signal_as_of,
        "ranking_is_live": ranking_is_live,
        "generated_at": report.get("generated_at"),
        "fetched_at": fetched_at,
        "universe_size": live_total if (ranking_is_live and live_total > 0) else report.get("universe_size"),
        "ranked_count": len(enriched_candidates) if ranking_is_live else report.get("ranked_count"),
        "live_quotes_count": sum(1 for c in enriched_candidates if c.get("is_live_quote")),
        "market": live_market,
        "allow_open": allow_open,
        "candidates": enriched_candidates,
        "limitations": report.get("limitations") or [],
        "backtest": report.get("backtest") or {"results": []},
    }

    with _live_cache_lock:
        _live_cache[scope] = (now + _LIVE_CACHE_TTL, payload)

    response.headers["Cache-Control"] = (
        "no-store" if refresh else "public, max-age=20, s-maxage=45, stale-while-revalidate=180"
    )
    return payload


@router.get("/strategy/momentum-selected")
def selected_policy(
    scope: Literal["mainboard", "reference793"] = "reference793",
    ticker: Optional[str] = None,
):
    path = REPORT if scope == "reference793" else REPORT.with_name("momentum-mainboard.json")
    if not path.exists():
        raise HTTPException(503, "主板数据尚未通过完整性校验")
    report = json.loads(path.read_text(encoding="utf-8"))
    report["scope"] = scope
    ranking = report.pop("_rankings", report["candidates"])
    report["selected_rank"] = (
        next((r for r in ranking if r["ticker"] == ticker), None) if ticker else None
    )
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    market_age = (today - date.fromisoformat(report["market"]["as_of"])).days
    signal_age = (today - date.fromisoformat(report["signal_as_of"])).days
    fresh = 0 <= market_age <= 3 and 0 <= signal_age <= 7
    report["snapshot_fresh"] = fresh
    report["allow_new_by_snapshot"] = bool(fresh and report["market"]["allow_open"])
    report["freshness_note"] = "按日历天保守检查；过期时禁止据此开新仓，节假日也不放宽。"
    return report


class SizeRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    equity: float = Field(gt=0, le=1e12)
    cash: float = Field(ge=0, le=1e12)
    native_price: float = Field(gt=0, le=1e7)


@router.post("/strategy/momentum-selected/size")
def size_scenario(request: SizeRequest):
    if request.cash > request.equity:
        raise HTTPException(422, "现金不能大于所填策略权益")
    return entry_size(request.equity, request.cash, request.native_price)


class HoldingRequest(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    entry_price: float = Field(gt=0)
    native_price: Optional[float] = None
    quote_verified: bool = False
    elapsed_sessions: Optional[int] = Field(default=None, ge=0)
    entered_today: bool = False


@router.post("/strategy/momentum-selected/holding-check")
def check_holding(request: HoldingRequest):
    return holding_action(**request.model_dump())
