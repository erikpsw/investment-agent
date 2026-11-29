"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, TrendingUp, Building2, Loader2 } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { useSearch } from "@/hooks/use-search";
import { useDebounce } from "@/hooks/use-debounce";

const QUICK_PICKS = ["茅台", "苹果", "腾讯", "AAPL", "NVDA"];

interface StockSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StockSearch({ open, onOpenChange }: StockSearchProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const debouncedQuery = useDebounce(query, 200);

  const { data, isLoading, isError } = useSearch(debouncedQuery, {
    limit: 10,
    enabled: debouncedQuery.length >= 1,
  });

  const handleSelect = (code: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(`/stock/${encodeURIComponent(code)}`);
  };

  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [open, onOpenChange]);

  const marketBadge = (market: string) => {
    const variants: Record<string, { label: string; className: string }> = {
      CN: { label: "A股", className: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300" },
      HK: { label: "港股", className: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/60 dark:bg-violet-950/60 dark:text-violet-300" },
      US: { label: "美股", className: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/60 dark:text-blue-300" },
    };
    const v = variants[market] || { label: market, className: "" };
    return <Badge variant="outline" className={v.className}>{v.label}</Badge>;
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} shouldFilter={false}>
      <CommandInput
        placeholder="输入股票名称或代码，如：茅台、苹果、AAPL..."
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        {isLoading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <CommandEmpty>
            <div className="flex flex-col items-center gap-2 py-6 text-destructive">
              <p className="text-sm">搜索失败，请稍后重试</p>
            </div>
          </CommandEmpty>
        ) : query.length === 0 ? (
          <CommandEmpty>
            <div className="flex flex-col items-center gap-2.5 py-6">
              <Search className="h-9 w-9 text-muted-foreground/70" />
              <p className="text-sm text-muted-foreground">
                输入公司名称或股票代码开始搜索
              </p>
              <div className="mt-1 flex flex-wrap justify-center gap-1.5">
                {QUICK_PICKS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQuery(term)}
                    className="rounded-full border border-border bg-secondary/80 px-2.5 py-0.5 text-xs font-medium text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-accent"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          </CommandEmpty>
        ) : data?.results.length === 0 ? (
          <CommandEmpty>未找到匹配的股票</CommandEmpty>
        ) : (
          <CommandGroup heading="搜索结果">
            {data?.results.map((result) => (
              <CommandItem
                key={result.code}
                value={result.code}
                onSelect={() => handleSelect(result.code)}
                className="flex items-center gap-3 py-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary">
                  {result.market === "CN" ? (
                    <TrendingUp className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <Building2 className="h-5 w-5 text-primary" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{result.name}</span>
                    {marketBadge(result.market)}
                  </div>
                  <p className="font-mono text-xs text-muted-foreground">{result.code}</p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
