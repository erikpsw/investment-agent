"use client";

import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, Flame, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type HotStockMarket, type HotStockMode } from "@/lib/api";
import { cn } from "@/lib/utils";


const MARKET_LABELS: Record<HotStockMarket, string> = {
  CN: "A 股",
  HK: "港股",
  US: "美股",
};

const RANK_STYLE = [
  "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  "bg-orange-500/15 text-orange-700 border-orange-500/30 dark:text-orange-300",
];

function formatAmount(value: number) {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
  return value.toFixed(0);
}

export function HotStockSection({
  market,
  mode,
}: {
  market: HotStockMarket;
  mode: HotStockMode;
}) {
  const query = useQuery({
    queryKey: ["hot-stocks", market, mode],
    queryFn: () => api.getHotStocks(market, mode, 6),
    staleTime: 10 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  if (query.isLoading) {
    return (
      <Card className="border-border/80 shadow-xs">
        <CardHeader><Skeleton className="h-6 w-36" /></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-32 rounded-xl" />)}
        </CardContent>
      </Card>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Card className="border-border/80 shadow-xs">
        <CardHeader><CardTitle className="text-base">{MARKET_LABELS[market]}热门股票</CardTitle></CardHeader>
        <CardContent className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />该市场热门数据暂时不可用</span>
          <Button variant="outline" size="sm" onClick={() => query.refetch()}><RefreshCw className="mr-2 h-4 w-4" />重试</Button>
        </CardContent>
      </Card>
    );
  }

  const result = query.data.result;
  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="gap-1.5 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <Flame className="h-4 w-4 text-orange-500" />
            {MARKET_LABELS[market]}热门股票
            {query.isFetching && (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
            )}
          </CardTitle>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {result.stale && <Badge variant="outline" className="text-[11px]">历史快照</Badge>}
            <span className="tabular-nums">{result.generated_at ? new Date(result.generated_at).toLocaleString("zh-CN") : "--"}</span>
          </div>
        </div>
        <div className="text-xs text-muted-foreground">{result.source}</div>
      </CardHeader>
      <CardContent className={cn("grid gap-3 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3", query.isPlaceholderData && "opacity-65")}>
        {result.items.map((item, index) => {
          const positive = item.today_change_percent > 0;
          const negative = item.today_change_percent < 0;
          const heatPercent = Math.max(8, Math.min(100, item.heat_score));
          const changePill = positive
            ? "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
            : negative
            ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400"
            : "bg-muted text-muted-foreground";

          return (
            <Link
              key={item.ticker}
              href={`/stock/${encodeURIComponent(item.ticker)}`}
              className="group flex flex-col justify-between rounded-xl border border-border/75 bg-background/60 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums",
                      RANK_STYLE[index] ?? "border-border bg-muted/70 text-muted-foreground"
                    )}
                  >
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold tracking-tight group-hover:text-primary">{item.name}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">{item.ticker}</div>
                  </div>
                </div>
                <Badge variant="secondary" className="shrink-0 tabular-nums text-[11px]">
                  热度 {item.heat_score.toFixed(0)}
                </Badge>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <div className="text-lg font-bold tracking-tight tabular-nums">
                  {item.price.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}
                </div>
                <div className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", changePill)}>
                  {positive ? "+" : ""}{item.today_change_percent.toFixed(2)}%
                </div>
              </div>

              <div className="mt-2.5 space-y-1.5">
                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-orange-400 to-rose-500 transition-all"
                    style={{ width: `${heatPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                  <span>成交额 {formatAmount(item.amount)}</span>
                  <span>查看详情 →</span>
                </div>
              </div>
            </Link>
          );
        })}
      </CardContent>
    </Card>
  );
}
