"""Quantitative accuracy & resilience tests for live momentum re-ranking."""
from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import api.routes.selected_momentum as sm


def _client():
    app = FastAPI()
    app.include_router(sm.router)
    return TestClient(app)


def test_live_ranking_filters_st_and_sorts_strictly_descending(monkeypatch):
    mock_rows = [
        {"f12": "600001", "f14": "*ST退市", "f2": 3.5, "f3": 5.0, "f8": 2.0, "f24": 180.0, "f26": "20150101"},
        {"f12": "301716", "f14": "次新股", "f2": 100.0, "f3": 10.0, "f8": 20.0, "f24": 350.0, "f26": "20261115"},
        {"f12": "600519", "f14": "贵州茅台", "f2": 1500.0, "f3": 1.2, "f8": 0.4, "f24": 12.5, "f26": "20010827"},
        {"f12": "688018", "f14": "乐鑫科技", "f2": 164.67, "f3": 10.0, "f8": 6.1, "f24": 45.44, "f26": "20190722"},
        {"f12": "300413", "f14": "芒果超媒", "f2": 30.40, "f3": 4.2, "f8": 3.5, "f24": 114.39, "f26": "20150121"},
        {"f12": "000002", "f14": "无效价", "f2": 0, "f3": 0, "f8": 0, "f24": 99.0, "f26": "19910129"},
    ]

    monkeypatch.setattr(sm, "_fetch_eastmoney_momentum_page", lambda fs, pn: (mock_rows, 5500))
    rows, total = sm._fetch_live_momentum_ranking("all", None)
    assert total == 5500
    assert [r["ticker"] for r in rows] == ["sz300413", "sh688018", "sh600519"]
    assert [r["rank"] for r in rows] == [1, 2, 3]
    assert all("ST" not in r["name"] for r in rows)


def test_live_dashboard_signal_classification_and_stop_math(monkeypatch):
    sm._live_cache.clear()
    fake_market = {
        "as_of": "2026-11-27",
        "close": 4600.0,
        "ma": 4500.0,
        "distance_pct": 2.22,
        "change_pct": 1.1,
        "allow_open": True,
        "is_live": True,
    }
    fake_ranked = [
        {
            "ticker": f"sh6000{i:02d}",
            "name": f"测试股{i}",
            "rank": i,
            "momentum_pct": round(100.0 - i, 2),
            "live_price": 100.0,
            "live_change_pct": 10.0 if i == 1 else 2.0,
            "turnover_rate": 3.0,
            "is_live_quote": True,
            "native_quote": None,
        }
        for i in range(1, 26)
    ]
    monkeypatch.setattr(sm, "_fetch_live_csi300_gate", lambda: fake_market)
    monkeypatch.setattr(sm, "_fetch_live_momentum_ranking", lambda scope, u: (fake_ranked, 5200))

    r = _client().get("/strategy/momentum-live?scope=all&refresh=true")
    assert r.status_code == 200
    d = r.json()
    assert d["ranking_is_live"] is True
    assert d["universe_size"] == 5200
    assert d["allow_open"] is True
    # Rank 1 has +10% change -> limit_up_caution
    assert d["candidates"][0]["signal"] == "limit_up_caution"
    # Rank 2..20 -> buy_priority, stop = 100 * 0.88 = 88.0
    assert d["candidates"][1]["signal"] == "buy_priority"
    assert d["candidates"][1]["reference_stop"] == 88.0
    # Rank 21 -> watch_backup
    assert d["candidates"][20]["signal"] == "watch_backup"


def test_live_dashboard_gate_closed_overrides_all_buy_signals(monkeypatch):
    sm._live_cache.clear()
    fake_market = {
        "as_of": "2026-11-27",
        "close": 4063.06,
        "ma": 4492.65,
        "distance_pct": -9.56,
        "change_pct": 4.17,
        "allow_open": False,
        "is_live": True,
    }
    fake_ranked = [
        {
            "ticker": f"sh6000{i:02d}",
            "name": f"测试股{i}",
            "rank": i,
            "momentum_pct": 50.0 - i,
            "live_price": 50.0,
            "live_change_pct": 1.5,
            "turnover_rate": 2.0,
            "is_live_quote": True,
            "native_quote": None,
        }
        for i in range(1, 22)
    ]
    monkeypatch.setattr(sm, "_fetch_live_csi300_gate", lambda: fake_market)
    monkeypatch.setattr(sm, "_fetch_live_momentum_ranking", lambda scope, u: (fake_ranked, 5200))

    r = _client().get("/strategy/momentum-live?scope=all&refresh=true")
    assert r.status_code == 200
    d = r.json()
    assert d["allow_open"] is False
    assert all(c["signal"] == "gate_closed" for c in d["candidates"])
    assert all(c["reference_stop"] == 44.0 for c in d["candidates"])


def test_live_dashboard_falls_back_cleanly_when_eastmoney_fails(monkeypatch):
    sm._live_cache.clear()
    monkeypatch.setattr(sm, "_fetch_live_csi300_gate", lambda: None)
    monkeypatch.setattr(
        sm,
        "_fetch_live_momentum_ranking",
        lambda scope, u: (_ for _ in ()).throw(RuntimeError("upstream timeout")),
    )
    monkeypatch.setattr(sm, "_fetch_batch_quotes", lambda tickers: {})

    r = _client().get("/strategy/momentum-live?scope=reference793&refresh=true")
    assert r.status_code == 200
    d = r.json()
    assert d["ranking_is_live"] is False
    assert len(d["candidates"]) == 40
