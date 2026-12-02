"""Lazy exports for the data package so lightweight scripts avoid heavy optional imports."""
from __future__ import annotations

from importlib import import_module
from typing import Any

_EXPORTS = {
    "StockFetcher": (".stock_fetcher", "StockFetcher"),
    "YFinanceClient": (".yfinance_client", "YFinanceClient"),
    "TencentClient": (".tencent_client", "TencentClient"),
    "AKShareClient": (".akshare_client", "AKShareClient"),
    "SinaClient": (".sina_client", "SinaClient"),
    "AshareQuoteClient": (".ashare_client", "AshareQuoteClient"),
    "get_ashare_client": (".ashare_client", "get_ashare_client"),
    "StockSearch": (".stock_search", "StockSearch"),
    "get_stock_search": (".stock_search", "get_stock_search"),
    "search_stock": (".stock_search", "search_stock"),
    "resolve_stock": (".stock_search", "resolve_stock"),
}

__all__ = list(_EXPORTS.keys())


def __getattr__(name: str) -> Any:
    target = _EXPORTS.get(name)
    if target is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    module_name, attr_name = target
    value = getattr(import_module(module_name, __name__), attr_name)
    globals()[name] = value
    return value
