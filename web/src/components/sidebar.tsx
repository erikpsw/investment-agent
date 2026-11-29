"use client";

import { useUser } from "@auth0/nextjs-auth0";
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BriefcaseBusiness,
  Compass,
  FileText,
  Layers3,
  LayoutDashboard,
  LineChart,
  LogIn,
  LogOut,
  PanelLeft,
  PanelLeftClose,
  Search,
  Settings,
  Star,
  Target,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const NAV_GROUPS = [
  {
    label: "市场与机会",
    items: [
      { name: "仪表盘", href: "/dashboard", icon: LayoutDashboard },
      { name: "动量买卖点", href: "/strategy", icon: Compass },
      { name: "板块分析", href: "/sectors", icon: Layers3 },
      { name: "条件选股", href: "/stock-picker", icon: Target },
    ],
  },
  {
    label: "个股研究",
    items: [
      { name: "行情搜索", href: "/search", icon: Search },
      { name: "个股分析", href: "/stock", icon: LineChart },
      { name: "财报数据", href: "/financials", icon: FileText },
    ],
  },
  {
    label: "我的资产",
    items: [
      { name: "自选股", href: "/watchlist", icon: Star },
      { name: "实时盯盘", href: "/watchlist/monitor", icon: Activity },
      { name: "投资组合", href: "/portfolio", icon: BriefcaseBusiness },
    ],
  },
];

const QUICK_MARKETS = [
  { label: "A股", href: "/search?market=CN", dot: "bg-rose-500" },
  { label: "美股", href: "/search?market=US", dot: "bg-blue-500" },
  { label: "港股", href: "/search?market=HK", dot: "bg-violet-500" },
];

const SIDEBAR_KEY = "sidebar-collapsed";
const SIDEBAR_EVENT = "sidebar-preference-change";
let fallbackCollapsed = false;

function subscribeSidebar(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(SIDEBAR_EVENT, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(SIDEBAR_EVENT, listener);
  };
}

function readCollapsed() {
  try { return localStorage.getItem(SIDEBAR_KEY) === "true"; }
  catch { return fallbackCollapsed; }
}

export function Sidebar({ collapsible = true }: { collapsible?: boolean }) {
  const pathname = usePathname();
  const { user, isLoading: authLoading } = useUser();
  const preference = useSyncExternalStore(subscribeSidebar, readCollapsed, () => false);
  const collapsed = collapsible && preference;

  const toggleCollapse = () => {
    const newState = !collapsed;
    fallbackCollapsed = newState;
    try { localStorage.setItem(SIDEBAR_KEY, String(newState)); } catch { /* ignore */ }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  };

  return (
    <TooltipProvider delay={0}>
      <div
        data-testid="sidebar"
        data-collapsed={collapsed}
        className={cn(
          "flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-200",
          collapsed ? "w-16" : "w-64"
        )}
      >
        <div className={cn("flex h-14 items-center border-b border-sidebar-border px-2.5", collapsed ? "justify-center" : "justify-between gap-2")}>
          {!collapsed && (
            <Link href="/" className="flex min-w-0 items-center gap-2.5 overflow-hidden font-semibold tracking-tight">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                <TrendingUp className="h-4 w-4" />
              </span>
              <span className="truncate text-base">Investment Agent</span>
            </Link>
          )}
          {collapsible && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={collapsed ? "展开侧边栏" : "收起侧边栏"}
              aria-expanded={!collapsed}
              className="h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={toggleCollapse}
            >
              {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
          )}
        </div>

        <ScrollArea className="flex-1 px-2.5 py-3">
          <nav className="flex flex-col gap-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                {!collapsed && (
                  <p className="px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
                    {group.label}
                  </p>
                )}
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item) => {
                    const isActive =
                      pathname === item.href ||
                      (item.href !== "/" &&
                        item.href !== "/watchlist" &&
                        pathname.startsWith(item.href));
                    const navItem = (
                      <Link
                        key={item.name}
                        href={item.href}
                        aria-label={item.name}
                        className={cn(
                          "group relative flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                          collapsed ? "justify-center px-2" : "justify-start gap-3",
                          isActive
                            ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold shadow-2xs"
                            : "text-muted-foreground"
                        )}
                      >
                        <item.icon
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors",
                            isActive
                              ? "text-foreground"
                              : "text-muted-foreground group-hover:text-foreground"
                          )}
                        />
                        {!collapsed && <span className="truncate">{item.name}</span>}
                      </Link>
                    );

                    if (collapsed) {
                      return (
                        <Tooltip key={item.name}>
                          <TooltipTrigger render={navItem} />
                          <TooltipContent side="right">
                            <p>{item.name}</p>
                          </TooltipContent>
                        </Tooltip>
                      );
                    }

                    return navItem;
                  })}
                </div>
              </div>
            ))}
          </nav>

          {!collapsed && (
            <>
              <Separator className="my-4" />
              <div className="px-2">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
                  快速筛查市场
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {QUICK_MARKETS.map((m) => (
                    <Link
                      key={m.label}
                      href={m.href}
                      className="inline-flex h-7 items-center justify-center gap-1.5 rounded-md border border-border/80 bg-card/70 px-2 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent"
                    >
                      <span className={cn("h-1.5 w-1.5 rounded-full", m.dot)} />
                      {m.label}
                    </Link>
                  ))}
                </div>
              </div>
            </>
          )}
        </ScrollArea>

        <div className={cn("border-t border-sidebar-border", collapsed ? "p-2" : "p-3")}>
          {collapsed ? (
            <div className="flex flex-col gap-1">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Link href="/settings" aria-label="设置" className="flex items-center justify-center rounded-md p-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                      <Settings className="h-4 w-4" />
                    </Link>
                  }
                />
                <TooltipContent side="right"><p>设置</p></TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Link
                      href={user ? "/auth/logout" : "/auth/login"}
                      aria-label={user ? "退出登录" : "登录"}
                      prefetch={false}
                      className="flex items-center justify-center rounded-md p-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    >
                      {user ? <LogOut className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
                    </Link>
                  }
                />
                <TooltipContent side="right"><p>{user ? "退出登录" : "登录"}</p></TooltipContent>
              </Tooltip>
            </div>
          ) : (
            <>
              <Link href="/settings" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                <Settings className="h-4 w-4" />
                设置
              </Link>
              <div className="mt-1.5 border-t border-sidebar-border pt-1.5">
                {authLoading ? (
                  <p className="px-3 py-2 text-xs text-muted-foreground">正在检查登录状态...</p>
                ) : user ? (
                  <>
                    <p className="truncate px-3 py-1 text-xs text-muted-foreground">
                      {user.email || user.name || "已登录"}
                    </p>
                    <Link href="/auth/logout" prefetch={false} className="mt-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                      <LogOut className="h-4 w-4" />
                      退出登录
                    </Link>
                  </>
                ) : (
                  <Link href="/auth/login" prefetch={false} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                    <LogIn className="h-4 w-4" />
                    登录 / 注册
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
