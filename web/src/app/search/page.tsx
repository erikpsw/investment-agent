"use client";

import { Suspense, useEffect, useState } from "react";
import { Search, TrendingUp, Building2, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Header } from "@/components/header";
import { StockSearch } from "@/components/stock-search";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSearch } from "@/hooks/use-search";
import { useDebounce } from "@/hooks/use-debounce";
import { cn } from "@/lib/utils";

const POPULAR_STOCKS = [
  { name: "贵州茅台", code: "sh600519", market: "CN" },
  { name: "宁德时代", code: "sz300750", market: "CN" },
  { name: "腾讯控股", code: "hk00700", market: "HK" },
  { name: "英伟达", code: "NVDA", market: "US" },
  { name: "苹果", code: "AAPL", market: "US" },
  { name: "微软", code: "MSFT", market: "US" },
];

const MARKET_BADGE_MAP: Record<string, { label: string; className: string }> = {
  CN: { label: "A股", className: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300" },
  HK: { label: "港股", className: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/60 dark:text-violet-300" },
  US: { label: "美股", className: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-300" },
};

function normalizeMarketParam(value: string | null): string {
  const lower = (value || "").toLowerCase();
  if (lower === "cn" || lower === "hk" || lower === "us") return lower;
  return "all";
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMarket = normalizeMarketParam(searchParams.get("market"));
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState(initialMarket);
  const debouncedQuery = useDebounce(query, 200);

  useEffect(() => {
    setMarket(normalizeMarketParam(searchParams.get("market")));
  }, [searchParams]);

  const { data, isLoading } = useSearch(debouncedQuery, {
    market,
    limit: 20,
    enabled: debouncedQuery.length >= 1,
  });

  const handleSelect = (code: string) => {
    router.push(`/stock/${encodeURIComponent(code)}`);
  };

  const marketBadge = (m: string) => {
    const v = MARKET_BADGE_MAP[m] || { label: m, className: "" };
    return <Badge variant="outline" className={v.className}>{v.label}</Badge>;
  };

  const filteredPopular = market === "all"
    ? POPULAR_STOCKS
    : POPULAR_STOCKS.filter((s) => s.market.toLowerCase() === market);

  return (
    <>
      <Header onSearchClick={() => setSearchOpen(true)} />
      <StockSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <div className="mx-auto w-full max-w-5xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">
        <div className="border-b border-border/70 pb-5">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">行情搜索</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            跨市场检索 A 股、港股、美股与 ETF，支持中文名称、股票代码与拼音
          </p>
        </div>

        <Card className="border-border/80 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-base font-semibold tracking-tight">搜索标的</CardTitle>
              <Tabs value={market} onValueChange={setMarket}>
                <TabsList className="h-8">
                  <TabsTrigger value="all" className="px-3 text-xs">全部</TabsTrigger>
                  <TabsTrigger value="cn" className="px-3 text-xs">A股</TabsTrigger>
                  <TabsTrigger value="hk" className="px-3 text-xs">港股</TabsTrigger>
                  <TabsTrigger value="us" className="px-3 text-xs">美股</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="输入股票名称或代码，如：茅台、英伟达、NVDA、00700..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-11 bg-background/60 pl-10"
              />
            </div>

            {query.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">热门标的快捷入口</p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredPopular.map((stock) => (
                    <button
                      key={stock.code}
                      type="button"
                      onClick={() => handleSelect(stock.code)}
                      className="group flex w-full items-center gap-3 rounded-xl border border-border/75 bg-background/60 p-3 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-primary/40 hover:bg-card hover:shadow-xs"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                        {stock.market === "CN" ? (
                          <TrendingUp className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                        ) : (
                          <Building2 className="h-4 w-4 text-primary" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold tracking-tight group-hover:text-primary">{stock.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{stock.code}</p>
                      </div>
                      {marketBadge(stock.market)}
                    </button>
                  ))}
                </div>
              </div>
            ) : isLoading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : data?.results.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                未找到匹配的股票或 ETF
              </div>
            ) : (
              <div className="grid gap-2">
                {data?.results.map((result) => (
                  <button
                    key={result.code}
                    type="button"
                    onClick={() => handleSelect(result.code)}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-xl border border-transparent bg-background/50 px-4 py-3 text-left transition-all",
                      "hover:border-border/80 hover:bg-card hover:shadow-2xs"
                    )}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
                      {result.market === "CN" ? (
                        <TrendingUp className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                      ) : (
                        <Building2 className="h-5 w-5 text-primary" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold group-hover:text-primary">{result.name}</p>
                      <p className="font-mono text-xs text-muted-foreground">{result.code}</p>
                    </div>
                    {marketBadge(result.market)}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="flex-1 p-6" />}>
      <SearchContent />
    </Suspense>
  );
}
