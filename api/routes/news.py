"""新闻 API 路由（带内存 TTL 缓存与 Edge CDN 缓存头）"""
from __future__ import annotations

import asyncio
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel

router = APIRouter()
executor = ThreadPoolExecutor(max_workers=4)

_NEWS_CACHE_TTL = 300.0
_NEWS_CACHE_MAX = 128
_news_cache_lock = threading.Lock()
_news_cache: Dict[str, Tuple[float, "NewsResponse"]] = {}


def _news_cache_get(key: str) -> Optional["NewsResponse"]:
    now = time.time()
    with _news_cache_lock:
        entry = _news_cache.get(key)
        if entry and now < entry[0]:
            return entry[1]
    return None


def _news_cache_set(key: str, value: "NewsResponse") -> None:
    now = time.time()
    with _news_cache_lock:
        if len(_news_cache) >= _NEWS_CACHE_MAX:
            oldest = min(_news_cache.items(), key=lambda item: item[1][0])[0]
            _news_cache.pop(oldest, None)
        _news_cache[key] = (now + _NEWS_CACHE_TTL, value)


class NewsItem(BaseModel):
    title: str
    link: str
    source: str
    published: Optional[str] = None
    published_date: Optional[str] = None
    summary: Optional[str] = None
    thumbnail: Optional[str] = None
    matched_entity: Optional[str] = None


class NewsResponse(BaseModel):
    ticker: Optional[str] = None
    stock_name: Optional[str] = None
    market: str
    news: List[NewsItem]


@router.get("/news/{ticker}", response_model=NewsResponse)
async def get_stock_news(
    response: Response,
    ticker: str,
    stock_name: str = Query("", description="股票名称"),
    market: str = Query("CN", description="市场 (CN, HK, US)"),
    limit: int = Query(10, ge=1, le=50, description="返回数量"),
):
    """获取股票相关新闻"""
    cache_key = f"stock:{ticker.strip().lower()}:{market.upper()}:{limit}"
    cached = _news_cache_get(cache_key)
    if cached is not None:
        response.headers["Cache-Control"] = "public, max-age=180, s-maxage=300, stale-while-revalidate=900"
        return cached

    from investment.data.news_fetcher import get_stock_news as fetch_news

    loop = asyncio.get_event_loop()

    def fetch():
        return fetch_news(
            ticker=ticker,
            stock_name=stock_name,
            market=market,
            limit=limit,
        )

    news = await loop.run_in_executor(executor, fetch)
    result = NewsResponse(
        ticker=ticker,
        stock_name=stock_name or None,
        market=market,
        news=[NewsItem(**item) for item in news],
    )
    _news_cache_set(cache_key, result)
    response.headers["Cache-Control"] = "public, max-age=180, s-maxage=300, stale-while-revalidate=900"
    return result


@router.get("/news/market/{market}", response_model=NewsResponse)
async def get_market_news(
    response: Response,
    market: str,
    topic: str = Query("BUSINESS", description="话题 (BUSINESS, TECHNOLOGY, etc.)"),
    limit: int = Query(20, ge=1, le=50, description="返回数量"),
):
    """获取市场新闻"""
    cache_key = f"market:{market.upper()}:{topic.upper()}:{limit}"
    cached = _news_cache_get(cache_key)
    if cached is not None:
        response.headers["Cache-Control"] = "public, max-age=180, s-maxage=300, stale-while-revalidate=900"
        return cached

    from investment.data.news_fetcher import get_market_news as fetch_market

    loop = asyncio.get_event_loop()

    def fetch():
        return fetch_market(
            market=market,
            topic=topic,
            limit=limit,
        )

    news = await loop.run_in_executor(executor, fetch)
    result = NewsResponse(
        market=market,
        news=[NewsItem(**item) for item in news],
    )
    _news_cache_set(cache_key, result)
    response.headers["Cache-Control"] = "public, max-age=180, s-maxage=300, stale-while-revalidate=900"
    return result
