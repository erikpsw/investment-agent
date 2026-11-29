"""
Investment Agent FastAPI Backend
"""
import os
import sys
from pathlib import Path
from contextlib import asynccontextmanager

sys.path.insert(0, str(Path(__file__).parent.parent.parent))

# 加载 .env 文件（在其他导入之前）
try:
    from dotenv import load_dotenv
    env_path = Path(__file__).parent.parent / ".env"
    if env_path.exists():
        load_dotenv(env_path)
        print(f"[Startup] Loaded .env from {env_path}")
except ImportError:
    pass

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

if os.getenv("SUPABASE_KEY") and not os.getenv("SUPABASE_ANON_KEY"):
    os.environ["SUPABASE_ANON_KEY"] = os.environ["SUPABASE_KEY"]

from investment.api.routes import quotes, search, history, futures, financials, analysis, reports, financial_history, report_analysis, pdf_analysis, news, foreign_reports, disclosure, stock_picker, monitor, sectors, sentiment, portfolio, formula_ranking, watchlists, tokens
from investment.api.routes import hot_stocks


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Preload search data on startup"""
    # 检查是否使用 Supabase（如果配置了就不用预加载本地数据）
    if os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_ANON_KEY"):
        print("[Startup] Using Supabase for search, skipping local preload")
    else:
        print("Preloading stock search data...")
        from investment.data.stock_search import get_stock_search
        searcher = get_stock_search()
        searcher._load_data()
        print(f"Loaded {len(searcher._stocks) if searcher._stocks is not None else 0} stocks")
    yield


app = FastAPI(
    title="Investment Agent API",
    description="A股/港股/美股行情数据 API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(quotes.router, prefix="/api", tags=["quotes"])
from investment.api.routes import selected_momentum
app.include_router(selected_momentum.router, prefix="/api", tags=["selected-momentum"])
app.include_router(search.router, prefix="/api", tags=["search"])
app.include_router(history.router, prefix="/api", tags=["history"])
app.include_router(hot_stocks.router, prefix="/api", tags=["hot-stocks"])
app.include_router(futures.router, prefix="/api", tags=["futures"])
app.include_router(financials.router, prefix="/api", tags=["financials"])
app.include_router(analysis.router, prefix="/api", tags=["analysis"])
app.include_router(reports.router, prefix="/api", tags=["reports"])
app.include_router(financial_history.router, prefix="/api", tags=["financial-history"])
app.include_router(report_analysis.router, prefix="/api", tags=["report-analysis"])
app.include_router(pdf_analysis.router, prefix="/api", tags=["pdf-analysis"])
app.include_router(news.router, prefix="/api", tags=["news"])
app.include_router(foreign_reports.router, prefix="/api/foreign", tags=["foreign-reports"])
app.include_router(disclosure.router, prefix="/api", tags=["disclosure"])
app.include_router(stock_picker.router, prefix="/api", tags=["stock-picker"])
app.include_router(monitor.router, prefix="/api", tags=["monitor"])
app.include_router(sectors.router, prefix="/api", tags=["sectors"])
app.include_router(sentiment.router, prefix="/api", tags=["sentiment"])
app.include_router(portfolio.router, prefix="/api", tags=["portfolio"])
app.include_router(tokens.router, prefix="/api", tags=["tokens"])
app.include_router(watchlists.router, prefix="/api", tags=["watchlists"])
from investment.api.routes import score_tracking
app.include_router(score_tracking.router, prefix="/api", tags=["score-tracking"])
app.include_router(formula_ranking.router, prefix="/api", tags=["formula-ranking"])
from investment.api.routes import ai_screener
app.include_router(ai_screener.router, prefix="/api", tags=["ai-screener"])
try:
    from investment.api.routes import strategy
    app.include_router(strategy.router, prefix="/api", tags=["strategy"])
except ImportError:
    pass


@app.get("/")
async def root():
    return {"message": "Investment Agent API", "version": "1.0.0"}


@app.get("/health")
async def health():
    return {"status": "ok"}
