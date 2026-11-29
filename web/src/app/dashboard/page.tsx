"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Compass, TrendingUp } from "lucide-react";

import { Header } from "@/components/header";
import { HotStockSection } from "@/components/hot-stock-section";
import { MarketOverview } from "@/components/market-overview";
import { MarketSentimentPanel } from "@/components/market-sentiment";
import { StockSearch } from "@/components/stock-search";
import { cn } from "@/lib/utils";
import type { HotStockMarket, HotStockMode } from "@/lib/api";

const MARKETS: Array<{ value: HotStockMarket; label: string }> = [
  { value: "CN", label: "A 股" },
  { value: "US", label: "美股" },
  { value: "HK", label: "港股" },
];

const MODES: Array<{ value: HotStockMode; label: string }> = [
  { value: "hot", label: "综合热度" },
  { value: "amount", label: "成交额" },
  { value: "gainers", label: "涨幅" },
];

export default function DashboardPage() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [market, setMarket] = useState<HotStockMarket>("CN");
  const [mode, setMode] = useState<HotStockMode>("hot");

  return (
    <>
      <Header onSearchClick={() => setSearchOpen(true)} />
      <StockSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-5">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">投资仪表盘</h1>
            <p className="text-sm text-muted-foreground">
              实时追踪全球核心指数、大盘情绪仓位与市场热点资金
            </p>
          </div>
          <Link
            href="/strategy"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-opacity hover:opacity-90"
          >
            <Compass className="h-4 w-4" />
            实时买卖点
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>

        <MarketOverview />

        <MarketSentimentPanel />

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 font-semibold tracking-tight">
                <TrendingUp className="h-4 w-4 text-primary" />
                <span>热门股票排行</span>
              </div>
              <div className="inline-flex rounded-lg border border-border/70 bg-muted/60 p-0.5">
                {MARKETS.map((item) => {
                  const active = market === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setMarket(item.value)}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-all",
                        active
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="inline-flex rounded-lg border border-border/70 bg-muted/60 p-0.5">
              {MODES.map((item) => {
                const active = mode === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setMode(item.value)}
                    className={cn(
                      "rounded-md px-3 py-1 text-xs font-medium transition-all",
                      active
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <HotStockSection market={market} mode={mode} />
        </section>
      </main>
    </>
  );
}
