"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, Layers, RefreshCw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type CapitalFlowResult = {
  ticker: string;
  market: string;
  score: number;
  stage: "accumulating" | "inflow" | "neutral" | "distributing";
  stage_label: string;
  trade_impact: string;
  stealth_accumulation: boolean;
  retail_divergence: boolean;
  metrics: {
    cmf_20: number | null;
    up_down_vol_ratio: number | null;
    vwap_20: number | null;
    price_vs_vwap_pct: number | null;
    vol_ratio_20: number | null;
    main_net_5d: number | null;
    main_net_10d: number | null;
    super_large_net_5d: number | null;
    inflow_days_10d: number | null;
    flow_days_total: number;
  };
  evidences: string[];
  daily_flow: Array<{
    date: string;
    main_net: number;
    main_ratio: number;
  }>;
  data_sources: {
    has_main_force_flow: boolean;
    bars_count: number;
    as_of: string;
  };
  updated_at: string;
};

const STAGE_STYLES: Record<CapitalFlowResult["stage"], string> = {
  accumulating:
    "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  inflow:
    "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  neutral:
    "border-border bg-muted text-muted-foreground",
  distributing:
    "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

function formatYuan(value: number | null) {
  if (value == null) return "--";
  const sign = value >= 0 ? "+" : "-";
  const av = Math.abs(value);
  if (av >= 1e8) return `${sign}${(av / 1e8).toFixed(2)}亿`;
  if (av >= 1e4) return `${sign}${(av / 1e4).toFixed(0)}万`;
  return `${sign}${av.toFixed(0)}`;
}

export function CapitalFlowCard({ ticker }: { ticker: string }) {
  const query = useQuery<{ status: string; result: CapitalFlowResult }>({
    queryKey: ["capital-flow", ticker],
    queryFn: async () => {
      const r = await fetch(`/api/stock/capital-flow/${encodeURIComponent(ticker)}`);
      if (!r.ok) throw new Error("资金流分析暂不可用");
      return r.json();
    },
    staleTime: 120_000,
  });

  if (query.isLoading) {
    return (
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-2">
          <Skeleton className="h-5 w-48" />
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-lg" />
          ))}
        </CardContent>
      </Card>
    );
  }

  const d = query.data?.result;
  if (
    query.isError ||
    !d ||
    typeof d.score !== "number" ||
    !d.metrics ||
    !d.data_sources
  ) {
    return null;
  }

  const dailyFlow = Array.isArray(d.daily_flow) ? d.daily_flow : [];
  const evidences = Array.isArray(d.evidences) ? d.evidences : [];
  const maxAbsFlow = Math.max(
    1,
    ...dailyFlow.map((item) => Math.abs(item.main_net))
  );

  return (
    <Card className="border-border/80 shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 text-primary" />
            <CardTitle className="text-base font-semibold tracking-tight">
              主力资金流与筹码收集识别
            </CardTitle>
            <Badge
              variant="outline"
              className={cn("text-xs font-semibold", STAGE_STYLES[d.stage])}
            >
              {d.stage_label} · {d.score.toFixed(0)}分
            </Badge>
            {d.stealth_accumulation && (
              <Badge
                variant="outline"
                className="border-amber-500/35 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
              >
                <Sparkles className="mr-1 h-3 w-3" />
                低位温和吸筹
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground tabular-nums">
              数据截至 {d.data_sources.as_of || "--"}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              aria-label="刷新资金流"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", query.isFetching && "animate-spin")}
              />
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{d.trade_impact}</p>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* 4 Key Quant Metrics */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {d.data_sources.has_main_force_flow ? (
            <>
              <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">近5日主力净流</p>
                <p
                  className={cn(
                    "mt-1 text-base font-bold tabular-nums",
                    (d.metrics.main_net_5d ?? 0) >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {formatYuan(d.metrics.main_net_5d)}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">近10日净流入天数</p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {d.metrics.inflow_days_10d ?? "--"} / {d.metrics.flow_days_total} 天
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">20日均量比</p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {d.metrics.vol_ratio_20 != null ? `${d.metrics.vol_ratio_20.toFixed(2)}x` : "--"}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-background/60 p-3">
                <p className="text-[11px] text-muted-foreground">20日筹码重心</p>
                <p className="mt-1 text-base font-bold tabular-nums">
                  {d.metrics.vwap_20 != null ? d.metrics.vwap_20.toFixed(2) : "--"}
                </p>
              </div>
            </>
          )}

          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <p className="text-[11px] text-muted-foreground">涨跌量能比 (20D)</p>
            <p
              className={cn(
                "mt-1 text-base font-bold tabular-nums",
                (d.metrics.up_down_vol_ratio ?? 1) >= 1.25
                  ? "text-emerald-600 dark:text-emerald-400"
                  : (d.metrics.up_down_vol_ratio ?? 1) <= 0.8
                  ? "text-rose-600 dark:text-rose-400"
                  : ""
              )}
            >
              {d.metrics.up_down_vol_ratio != null
                ? `${d.metrics.up_down_vol_ratio.toFixed(2)}x`
                : "--"}
            </p>
          </div>

          <div className="rounded-lg border border-border/70 bg-background/60 p-3">
            <p className="text-[11px] text-muted-foreground">20日 CMF / 成本偏离</p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {d.metrics.cmf_20 != null
                ? `${d.metrics.cmf_20 >= 0 ? "+" : ""}${d.metrics.cmf_20.toFixed(2)}`
                : "--"}
              {d.metrics.price_vs_vwap_pct != null && (
                <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                  ({d.metrics.price_vs_vwap_pct >= 0 ? "+" : ""}
                  {d.metrics.price_vs_vwap_pct.toFixed(1)}%)
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Mini 10-Day Main-Force Net Flow Bar Chart (when available) */}
        {dailyFlow.length > 0 && (
          <div className="rounded-lg border border-border/70 bg-muted/30 p-3">
            <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Activity className="h-3 w-3" />
                近 {dailyFlow.length} 日主力净流入走势
              </span>
              <span>绿=净流入 · 红=净流出</span>
            </div>
            <div className="grid grid-cols-10 items-end gap-1.5" style={{ height: 56 }}>
              {dailyFlow.map((item) => {
                const h = Math.max(12, Math.round((Math.abs(item.main_net) / maxAbsFlow) * 100));
                const positive = item.main_net >= 0;
                return (
                  <div
                    key={item.date}
                    title={`${item.date}: ${formatYuan(item.main_net)} (${item.main_ratio}%)`}
                    className="flex h-full flex-col items-center justify-end gap-1"
                  >
                    <div
                      className={cn(
                        "w-full rounded-t-sm transition-all",
                        positive ? "bg-emerald-500/80" : "bg-rose-500/75"
                      )}
                      style={{ height: `${h}%` }}
                    />
                    <span className="text-[9px] text-muted-foreground tabular-nums">
                      {item.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Evidence Bullets */}
        <div className="flex flex-wrap gap-1.5">
          {evidences.map((ev) => (
            <span
              key={ev}
              className="rounded-md border border-border/70 bg-muted/45 px-2.5 py-1 text-xs text-muted-foreground"
            >
              {ev}
            </span>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
