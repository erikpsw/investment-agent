"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Compass,
  LayoutGrid,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Table2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import { Header } from "@/components/header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type LiveCandidate = {
  ticker: string;
  name: string;
  rank: number;
  momentum_pct: number;
  native_quote: { price: number; as_of: string } | null;
  live_price: number | null;
  live_change_pct: number | null;
  turnover_rate: number | null;
  reference_stop: number | null;
  is_live_quote: boolean;
  signal: "buy_priority" | "watch_backup" | "gate_closed" | "limit_up_caution";
  signal_label: string;
};

type LiveMomentumResponse = {
  version: string;
  scope: "all" | "reference793" | "mainboard";
  signal_as_of: string;
  ranking_is_live?: boolean;
  generated_at: string;
  fetched_at: string;
  universe_size: number;
  ranked_count: number;
  live_quotes_count: number;
  allow_open: boolean;
  market: {
    as_of: string;
    close: number;
    ma: number;
    distance_pct: number;
    change_pct: number | null;
    allow_open: boolean;
    is_live: boolean;
  };
  candidates: LiveCandidate[];
  limitations: string[];
  backtest: {
    results: Array<{
      period: string;
      total_return_pct: number;
      cagr_pct: number;
      max_drawdown_pct: number;
      trades: number;
    }>;
  };
};

type SizeResult = {
  shares: number;
  target_amount: number;
  estimated_cost: number;
  reference_stop: number;
};

type Position = {
  ticker: string;
  name?: string;
  quantity: number;
  avg_cost: number;
  current_price?: number | null;
};

type MainTab = "candidates" | "tools" | "rules";
type FilterMode = "all" | "priority" | "up";

const SIGNAL_STYLES: Record<LiveCandidate["signal"], string> = {
  buy_priority:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  watch_backup:
    "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  limit_up_caution:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  gate_closed:
    "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
};

const RANK_BADGE = [
  "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  "bg-slate-500/15 text-slate-700 border-slate-500/30 dark:text-slate-300",
  "bg-orange-500/15 text-orange-700 border-orange-500/30 dark:text-orange-300",
];

function normalizeTicker(raw: string) {
  const s = raw.trim().toLowerCase();
  if (/^\d{6}$/.test(s)) return (s.startsWith("6") ? "sh" : "sz") + s;
  return s;
}

export default function StrategyPage() {
  const router = useRouter();
  const [scope, setScope] = useState<"all" | "reference793" | "mainboard">("all");
  const [tab, setTab] = useState<MainTab>("candidates");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [keyword, setKeyword] = useState("");
  const [jumpTicker, setJumpTicker] = useState("");

  // Buy sizer state
  const [equity, setEquity] = useState("100000");
  const [cash, setCash] = useState("100000");
  const [price, setPrice] = useState("");
  const [selectedLabel, setSelectedLabel] = useState("");
  const [size, setSize] = useState<SizeResult | null>(null);
  const [sizeError, setSizeError] = useState("");

  // Holding exit checker state
  const [positions, setPositions] = useState<Position[]>([]);
  const [portfolioNote, setPortfolioNote] = useState("");
  const [entry, setEntry] = useState("");
  const [mark, setMark] = useState("");
  const [sessions, setSessions] = useState("");
  const [enteredToday, setEnteredToday] = useState(false);
  const [exitResult, setExitResult] = useState<{
    tone: "hold" | "warn" | "danger";
    title: string;
    detail: string;
  } | null>(null);

  const [refreshTick, setRefreshTick] = useState(0);

  const query = useQuery<LiveMomentumResponse>({
    queryKey: ["strategy-momentum-live", scope, refreshTick],
    queryFn: async () => {
      const qs = refreshTick > 0 ? `&refresh=true` : "";
      const r = await fetch(`/api/strategy/momentum-live?scope=${scope}${qs}`);
      if (!r.ok) throw new Error("实时策略数据加载失败，请稍后重试");
      return r.json();
    },
    staleTime: 45_000,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const fullBacktest = data?.backtest.results.find((r) => r.period === "full");

  const filteredCandidates = useMemo(() => {
    if (!data) return [];
    const q = keyword.trim().toLowerCase();
    return data.candidates.filter((c) => {
      if (filterMode === "priority" && c.rank > 20) return false;
      if (filterMode === "up" && (c.live_change_pct ?? 0) <= 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.ticker.toLowerCase().includes(q)
      );
    });
  }, [data, filterMode, keyword]);

  const handleForceRefresh = () => {
    setRefreshTick((t) => t + 1);
  };

  const handleJump = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeTicker(jumpTicker);
    if (!code) return;
    router.push(`/strategy/stock/${encodeURIComponent(code)}?scope=${scope}`);
  };

  const openSizerForCandidate = (c: LiveCandidate) => {
    if (!c.live_price) return;
    setPrice(String(c.live_price));
    setSelectedLabel(`${c.name} (${c.ticker})`);
    setSize(null);
    setSizeError("");
    setTab("tools");
  };

  async function calculateSize() {
    setSize(null);
    setSizeError("");
    try {
      const r = await fetch("/api/strategy/momentum-selected/size", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          equity: Number(equity),
          cash: Number(cash),
          native_price: Number(price),
        }),
      });
      if (!r.ok) {
        throw new Error("请输入有效的总权益、可用现金与股票现价（现金不能大于权益）。");
      }
      setSize(await r.json());
    } catch (err) {
      setSizeError(err instanceof Error ? err.message : "计算失败");
    }
  }

  async function loadHoldings() {
    setPortfolioNote("正在读取我的 A 股持仓…");
    try {
      const r = await api.getPortfolioPositions(false, false);
      const cn = r.result.positions.filter(
        (p) =>
          p.market !== "CASH" &&
          (p.ticker.startsWith("sh") || p.ticker.startsWith("sz"))
      );
      setPositions(cn);
      setPortfolioNote(
        cn.length > 0
          ? `已载入 ${cn.length} 只 A 股持仓，点击任意一行自动带入检查。`
          : "当前账户暂无 A 股持仓。"
      );
    } catch {
      setPortfolioNote("读取失败，请先登录账号。");
    }
  }

  async function checkExit() {
    setExitResult(null);
    try {
      const r = await fetch("/api/strategy/momentum-selected/holding-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entry_price: Number(entry),
          native_price: Number(mark),
          quote_verified: Number(mark) > 0,
          elapsed_sessions: sessions === "" ? null : Number(sessions),
          entered_today: enteredToday,
        }),
      });
      if (!r.ok) {
        throw new Error("请填写有效的买入价、现价与持有交易日数。");
      }
      const res = await r.json();
      const map: Record<
        string,
        { tone: "hold" | "warn" | "danger"; title: string; detail: string }
      > = {
        stop: {
          tone: "danger",
          title: "触发 12% 止损卖出信号",
          detail: "当前价已跌破原始买入价 × 88%，按策略纪律应立即评估卖出。",
        },
        time_at_close: {
          tone: "warn",
          title: "触发 21 交易日到期卖出",
          detail: "已达回测周期到期计数，计划在收盘前退出并释放仓位。",
        },
        t1_blocked: {
          tone: "warn",
          title: "受 T+1 限制，今日不可卖出",
          detail: "当日新买标的下一交易日方可卖出，请次日开盘复核止损位。",
        },
        hold: {
          tone: "hold",
          title: "继续持有 · 未触发卖出条件",
          detail: "未跌破 12% 止损线且未到期。掉出前 20 名不会单独触发卖出。",
        },
        verify: {
          tone: "warn",
          title: "信息不完整，请补充输入",
          detail: "请同时填写原始买入价、当前现价与已持有交易日数。",
        },
      };
      setExitResult(
        map[res.action] ?? {
          tone: "warn",
          title: "请核验输入",
          detail: "无法判断，请检查输入数值。",
        }
      );
    } catch (err) {
      setExitResult({
        tone: "danger",
        title: "检查失败",
        detail: err instanceof Error ? err.message : "请检查输入后重试",
      });
    }
  }

  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 p-4 sm:p-6 lg:p-8">
        {/* Top Header + Controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Compass className="h-5 w-5 text-primary" />
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                动量轮动买卖点
              </h1>
              {data?.market.is_live && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  实时行情
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              沪深300 MA120 择时门控 · 12 周动量前 20 仓 · 12% 止损 / 21 日到期
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border/80 bg-muted/60 p-0.5">
              {(
                [
                  { id: "all", label: "全A股" },
                  { id: "mainboard", label: "沪深主板" },
                  { id: "reference793", label: "原793池" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScope(item.id)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    scope === item.id
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleJump} className="flex items-center gap-1.5">
              <Input
                value={jumpTicker}
                onChange={(e) => setJumpTicker(e.target.value)}
                placeholder="输入代码查买卖图..."
                aria-label="输入代码查看个股买卖图"
                className="h-9 w-40 bg-card text-xs sm:w-44"
              />
              <Button type="submit" size="sm" variant="outline" className="h-9">
                查图
              </Button>
            </form>

            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleForceRefresh()}
              disabled={query.isFetching}
              className="h-9"
            >
              <RefreshCw
                className={cn("mr-1.5 h-3.5 w-3.5", query.isFetching && "animate-spin")}
              />
              刷新
            </Button>
          </div>
        </div>

        {/* Loading / Error */}
        {query.isLoading && !data && (
          <div className="space-y-4">
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-44 rounded-xl" />
              ))}
            </div>
          </div>
        )}

        {query.isError && !data && (
          <Card className="border-rose-500/40">
            <CardContent className="flex items-center justify-between py-6 text-sm">
              <span>{query.error instanceof Error ? query.error.message : "加载失败"}</span>
              <Button size="sm" onClick={() => void handleForceRefresh()}>
                重试
              </Button>
            </CardContent>
          </Card>
        )}

        {data && (
          <>
            {/* Live Market Gate Banner */}
            <Card
              className={cn(
                "border shadow-xs",
                data.allow_open
                  ? "border-emerald-500/35 bg-emerald-500/[0.04]"
                  : "border-amber-500/40 bg-amber-500/[0.05]"
              )}
            >
              <CardContent className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                      data.allow_open
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    )}
                  >
                    {data.allow_open ? (
                      <ShieldCheck className="h-5 w-5" />
                    ) : (
                      <ShieldAlert className="h-5 w-5" />
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold tracking-tight">
                        {data.allow_open
                          ? "大盘门控通过 · 允许逢空位开新仓"
                          : "大盘低于 MA120 · 暂停新增买点，只管退出"}
                      </h2>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        大盘数据截至 {data.market.as_of}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {data.allow_open
                        ? "沪深300已站上 120 日均线。保留未退出持仓，从前 20 名优先候选中按单笔 5% 权益依次补足空位。"
                        : "沪深300位于 120 日均线下方。暂不开新仓；已有持仓继续按 12% 止损与 21 日到期纪律处理。"}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:shrink-0">
                  <div className="rounded-lg border border-border/70 bg-card/90 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">沪深300现价</p>
                    <p className="mt-0.5 text-base font-bold tabular-nums">
                      {data.market.close.toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/70 bg-card/90 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">MA120 均线</p>
                    <p className="mt-0.5 text-base font-bold tabular-nums">
                      {data.market.ma.toFixed(2)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border/70 bg-card/90 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">偏离 MA120</p>
                    <p
                      className={cn(
                        "mt-0.5 text-base font-bold tabular-nums",
                        data.market.distance_pct >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-600 dark:text-rose-400"
                      )}
                    >
                      {data.market.distance_pct >= 0 ? "+" : ""}
                      {data.market.distance_pct.toFixed(2)}%
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Primary Workspace Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl border border-border/80 bg-muted/60 p-1">
                {(
                  [
                    { id: "candidates", label: `实时候选买卖点 (${data.candidates.length})`, icon: Activity },
                    { id: "tools", label: "仓位与卖出检查", icon: Calculator },
                    { id: "rules", label: "回测与策略规则", icon: CheckCircle2 },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all sm:text-sm",
                      tab === t.id
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <t.icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="text-xs text-muted-foreground tabular-nums">
                {data.ranking_is_live
                  ? `实时扫描全池 ${data.universe_size} 只 · 取前 ${data.candidates.length} 名`
                  : "快照降级排名"}{" "}
                · 截至 {data.signal_as_of}
              </div>
            </div>

            {/* TAB 1: Live Candidates */}
            {tab === "candidates" && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card p-3 shadow-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "all", label: `全部 (${data.candidates.length})` },
                        { id: "priority", label: "优先前20" },
                        { id: "up", label: "今日上涨" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFilterMode(f.id)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          filterMode === f.id
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-background/60 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-1 items-center justify-end gap-2 sm:flex-initial">
                    <div className="relative w-full sm:w-52">
                      <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        placeholder="筛选名称或代码..."
                        className="h-8 bg-background/60 pl-8 text-xs"
                      />
                    </div>
                    <div className="inline-flex rounded-lg border border-border/80 bg-muted/60 p-0.5">
                      <button
                        type="button"
                        onClick={() => setView("cards")}
                        aria-label="卡片视图"
                        className={cn(
                          "rounded-md p-1.5 transition-colors",
                          view === "cards"
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setView("table")}
                        aria-label="表格视图"
                        className={cn(
                          "rounded-md p-1.5 transition-colors",
                          view === "table"
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Table2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {filteredCandidates.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
                      <p>当前榜单前 {data.candidates.length} 名中无匹配标的</p>
                      {keyword.trim() && (
                        <Link
                          href={`/strategy/stock/${encodeURIComponent(normalizeTicker(keyword))}?scope=${scope}`}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                        >
                          直接查看「{keyword.trim()}」实时买卖点图
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </CardContent>
                  </Card>
                ) : view === "cards" ? (
                  <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
                    {filteredCandidates.map((c) => {
                      const pct = c.live_change_pct;
                      const isUp = pct != null && pct > 0;
                      const isDown = pct != null && pct < 0;
                      return (
                        <Card
                          key={c.ticker}
                          className="group border-border/80 transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"
                        >
                          <CardContent className="flex h-full flex-col justify-between gap-3.5 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-start gap-2.5">
                                <span
                                  className={cn(
                                    "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold tabular-nums",
                                    RANK_BADGE[c.rank - 1] ??
                                      "border-border bg-muted/70 text-muted-foreground"
                                  )}
                                >
                                  {c.rank}
                                </span>
                                <div className="min-w-0">
                                  <Link
                                    href={`/strategy/stock/${c.ticker}?scope=${scope}`}
                                    className="block truncate font-semibold tracking-tight hover:text-primary"
                                  >
                                    {c.name}
                                  </Link>
                                  <p className="font-mono text-[11px] text-muted-foreground">
                                    {c.ticker}
                                  </p>
                                </div>
                              </div>
                              <Badge
                                variant="outline"
                                className={cn("shrink-0 text-[11px] font-medium", SIGNAL_STYLES[c.signal])}
                              >
                                {c.signal_label}
                              </Badge>
                            </div>

                            <div className="flex items-baseline justify-between gap-2">
                              <div className="text-2xl font-bold tracking-tight tabular-nums">
                                {c.live_price != null ? `¥${c.live_price.toFixed(2)}` : "--"}
                              </div>
                              <div
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                                  isUp
                                    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                    : isDown
                                    ? "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                                    : "bg-muted text-muted-foreground"
                                )}
                              >
                                {isUp ? (
                                  <TrendingUp className="h-3 w-3" />
                                ) : isDown ? (
                                  <TrendingDown className="h-3 w-3" />
                                ) : null}
                                {pct != null ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : "--"}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/45 p-2.5 text-xs">
                              <div>
                                <span className="text-[11px] text-muted-foreground">12周动量</span>
                                <p className="font-semibold tabular-nums">
                                  +{c.momentum_pct.toFixed(2)}%
                                </p>
                              </div>
                              <div>
                                <span className="text-[11px] text-muted-foreground">
                                  参考止损 (-12%)
                                </span>
                                <p className="font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                                  {c.reference_stop != null ? `¥${c.reference_stop.toFixed(2)}` : "--"}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 flex-1 text-xs"
                                disabled={!c.live_price}
                                onClick={() => openSizerForCandidate(c)}
                              >
                                <Calculator className="mr-1.5 h-3.5 w-3.5" />
                                带入算仓位
                              </Button>
                              <Link
                                href={`/strategy/stock/${c.ticker}?scope=${scope}`}
                                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
                              >
                                实时买卖图
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                ) : (
                  <Card className="border-border/80 shadow-xs">
                    <div className="max-h-[600px] overflow-auto">
                      <table className="w-full min-w-[760px] text-left text-sm">
                        <thead className="sticky top-0 z-10 border-b bg-card text-xs text-muted-foreground">
                          <tr>
                            <th className="p-3 font-medium">排名</th>
                            <th className="p-3 font-medium">股票</th>
                            <th className="p-3 font-medium">信号</th>
                            <th className="p-3 font-medium text-right">实时现价</th>
                            <th className="p-3 font-medium text-right">今日涨跌</th>
                            <th className="p-3 font-medium text-right">12周动量</th>
                            <th className="p-3 font-medium text-right">参考止损(-12%)</th>
                            <th className="p-3 font-medium text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {filteredCandidates.map((c) => {
                            const pct = c.live_change_pct;
                            return (
                              <tr key={c.ticker} className="transition-colors hover:bg-muted/35">
                                <td className="p-3 font-semibold tabular-nums">#{c.rank}</td>
                                <td className="p-3">
                                  <Link
                                    href={`/strategy/stock/${c.ticker}?scope=${scope}`}
                                    className="font-medium hover:text-primary hover:underline"
                                  >
                                    {c.name}
                                  </Link>
                                  <span className="ml-2 font-mono text-xs text-muted-foreground">
                                    {c.ticker}
                                  </span>
                                </td>
                                <td className="p-3">
                                  <Badge
                                    variant="outline"
                                    className={cn("text-[11px]", SIGNAL_STYLES[c.signal])}
                                  >
                                    {c.signal_label}
                                  </Badge>
                                </td>
                                <td className="p-3 text-right font-semibold tabular-nums">
                                  {c.live_price != null ? `¥${c.live_price.toFixed(2)}` : "--"}
                                </td>
                                <td
                                  className={cn(
                                    "p-3 text-right font-medium tabular-nums",
                                    pct != null && pct > 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : pct != null && pct < 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-muted-foreground"
                                  )}
                                >
                                  {pct != null ? `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` : "--"}
                                </td>
                                <td className="p-3 text-right tabular-nums">
                                  +{c.momentum_pct.toFixed(2)}%
                                </td>
                                <td className="p-3 text-right text-rose-600 tabular-nums dark:text-rose-400">
                                  {c.reference_stop != null ? `¥${c.reference_stop.toFixed(2)}` : "--"}
                                </td>
                                <td className="p-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2.5 text-xs"
                                      disabled={!c.live_price}
                                      onClick={() => openSizerForCandidate(c)}
                                    >
                                      算仓位
                                    </Button>
                                    <Link
                                      href={`/strategy/stock/${c.ticker}?scope=${scope}`}
                                      className="inline-flex h-7 items-center rounded-md bg-secondary px-2.5 text-xs font-medium text-secondary-foreground hover:bg-accent"
                                    >
                                      买卖图
                                    </Link>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )}
              </section>
            )}

            {/* TAB 2: Position Sizer + Exit Checker */}
            {tab === "tools" && (
              <div className="grid gap-5 lg:grid-cols-2">
                {/* Buy Sizer */}
                <Card className="border-border/80 shadow-xs">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base font-semibold">
                      买入仓位试算（单笔目标 5%）
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      按总权益 / 20 计算单笔目标，不足时按可用现金缩减并向下取整至 100 股。
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {selectedLabel && (
                      <div className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs font-medium">
                        已带入标的：{selectedLabel}
                      </div>
                    )}
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="space-y-1 text-xs font-medium">
                        <span>总权益（元）</span>
                        <Input
                          type="number"
                          value={equity}
                          onChange={(e) => {
                            setEquity(e.target.value);
                            setSize(null);
                          }}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium">
                        <span>可用现金（元）</span>
                        <Input
                          type="number"
                          value={cash}
                          onChange={(e) => {
                            setCash(e.target.value);
                            setSize(null);
                          }}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium">
                        <span>参考现价（元）</span>
                        <Input
                          type="number"
                          placeholder="例如 25.60"
                          value={price}
                          onChange={(e) => {
                            setPrice(e.target.value);
                            setSize(null);
                          }}
                        />
                      </label>
                    </div>
                    <Button onClick={() => void calculateSize()} className="w-full sm:w-auto">
                      计算建议买入手数
                    </Button>

                    {sizeError && (
                      <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                        {sizeError}
                      </p>
                    )}

                    {size && (
                      <div className="grid grid-cols-2 gap-3 rounded-xl border bg-muted/40 p-4 sm:grid-cols-4">
                        <div>
                          <p className="text-[11px] text-muted-foreground">建议股数</p>
                          <p className="mt-0.5 text-lg font-bold tabular-nums">{size.shares} 股</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">预计含费</p>
                          <p className="mt-0.5 text-lg font-bold tabular-nums">
                            ¥{size.estimated_cost.toFixed(0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">目标仓位</p>
                          <p className="mt-0.5 text-base font-semibold tabular-nums">
                            ¥{size.target_amount.toFixed(0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-muted-foreground">参考止损价</p>
                          <p className="mt-0.5 text-base font-semibold text-rose-600 tabular-nums dark:text-rose-400">
                            ¥{size.reference_stop.toFixed(2)}
                          </p>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Exit Checker */}
                <Card className="border-border/80 shadow-xs">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base font-semibold">
                        持仓卖出条件检查
                      </CardTitle>
                      <Button size="sm" variant="outline" onClick={() => void loadHoldings()}>
                        载入我的 A 股持仓
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      检查 12% 硬止损、21 个交易日到期与 T+1 卖出限制。
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {portfolioNote && (
                      <p className="text-xs text-muted-foreground">{portfolioNote}</p>
                    )}

                    {positions.length > 0 && (
                      <div className="max-h-36 overflow-auto rounded-lg border">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b bg-muted/50 text-muted-foreground">
                            <tr>
                              <th className="p-2">股票</th>
                              <th className="p-2 text-right">成本</th>
                              <th className="p-2 text-right">现价</th>
                              <th className="p-2 text-right">带入</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {positions.map((p) => (
                              <tr key={p.ticker} className="hover:bg-muted/30">
                                <td className="p-2 font-medium">
                                  {p.name || p.ticker}
                                </td>
                                <td className="p-2 text-right tabular-nums">{p.avg_cost}</td>
                                <td className="p-2 text-right tabular-nums">
                                  {p.current_price ?? "--"}
                                </td>
                                <td className="p-2 text-right">
                                  <button
                                    type="button"
                                    className="text-primary hover:underline"
                                    onClick={() => {
                                      setEntry(String(p.avg_cost));
                                      if (p.current_price) setMark(String(p.current_price));
                                      setExitResult(null);
                                    }}
                                  >
                                    填入
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="space-y-1 text-xs font-medium">
                        <span>买入成交价</span>
                        <Input
                          type="number"
                          placeholder="例如 20.00"
                          value={entry}
                          onChange={(e) => {
                            setEntry(e.target.value);
                            setExitResult(null);
                          }}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium">
                        <span>当前现价</span>
                        <Input
                          type="number"
                          placeholder="例如 18.20"
                          value={mark}
                          onChange={(e) => {
                            setMark(e.target.value);
                            setExitResult(null);
                          }}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium">
                        <span>已持有交易日</span>
                        <Input
                          type="number"
                          placeholder="例如 10"
                          value={sessions}
                          onChange={(e) => {
                            setSessions(e.target.value);
                            setExitResult(null);
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={enteredToday}
                          onChange={(e) => {
                            setEnteredToday(e.target.checked);
                            setExitResult(null);
                          }}
                        />
                        今天新买入（受 T+1 限制）
                      </label>
                      <Button variant="outline" onClick={() => void checkExit()}>
                        立即判断卖点
                      </Button>
                    </div>

                    {exitResult && (
                      <div
                        role="status"
                        className={cn(
                          "rounded-xl border p-3.5 text-xs",
                          exitResult.tone === "danger"
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : exitResult.tone === "warn"
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        )}
                      >
                        <p className="font-semibold">{exitResult.title}</p>
                        <p className="mt-1 opacity-90">{exitResult.detail}</p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            )}

            {/* TAB 3: Rules & Backtest */}
            {tab === "rules" && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    [
                      "历史总收益",
                      fullBacktest ? `${fullBacktest.total_return_pct.toFixed(2)}%` : "待回测",
                    ],
                    [
                      "历史年化 (CAGR)",
                      fullBacktest ? `${fullBacktest.cagr_pct.toFixed(2)}%` : "待回测",
                    ],
                    [
                      "历史最大回撤",
                      fullBacktest
                        ? `-${Math.abs(fullBacktest.max_drawdown_pct).toFixed(2)}%`
                        : "待回测",
                    ],
                    ["全期回测交易数", fullBacktest ? `${fullBacktest.trades} 笔` : "待回测"],
                  ].map(([label, value]) => (
                    <Card key={label} className="border-border/80 shadow-xs">
                      <CardContent className="p-4">
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <p className="mt-1.5 text-2xl font-bold tabular-nums">{value}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>

                <Card className="border-border/80 shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base font-semibold">
                      核心执行规则 · {data.version}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm text-muted-foreground">
                    <ul className="list-disc space-y-1.5 pl-5">
                      <li>
                        <strong className="text-foreground">择时门控</strong>：仅当沪深300收盘高于 MA120 时允许开新仓；跌破均线不自动清空已有持仓。
                      </li>
                      <li>
                        <strong className="text-foreground">选股与仓位</strong>：按 12 周动量排序，前 20 名为优先买点（21–40 名为顺延备选）；最多持仓 20 只，单笔目标总权益 5%，每周补足空位。
                      </li>
                      <li>
                        <strong className="text-foreground">卖出纪律</strong>：较原始买入价下跌 12% 触发止损，或持有满 21 个交易日收盘到期退出（止损优先于到期；掉出前 20 名不强制卖出）。
                      </li>
                    </ul>
                    {data.limitations.length > 0 && (
                      <div className="rounded-lg border bg-muted/40 p-3 text-xs">
                        <p className="mb-1.5 font-medium text-foreground">风险与口径说明</p>
                        <ul className="list-disc space-y-1 pl-4">
                          {data.limitations.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span>快照版本 {data.signal_as_of} · 实时刷新 {data.fetched_at}</span>
                      <Link href="/strategy/weekly" className="text-primary hover:underline">
                        查看周线回撤评分研究版 →
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}
