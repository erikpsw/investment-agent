"use client";

import { TrendingUp, TrendingDown, Minus, RefreshCw, Globe } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { useMarketOverview } from "@/hooks/use-market";
import { cn, formatNumber, formatPercent } from "@/lib/utils";
import { marketIndexHref } from "@/lib/market-index";

const MARKET_BADGE_STYLE: Record<string, string> = {
  CN: "border-rose-200/80 bg-rose-500/10 text-rose-700 dark:border-rose-800/50 dark:text-rose-300",
  HK: "border-violet-200/80 bg-violet-500/10 text-violet-700 dark:border-violet-800/50 dark:text-violet-300",
  US: "border-blue-200/80 bg-blue-500/10 text-blue-700 dark:border-blue-800/50 dark:text-blue-300",
};

export function MarketOverview() {
  const { data, isLoading, refetch, isFetching } = useMarketOverview();

  if (isLoading) {
    return <MarketOverviewSkeleton />;
  }

  const indices = data?.indices || [];

  return (
    <Card data-testid="market-overview" className="border-border/80 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-primary" />
            <CardTitle className="text-base font-semibold tracking-tight">全球主要指数</CardTitle>
            <span className="hidden text-xs text-muted-foreground sm:inline">
              · {indices.length} 个核心基准
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label="刷新指数行情"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
          >
            <RefreshCw
              className={cn("h-4 w-4", isFetching && "animate-spin")}
            />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {indices.map((index) => {
            const isPositive = (index.change_percent ?? 0) > 0;
            const isNegative = (index.change_percent ?? 0) < 0;
            const TrendIcon = isPositive
              ? TrendingUp
              : isNegative
              ? TrendingDown
              : Minus;
            const pillClass = isPositive
              ? "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400"
              : isNegative
              ? "bg-rose-500/10 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400"
              : "bg-muted text-muted-foreground";

            return (
              <Link
                key={index.code}
                href={marketIndexHref(index)}
                className="group flex flex-col justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3.5 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/35 hover:bg-card hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium text-muted-foreground transition-colors group-hover:text-foreground">
                    {index.name}
                  </p>
                  <Badge
                    variant="outline"
                    className={cn("px-1.5 py-0 text-[10px] font-semibold", MARKET_BADGE_STYLE[index.market])}
                  >
                    {index.market}
                  </Badge>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xl font-bold tracking-tight tabular-nums">
                    {index.price != null ? formatNumber(index.price, 2) : "--"}
                  </p>
                  <div className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", pillClass)}>
                    <TrendIcon className="h-3 w-3" />
                    <span>
                      {index.change_percent != null
                        ? formatPercent(index.change_percent)
                        : "--"}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function MarketOverviewSkeleton() {
  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base font-semibold tracking-tight">全球主要指数</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2.5 rounded-xl border border-border/60 bg-background/50 p-3.5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-4 w-8 rounded-full" />
              </div>
              <div className="flex items-baseline justify-between">
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-5 w-14 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
