"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  SeriesMarker,
  Time,
  createChart,
  createSeriesMarkers,
} from "lightweight-charts";

import { CapitalFlowCard } from "@/components/capital-flow-card";
import { LiveDecisionMonitor } from "@/components/live-decision-monitor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Trade = {
  entry_date: string;
  exit_date: string;
  entry_price: number;
  exit_price: number;
  entry_reason?: string;
  exit_reason: string;
  ret_pct: number;
};

type Payload = {
  ticker: string;
  name: string;
  price_basis: string;
  bars: [string, number, number, number, number, number][];
  trades: Trade[];
  eligibility: string;
  in_reference793: boolean;
};

type Gate = {
  signal_as_of: string;
  selected_rank: { rank: number; momentum_pct: number } | null;
  market: { as_of: string; close: number; ma: number };
  allow_new_by_snapshot: boolean;
};

type OpenTrade = {
  entry_date: string;
  entry_price: number;
  stop_price: number;
  held_sessions: number;
  unrealized_pct: number;
};

type Analysis = {
  name: string;
  in_reference793: boolean;
  eligibility: string;
  analyzed_at: string;
  stock_as_of: string;
  signal_as_of: string;
  momentum_pct: number | null;
  data_fresh: boolean;
  bars: Payload["bars"];
  market: Gate["market"] & { allow_open: boolean };
  trades?: Trade[];
  open_trade?: OpenTrade | null;
  note: string;
};

const REASONS: Record<string, string> = {
  stop: "止损卖 (-10%)",
  take_profit: "移动止盈",
  trend_break: "破MA20卖",
  time: "持有到期",
  end_of_period: "回测期末清算",
};

export function MomentumDecisionChart({
  ticker,
  scope = "reference793",
}: {
  ticker: string;
  scope?: string;
}) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(-1);
  const [rank, setRank] = useState<{ rank: number; momentum_pct: number } | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const container = useRef<HTMLDivElement>(null);

  async function refresh(signal?: AbortSignal) {
    setAnalyzing(true);
    setAnalysisError("");
    try {
      const r = await fetch(`/api/strategy/reanalyze/${encodeURIComponent(ticker)}`, {
        cache: "no-store",
        signal,
      });
      const a = await r.json();
      if (!r.ok) throw Error(a.detail ?? "实时分析获取失败");
      if (!signal?.aborted) {
        setAnalysis(a);
        setData((prev) =>
          prev ?? {
            ticker,
            name: a.name,
            price_basis: "hfq",
            bars: a.bars,
            trades: a.trades ?? [],
            eligibility: a.eligibility,
            in_reference793: a.in_reference793,
          }
        );
        setSelected(-1);
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError") {
        setAnalysisError(e.message);
      }
    } finally {
      if (!signal?.aborted) setAnalyzing(false);
    }
  }

  useEffect(() => {
    const abort = new AbortController();
    async function loadArchive() {
      try {
        const r = await fetch(
          `/strategy/momentum/${encodeURIComponent(ticker)}.json.gz`,
          { signal: abort.signal }
        );
        if (!r.ok) return;
        const bytes = new Uint8Array(await r.arrayBuffer());
        const text =
          bytes[0] === 31 && bytes[1] === 139
            ? await new Response(
                new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
              ).text()
            : new TextDecoder().decode(bytes);
        const p = JSON.parse(text) as Payload;
        if (p.ticker === ticker && p.price_basis === "hfq") {
          setData(p);
        }
      } catch (e) {
        if (e instanceof Error && e.name !== "AbortError") {
          setError(e.message);
        }
      }
    }

    setData(null);
    setRank(null);
    setError("");
    void loadArchive();
    void refresh(abort.signal);

    fetch(
      `/api/strategy/momentum-selected?scope=${scope}&ticker=${encodeURIComponent(ticker)}`,
      { signal: abort.signal }
    )
      .then((r) => r.json())
      .then((g: Gate) => setRank(g.selected_rank))
      .catch(() => {});

    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker, scope]);

  useEffect(() => {
    if (!data || !container.current) return;
    const host = container.current;
    const bars = selected < 0 && analysis ? analysis.bars : data.bars;
    if (!bars.length) return;

    const chart = createChart(host, {
      width: host.clientWidth,
      height: 420,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8993a4",
      },
      grid: {
        vertLines: { color: "#8893a420" },
        horzLines: { color: "#8893a420" },
      },
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: "#ef4444",
      downColor: "#10b981",
      borderVisible: false,
      wickUpColor: "#ef4444",
      wickDownColor: "#10b981",
    });
    candles.setData(
      bars.map((b) => ({
        time: b[0] as Time,
        open: b[1],
        high: b[2],
        low: b[3],
        close: b[4],
      }))
    );

    const vol = chart.addSeries(HistogramSeries, {
      priceScaleId: "",
      priceFormat: { type: "volume" },
    });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } });
    vol.setData(
      bars.map((b) => ({
        time: b[0] as Time,
        value: b[5],
        color: b[4] >= b[1] ? "#ef444455" : "#10b98155",
      }))
    );

    if (bars.length >= 20) {
      const ma20Series = chart.addSeries(LineSeries, {
        color: "#f59e0b",
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "MA20",
      });
      const ma20Data = bars.slice(19).map((b, idx) => {
        const slice = bars.slice(idx, idx + 20);
        const avg = slice.reduce((acc, row) => acc + row[4], 0) / 20;
        return { time: b[0] as Time, value: avg };
      });
      ma20Series.setData(ma20Data);
    }

    const liveTrades = analysis?.trades?.length ? analysis.trades : data.trades;
    const activeTrades = selected < 0 ? liveTrades : data.trades.length ? data.trades : liveTrades;
    const barDates = new Set(bars.map((b) => b[0]));

    const markers: SeriesMarker<Time>[] = activeTrades.flatMap((t) => {
      const m: SeriesMarker<Time>[] = [];
      if (barDates.has(t.entry_date)) {
        m.push({
          time: t.entry_date as Time,
          position: "belowBar" as const,
          color: "#2563eb",
          shape: "arrowUp" as const,
          text: t.entry_reason ?? "买",
        });
      }
      if (barDates.has(t.exit_date)) {
        m.push({
          time: t.exit_date as Time,
          position: "aboveBar" as const,
          color: "#f97316",
          shape: "arrowDown" as const,
          text: REASONS[t.exit_reason] ?? "卖",
        });
      }
      return m;
    });
    if (selected < 0 && analysis?.open_trade && barDates.has(analysis.open_trade.entry_date)) {
      markers.push({
        time: analysis.open_trade.entry_date as Time,
        position: "belowBar" as const,
        color: "#16a34a",
        shape: "arrowUp" as const,
        text: "持仓买点",
      });
    }
    markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    createSeriesMarkers(candles, markers);

    const trade = activeTrades[selected];
    if (trade) {
      const stop = chart.addSeries(LineSeries, {
        color: "#d946ef",
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        title: "12% 止损线",
      });
      stop.setData(
        bars
          .filter((b) => b[0] >= trade.entry_date && b[0] <= trade.exit_date)
          .map((b) => ({ time: b[0] as Time, value: trade.entry_price * 0.9 }))
      );
      const first = bars.findIndex((b) => b[0] === trade.entry_date);
      const last = bars.findIndex((b) => b[0] === trade.exit_date);
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, first - 15),
        to: Math.min(bars.length - 1, last + 15),
      });
    } else {
      if (analysis?.open_trade) {
        const openStop = chart.addSeries(LineSeries, {
          color: "#d946ef",
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: true,
          title: "当前12%止损",
        });
        openStop.setData(
          bars
            .filter((b) => b[0] >= analysis.open_trade!.entry_date)
            .map((b) => ({ time: b[0] as Time, value: analysis.open_trade!.stop_price }))
        );
      }
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, bars.length - 160),
        to: bars.length - 1,
      });
    }

    const observer = new ResizeObserver(() =>
      chart.applyOptions({ width: host.clientWidth })
    );
    observer.observe(host);
    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [data, selected, analysis]);

  const displayTrades =
    analysis?.trades && analysis.trades.length > 0
      ? analysis.trades
      : data?.trades ?? [];
  const gateOpen = analysis ? analysis.market.allow_open && analysis.data_fresh : false;
  const verdict = !analysis
    ? analyzing
      ? "正在获取最新行情计算..."
      : "等待实时分析"
    : scope === "reference793" && data && !data.in_reference793
    ? "不在原 793 策略池（仅供参考）"
    : !analysis.data_fresh
    ? "最新交易日数据未就绪"
    : !analysis.market.allow_open
    ? "大盘低于 MA120 · 暂停开新仓"
    : analysis.momentum_pct === null
    ? "周线样本不足"
    : "大盘门控通过 · 符合动量跟踪条件";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/strategy"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border/80 bg-card text-muted-foreground transition-colors hover:text-foreground"
            aria-label="返回策略工作台"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                {data?.name ?? ticker}
              </h1>
              <Badge variant="outline" className="font-mono text-xs">
                {ticker}
              </Badge>
              {rank && (
                <Badge variant="secondary" className="text-xs">
                  策略排名 #{rank.rank}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              动量轮动＋MA120 实时买卖决策视图
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          disabled={analyzing}
          onClick={() => void refresh()}
        >
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", analyzing && "animate-spin")} />
          {analyzing ? "实时计算中..." : "刷新实时分析"}
        </Button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
          {error}
        </p>
      )}
      {analysisError && (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs">
          {analysisError}
        </p>
      )}

      {/* 4-Card Live Decision Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card
          className={cn(
            "border shadow-xs",
            gateOpen ? "border-emerald-500/35 bg-emerald-500/[0.04]" : "border-border/80"
          )}
        >
          <CardContent className="p-4">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {gateOpen ? (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
              )}
              <span>实时策略结论</span>
            </div>
            <p className="mt-1.5 text-sm font-semibold">{verdict}</p>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">实时 12 周动量</p>
            <p className="mt-1.5 text-xl font-bold tabular-nums">
              {analysis?.momentum_pct != null
                ? `${analysis.momentum_pct >= 0 ? "+" : ""}${analysis.momentum_pct.toFixed(2)}%`
                : rank
                ? `+${rank.momentum_pct.toFixed(2)}%`
                : "--"}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              日线截至 {analysis?.stock_as_of ?? data?.bars.at(-1)?.[0] ?? "--"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">沪深300 vs MA120</p>
            <p className="mt-1.5 text-base font-bold tabular-nums">
              {analysis
                ? `${analysis.market.close.toFixed(1)} / ${analysis.market.ma.toFixed(1)}`
                : "--"}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {analysis
                ? analysis.market.allow_open
                  ? "站上均线 · 允许开仓"
                  : "低于均线 · 暂停开仓"
                : "获取中..."}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs">
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">止损与卖出纪律</p>
            <p className="mt-1.5 text-sm font-semibold">-12% 止损 · 21 日到期</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              单笔目标 5% · 遵守 T+1
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Live Institutional Capital Flow & Chip Accumulation */}
      <CapitalFlowCard ticker={ticker} />

      {/* Live Quote & Personal Stop-Loss Monitor */}
      <LiveDecisionMonitor ticker={ticker} />

      {/* Chart Card */}
      {data && (
        <Card className="border-border/80 shadow-xs">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold">
                  {selected < 0
                    ? `实时后复权 K 线（截至 ${analysis?.stock_as_of ?? data.bars.at(-1)?.[0] ?? "--"}）`
                    : "历史回测买卖点回放"}
                </CardTitle>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {selected < 0
                    ? "蓝色箭头=策略买点，橙色箭头=止损/到期卖点，紫线=12%参考止损线（基于近1年实时日线动态计算）。"
                    : "蓝箭头=策略买入，橙箭头=策略卖出，紫线=12% 参考止损线。"}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-border/80 bg-muted/60 p-0.5">
                <button
                  type="button"
                  aria-pressed={selected < 0}
                  onClick={() => setSelected(-1)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium transition-all",
                    selected < 0
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  实时走势 ({displayTrades.length}笔信号)
                </button>
                <button
                  type="button"
                  disabled={!displayTrades.length}
                  aria-pressed={selected >= 0}
                  onClick={() => setSelected(displayTrades.length - 1)}
                  className={cn(
                    "rounded-md px-3 py-1 text-xs font-medium transition-all disabled:opacity-40",
                    selected >= 0
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  定位最近买卖
                </button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div ref={container} className="w-full" style={{ height: 420 }} />
          </CardContent>
        </Card>
      )}

      {/* Strategy Trade Signals */}
      {data && displayTrades.length > 0 && (
        <Card className="border-border/80 shadow-xs">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold">
              策略买卖点记录（近 1 年共 {displayTrades.length} 笔 · 点击定位 K 线）
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="max-h-72 overflow-auto">
              <table className="w-full min-w-[520px] text-left text-xs sm:text-sm">
                <thead className="border-b text-muted-foreground">
                  <tr>
                    <th className="py-2 font-medium">买入日期</th>
                    <th className="py-2 font-medium">卖出日期</th>
                    <th className="py-2 font-medium">退出原因</th>
                    <th className="py-2 text-right font-medium">净收益率</th>
                    <th className="py-2 text-right font-medium">定位</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {displayTrades.map((t, i) => (
                    <tr
                      key={`${t.entry_date}-${i}`}
                      className={cn(selected === i && "bg-primary/5")}
                    >
                      <td className="py-2.5 tabular-nums">{t.entry_date}</td>
                      <td className="py-2.5 tabular-nums">{t.exit_date}</td>
                      <td className="py-2.5">{REASONS[t.exit_reason] ?? t.exit_reason}</td>
                      <td
                        className={cn(
                          "py-2.5 text-right font-semibold tabular-nums",
                          t.ret_pct >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        )}
                      >
                        {t.ret_pct >= 0 ? "+" : ""}
                        {t.ret_pct.toFixed(2)}%
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          size="sm"
                          variant={selected === i ? "default" : "outline"}
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setSelected(i)}
                        >
                          查看
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
