"use client";

import { usePathname } from "next/navigation";
import { Providers } from "@/components/providers";
import { Sidebar } from "@/components/sidebar";
import { MobileTabBar } from "@/components/mobile-tab-bar";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return (
    <Providers>
      <div className="flex min-h-screen bg-background">
        <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:shrink-0">
          <Sidebar />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
          {children}
        </div>
      </div>
      <MobileTabBar />
    </Providers>
  );
}
