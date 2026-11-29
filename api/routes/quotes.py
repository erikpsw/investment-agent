"""
Stock Quotes API Routes
"""
from __future__ import annotations

import asyncio
import threading
import time
from datetime import datetime
from typing import Any, Dict, Optional, Tuple

from fastapi import APIRouter, HTTPException, Response

from investment.data import StockFetcher
from investment.data.capital_flow import get_stock_capital_flow
from investment.api.schemas import StockQuote, MarketOverview, MarketIndex

router = APIRouter()
fetcher = StockFetcher()

_QUOTE_CACHE_TTL = 15.0
_QUOTE_CACHE_MAX = 256
_quote_cache_lock = threading.Lock()
_quote_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    now = time.time()
    with _quote_cache_lock:
        entry = _quote_cache.get(key)
        if entry and now < entry[0]:
            return entry[1]
    return None


def _cache_set(key: str, value: Dict[str, Any]) -> None:
    now = time.time()
    with _quote_cache_lock:
        if len(_quote_cache) >= _QUOTE_CACHE_MAX:
            expired = [k for k, (exp, _) in _quote_cache.items() if exp <= now]
            for k in expired:
                _quote_cache.pop(k, None)
            if len(_quote_cache) >= _QUOTE_CACHE_MAX:
                oldest = min(_quote_cache.items(), key=lambda item: item[1][0])[0]
                _quote_cache.pop(oldest, None)
        _quote_cache[key] = (now + _QUOTE_CACHE_TTL, value)


@router.get("/quote/{ticker}", response_model=StockQuote)
async def get_quote(ticker: str, response: Response):
    """Get real-time quote for a stock"""
    try:
        cache_key = f"ticker:{ticker.strip().lower()}"
        quote = _cache_get(cache_key)
        if quote is None:
            quote = await asyncio.to_thread(fetcher.get_quote, ticker)
            if "error" not in quote:
                _cache_set(cache_key, quote)

        if "error" in quote:
            raise HTTPException(status_code=404, detail=quote["error"])

        response.headers["Cache-Control"] = "public, max-age=10, s-maxage=15, stale-while-revalidate=60"
        return StockQuote(
            ticker=quote.get("ticker", ticker),
            name=quote.get("name"),
            price=quote.get("price"),
            prev_close=quote.get("prev_close"),
            open=quote.get("open"),
            high=quote.get("high"),
            low=quote.get("low"),
            volume=quote.get("volume"),
            amount=quote.get("amount"),
            change=quote.get("change"),
            change_percent=quote.get("change_percent"),
            pe_ratio=quote.get("pe_ratio"),
            eps=quote.get("eps"),
            source=quote.get("source"),
            pe_source=quote.get("pe_source"),
            pe_basis=quote.get("pe_basis"),
            market_cap=quote.get("market_cap"),
            timestamp=quote.get("timestamp", datetime.now().isoformat()),
            market=_detect_market(ticker),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/quote/by-name/{name}", response_model=StockQuote)
async def get_quote_by_name(name: str, response: Response):
    """Get quote by company name (supports Chinese names)"""
    try:
        cache_key = f"name:{name.strip().lower()}"
        quote = _cache_get(cache_key)
        if quote is None:
            quote = await asyncio.to_thread(fetcher.get_quote_by_name, name)
            if "error" not in quote:
                _cache_set(cache_key, quote)

        if "error" in quote:
            raise HTTPException(status_code=404, detail=quote["error"])

        resolved = quote.get("_resolved", {})
        ticker = resolved.get("code", name)
        response.headers["Cache-Control"] = "public, max-age=10, s-maxage=15, stale-while-revalidate=60"

        return StockQuote(
            ticker=ticker,
            name=quote.get("name") or resolved.get("name"),
            price=quote.get("price"),
            prev_close=quote.get("prev_close"),
            open=quote.get("open"),
            high=quote.get("high"),
            low=quote.get("low"),
            volume=quote.get("volume"),
            amount=quote.get("amount"),
            change=quote.get("change"),
            change_percent=quote.get("change_percent"),
            pe_ratio=quote.get("pe_ratio"),
            eps=quote.get("eps"),
            source=quote.get("source"),
            pe_source=quote.get("pe_source"),
            pe_basis=quote.get("pe_basis"),
            market_cap=quote.get("market_cap"),
            timestamp=quote.get("timestamp", datetime.now().isoformat()),
            market=resolved.get("market", _detect_market(ticker)),
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/market/overview", response_model=MarketOverview)
async def get_market_overview(response: Response):
    """Get market indices overview"""
    try:
        overview = await asyncio.to_thread(fetcher.get_market_overview)
        indices = overview.get("indices", [])
        response.headers["Cache-Control"] = "public, max-age=30, s-maxage=60, stale-while-revalidate=300"

        return MarketOverview(
            indices=[
                MarketIndex(
                    code=idx.get("code", ""),
                    name=idx.get("name", ""),
                    market=idx.get("market", ""),
                    history_ticker=idx.get("history_ticker", idx.get("code", "")),
                    price=idx.get("price"),
                    change=idx.get("change"),
                    change_percent=idx.get("change_percent"),
                )
                for idx in indices
            ],
            timestamp=datetime.now().isoformat(),
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/stock/capital-flow/{ticker}")
async def get_capital_flow(ticker: str, response: Response, refresh: bool = False):
    """Get institutional capital flow & chip-accumulation analysis for a stock."""
    try:
        result = await asyncio.to_thread(get_stock_capital_flow, ticker, refresh)
        response.headers["Cache-Control"] = (
            "no-store"
            if refresh
            else "public, max-age=60, s-maxage=120, stale-while-revalidate=600"
        )
        return {"status": "ok", "result": result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


def _detect_market(ticker: str) -> str:
    """Detect market from ticker"""
    ticker_lower = ticker.lower()
    if ticker_lower.startswith(("sh", "sz", "bj")):
        return "CN"
    if ticker_lower.startswith("hk") or ticker_lower.endswith(".hk"):
        return "HK"
    if ticker_lower.isdigit():
        return "CN" if len(ticker_lower) == 6 else "HK"
    return "US"
