'use client'
import React, { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from "@/lib/nav";
import { renamedToolUrl } from '@/lib/renamed-tool-paths';
import { NavBar } from '@/components/nav-bar';
import { MobileNav } from '@/components/mobile-nav';
import { TopBar } from '@/components/shell/top-bar';
import { AppSidebar } from '@/components/shell/app-sidebar';
import { StatusBar } from '@/components/shell/status-bar';
import { useTabStore } from '@/store/tab-store';
import { isTabRoute } from '@/lib/route-config';
import { getTabComponent, isRegisteredTab } from '@/lib/tab-registry';
import { isDesktop } from '@/lib/desktop/is-desktop';
import { MobileDesktopHint } from '@/components/mobile-desktop-hint';
import { useWorkspaceStore } from '@/store/workspace-store';
import { initWorkspaceScopeReset } from '@/lib/workspace-scope-reset';
import { useToolUsage } from '@/hooks/use-tool-usage';
import { findItemByUrl } from '@/components/dashboard/types';
import { useTerminalStatusListener } from '@/components/terminal/use-terminal-status-listener';
import { TerminalAnnouncer } from '@/components/terminal/terminal-announcer';

// Reset workspace-scoped stores whenever the active workspace changes
// (module-level, mirrors workspace-store's own subscribeOnce pattern).
initWorkspaceScopeReset();

// Renders all open tool tabs simultaneously. The active tab is visible;
// inactive tabs use display:none to stay mounted (preserving their state).
function TabContent() {
  const { tabs, activeTabPath } = useTabStore();

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {tabs.map((tab) => {
        const Component = getTabComponent(tab.path);
        if (!Component) return null;
        const isActive = tab.path === activeTabPath;
        return (
          <div
            key={tab.path}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
            style={{ display: isActive ? 'flex' : 'none' }}
          >
            <Component />
          </div>
        );
      })}
    </div>
  );
}

// Syncs the current URL pathname to the tab store.
function TabSyncer() {
  const pathname = usePathname();
  const { openTab, setActiveTab } = useTabStore();

  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    // A renamed tool's old URL has no tab of its own: send it to the new one.
    const renamed = renamedToolUrl(pathname, searchParams.toString());
    if (renamed) {
      router.replace(renamed);
      return;
    }
    if (isTabRoute(pathname) && isRegisteredTab(pathname)) {
      openTab(pathname);
      setActiveTab(pathname);
    }
  }, [pathname, searchParams, router, openTab, setActiveTab]);

  return null;
}

// Records a "tool opened" event whenever the URL lands on a real tool route.
// This is the single choke point for usage history: the sidebar, ⌘K, dashboard
// cards and tab chips all navigate with router.push, so every open passes here.
// Events are keyed by route path, the only tool identity that survives a
// reordering of sidebar-data.
function ToolUsageTracker() {
  const pathname = usePathname();
  const { trackToolUsage } = useToolUsage();

  useEffect(() => {
    if (!pathname || !findItemByUrl(pathname)) return;
    trackToolUsage(pathname, pathname);
  }, [pathname, trackToolUsage]);

  return null;
}

// App-wide terminal attention (status → sidebar badge, notification focus,
// ⌘Q confirm). Lives in the shell so it works while the Terminal tab is closed;
// the hook no-ops outside the desktop app.
function TerminalAttention() {
  const dialog = useTerminalStatusListener();
  return (
    <>
      {dialog}
      <TerminalAnnouncer />
    </>
  );
}

function Layout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { tabs } = useTabStore();
  /**
   * This scroller stays mounted across navigations, so without resetting it a
   * tool opens at whatever offset the previous page was scrolled to. Next's
   * App Router scrolled the new segment into view; react-router in library
   * mode does nothing unless asked.
   */
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: 0 });
  }, [pathname]);
  // Keying tool content by workspace remounts every mounted tab (and page) on
  // switch, so each tool refetches under the new scope instead of showing the
  // previous workspace's data.
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);

  const inTabMode = isTabRoute(pathname) && tabs.length > 0;

  return (
    <div
      data-tauri-drag-region
      className="relative isolate flex h-screen w-full flex-col overflow-hidden md:gap-3 md:p-3"
    >
      <div className="app-backdrop" aria-hidden />
      <TabSyncer />
      <ToolUsageTracker />
      <TerminalAttention />
      {/* Header spans the window: brand, sidebar toggle, open-tool tabs, ⌘K. */}
      <TopBar />
      <div className="flex min-h-0 min-w-0 flex-1 md:gap-3">
        <AppSidebar />
        {/* Content column — the tool lives in a frosted content pane. */}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <main className="content-surface flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pb-16 md:rounded-[20px] md:pb-0">
            <div className="z-20 shrink-0">
              {!inTabMode && <NavBar />}
              <MobileDesktopHint />
            </div>

            {inTabMode ? (
              <TabContent key={activeWorkspaceId ?? 'none'} />
            ) : (
              <div
                key={activeWorkspaceId ?? 'none'}
                className="z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
              >
                <div ref={scrollerRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
                  {children}
                </div>
              </div>
            )}

            <MobileNav />
          </main>
          <StatusBar />
        </div>
      </div>
      {/* Command palette is mounted once globally in ClientShell (root layout) —
          a second mount here caused stacked overlays needing two clicks to dismiss. */}
    </div>
  );
}

export function ClientLayout({ children }: { children: React.ReactNode }) {
  // Workspace hydration lives in <DesktopInit /> (mounted in app/layout.tsx).
  // Doing it here too fired a second GET + POST /workspaces/active on every
  // desktop launch, and 404'd in a plain browser dev server (no Next API routes).
  return <Layout>{children}</Layout>;
}
