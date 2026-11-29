"use client";

import { useState } from "react";
import { Search, TrendingUp } from "lucide-react";

import { Header } from "@/components/header";
import { HotStockSection } from "@/components/hot-stock-section";
import { MarketOverview } from "@/components/market-overview";
import { MarketSentimentPanel } from "@/components/market-sentiment";
import { StockSearch } from "@/components/stock-search";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { HotStockMode } from "@/lib/api";


const MODES: Array<{ value: HotStockMode; label: string }> = [
  { value: "hot", label: "综合热度" },
  { value: "amount", label: "成交额" },
  { value: "gainers", label: "涨幅" },
];

export default function DashboardPage() {
  const [searchOpen, setSearchOpen] = useState(false);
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
              实时追踪 A 股、港股与美股的核心指数、市场情绪与热点资金动向
            </p>
          </div>
          <Button onClick={() => setSearchOpen(true)} className="shadow-xs">
            <Search className="mr-2 h-4 w-4" />
            搜索股票或 ETF
          </Button>
        </div>

        <MarketOverview />

        <MarketSentimentPanel />

        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 shadow-xs">
            <div className="flex items-center gap-2 font-semibold tracking-tight">
              <TrendingUp className="h-4 w-4 text-primary" />
              <span>热门股票排行</span>
            </div>
            <div className="inline-flex rounded-lg border border-border/70 bg-muted/60 p-1">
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

          <HotStockSection market="CN" mode={mode} />
          <HotStockSection market="HK" mode={mode} />
          <HotStockSection market="US" mode={mode} />
        </section>

        <p className="pb-2 text-center text-xs text-muted-foreground">
          热度来自成交额、涨跌幅、换手率和量比的综合评分，仅供参考，不构成投资建议。
        </p>
      </main>
    </>
  );
}
