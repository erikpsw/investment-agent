"""
Historical Data API Routes
"""
from __future__ import annotations

import asyncio
import threading
import time
from typing import Dict, Optional, Tuple

from fastapi import APIRouter, HTTPException, Query, Response

from investment.data import StockFetcher
from investment.api.schemas import HistoryResponse, HistoryBar

router = APIRouter()
fetcher = StockFetcher()

_HISTORY_CACHE_TTL = 120.0
_HISTORY_CACHE_MAX = 128
_history_cache_lock = threading.Lock()
_history_cache: Dict[Tuple[str, str, str], Tuple[float, HistoryResponse]] = {}


def _history_cache_get(key: Tuple[str, str, str]) -> Optional[HistoryResponse]:
    now = time.time()
    with _history_cache_lock:
        entry = _history_cache.get(key)
        if entry and now < entry[0]:
            return entry[1]
    return None


def _history_cache_set(key: Tuple[str, str, str], value: HistoryResponse) -> None:
    now = time.time()
    with _history_cache_lock:
        if len(_history_cache) >= _HISTORY_CACHE_MAX:
            expired = [k for k, (exp, _) in _history_cache.items() if exp <= now]
            for k in expired:
                _history_cache.pop(k, None)
            if len(_history_cache) >= _HISTORY_CACHE_MAX:
                oldest = min(_history_cache.items(), key=lambda item: item[1][0])[0]
                _history_cache.pop(oldest, None)
        _history_cache[key] = (now + _HISTORY_CACHE_TTL, value)


@router.get("/history/{ticker}", response_model=HistoryResponse)
async def get_history(
    response: Response,
    ticker: str,
    period: str = Query("1mo", description="Period: 1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, max"),
    interval: str = Query("1d", description="Interval: 1m, 5m, 15m, 60m, 1d, 1wk"),
):
    """Get historical price data for a stock"""
    try:
        cache_key = (ticker.strip().upper(), period, interval)
        cached = _history_cache_get(cache_key)
        if cached is not None:
            response.headers["Cache-Control"] = "public, max-age=60, s-maxage=120, stale-while-revalidate=600"
            return cached

        df = await asyncio.to_thread(fetcher.get_history, ticker, period=period, interval=interval)

        if df is None or df.empty:
            raise HTTPException(status_code=404, detail="No historical data available")
        response.headers["Cache-Control"] = "public, max-age=60, s-maxage=120, stale-while-revalidate=600"

        bars = []
        for idx, row in df.iterrows():
            time_str = str(idx)
            if hasattr(idx, "strftime"):
                time_str = idx.strftime("%Y-%m-%d")

            # Handle both lowercase and capitalized column names
            open_val = row.get("Open") or row.get("open") or 0
            high_val = row.get("High") or row.get("high") or 0
            low_val = row.get("Low") or row.get("low") or 0
            close_val = row.get("Close") or row.get("close") or 0
            volume_val = row.get("Volume") or row.get("volume") or 0

            bars.append(HistoryBar(
                time=time_str,
                open=float(open_val),
                high=float(high_val),
                low=float(low_val),
                close=float(close_val),
                volume=float(volume_val),
            ))

        result = HistoryResponse(
            ticker=ticker,
            period=period,
            interval=interval,
            bars=bars,
        )
        _history_cache_set(cache_key, result)
        return result
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
