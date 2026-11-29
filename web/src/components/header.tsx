"use client";

import { useState, useSyncExternalStore } from "react";
import { Search, Sun, Moon, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Sidebar } from "./sidebar";
import { StockSearch } from "./stock-search";
import { UserMenu } from "./user-menu";

const THEME_KEY = "investment-agent-theme";
const THEME_EVENT = "investment-agent-theme-change";

function subscribeTheme(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(THEME_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(THEME_EVENT, listener);
  };
}

function readIsDark() {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

interface HeaderProps {
  onSearchClick?: () => void;
}

export function Header({ onSearchClick }: HeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const isDark = useSyncExternalStore(subscribeTheme, readIsDark, () => false);
  const openSearch = onSearchClick || (() => setSearchOpen(true));

  const toggleTheme = () => {
    const nextDark = !readIsDark();
    document.documentElement.classList.toggle("dark", nextDark);
    try {
      localStorage.setItem(THEME_KEY, nextDark ? "dark" : "light");
    } catch {
      /* ignore storage restrictions */
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  };

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center gap-4 border-b border-border/80 bg-background/85 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-background/70 lg:px-6">
        <Sheet>
          <SheetTrigger className="inline-flex items-center justify-center rounded-lg p-2 transition-colors hover:bg-muted lg:hidden">
            <Menu className="h-5 w-5" />
            <span className="sr-only">Toggle menu</span>
          </SheetTrigger>
          <SheetContent side="left" className="w-64 p-0">
            <Sidebar collapsible={false} />
          </SheetContent>
        </Sheet>

        <div className="flex flex-1 items-center gap-4">
          <Button
            variant="outline"
            className="w-full max-w-sm justify-start border-border/80 bg-card/90 text-muted-foreground shadow-xs transition-colors hover:bg-card hover:text-foreground"
            onClick={openSearch}
          >
            <Search className="mr-2 h-4 w-4 shrink-0" />
            <span className="truncate">搜索股票、ETF 或代码...</span>
            <kbd className="pointer-events-none ml-auto hidden h-5 select-none items-center gap-1 rounded border bg-muted/80 px-1.5 font-mono text-[10px] font-medium text-muted-foreground sm:flex">
              <span className="text-xs">⌘</span>K
            </kbd>
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={isDark ? "切换到浅色模式" : "切换到深色模式"}
            title={isDark ? "切换到浅色模式" : "切换到深色模式"}
            className="h-9 w-9 text-muted-foreground hover:text-foreground"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <UserMenu />
        </div>
      </header>
      {!onSearchClick && <StockSearch open={searchOpen} onOpenChange={setSearchOpen} />}
    </>
  );
}
