"use client";

import { useState } from "react";
import { LineChart, Search } from "lucide-react";

import { Header } from "@/components/header";
import { StockCard, StockCardSkeleton } from "@/components/stock-card";
import { StockSearch } from "@/components/stock-search";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQuote } from "@/hooks/use-quote";

const STOCK_LISTS = {
  cn: [
    { ticker: "sh600519", name: "贵州茅台" },
    { ticker: "sz300750", name: "宁德时代" },
    { ticker: "sh600036", name: "招商银行" },
    { ticker: "sh601318", name: "中国平安" },
    { ticker: "sz000333", name: "美的集团" },
    { ticker: "sh688018", name: "乐鑫科技" },
  ],
  us: [
    { ticker: "NVDA", name: "英伟达" },
    { ticker: "AAPL", name: "苹果" },
    { ticker: "MSFT", name: "微软" },
    { ticker: "GOOGL", name: "谷歌" },
    { ticker: "AMZN", name: "亚马逊" },
    { ticker: "TSLA", name: "特斯拉" },
  ],
  hk: [
    { ticker: "hk00700", name: "腾讯控股" },
    { ticker: "hk09988", name: "阿里巴巴-SW" },
    { ticker: "hk03690", name: "美团-W" },
    { ticker: "hk01810", name: "小米集团-W" },
    { ticker: "hk09618", name: "京东集团-SW" },
    { ticker: "hk00941", name: "中国移动" },
  ],
};

export default function StockListPage() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [market, setMarket] = useState<"cn" | "us" | "hk">("cn");

  const stocks = STOCK_LISTS[market];

  return (
    <>
      <Header onSearchClick={() => setSearchOpen(true)} />
      <StockSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6 lg:p-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-5">
          <div className="space-y-1">
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight sm:text-3xl">
              <LineChart className="h-6 w-6 text-primary" />
              个股分析
            </h1>
            <p className="text-sm text-muted-foreground">
              点击核心标的或搜索任意代码，查看实时行情、K 线、主力资金流与基本面
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={market} onValueChange={(v) => setMarket(v as typeof market)}>
              <TabsList>
                <TabsTrigger value="cn">A 股</TabsTrigger>
                <TabsTrigger value="us">美股</TabsTrigger>
                <TabsTrigger value="hk">港股</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button variant="outline" size="sm" onClick={() => setSearchOpen(true)}>
              <Search className="mr-1.5 h-3.5 w-3.5" />
              搜其他代码
            </Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {stocks.map((stock) => (
            <StockCardWrapper key={stock.ticker} ticker={stock.ticker} />
          ))}
        </div>
      </main>
    </>
  );
}

function StockCardWrapper({ ticker }: { ticker: string }) {
  const { data: quote, isLoading } = useQuote(ticker);

  if (isLoading || !quote) {
    return <StockCardSkeleton />;
  }

  return <StockCard quote={quote} />;
}
