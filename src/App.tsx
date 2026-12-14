import {simpleDisplay,useSimpleDisplay} from "./lib/simpleDisplay";
import ConnectionStatus from "./components/workspace/ConnectionStatus";
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import { Outlet, useLocation, useNavigate as useRouterNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Toaster, toast } from "sonner";
import WorkspaceInteractions from "./components/workspace/WorkspaceInteractions";
import AiTaskLauncher from "./components/workspace/AiTaskLauncher";
import { pageShortcuts, isInteractionBlocked } from "./lib/navigationInteractions";
import Sidebar from "./components/Sidebar";
const CommandPalette=lazy(()=>import("./components/CommandPalette"));
import * as api from "./lib/api";
import { dueStatsQuery } from "./lib/reviewQueries";
import { connectionReturnStorageKey, readLocalStorage, readSessionStorage, removeSessionStorage, writeLocalStorage } from "./lib/storage";
import { colorSchemeForMode, resolveDarkTheme, themeColorForMode, type ThemeMode } from "./lib/theme";

export type Page = "today" | "history" | "archive" | "search" | "stats" | "reviews" | "review" | "knowledge" | "settings";
export type { ThemeMode } from "./lib/theme";

const AiTaskTray=lazy(()=>import("./components/workspace/AiTaskTray"));
export const pageLoaders = {
  today: () => import("./components/TodayPage"),
  history: () => import("./components/HistoryPage"),
  // 旧的 archive 页面仍由路由兼容，但预加载统一后的记录页。
  archive: () => import("./components/HistoryPage"),
  search: () => import("./components/SearchPage"),
  stats: () => import("./components/StatsPage"),
  reviews: () => import("./components/ReviewsPage"),
  review: () => import("./components/ReviewPage"),
  knowledge: () => import("./components/KnowledgePage"),
  settings: () => import("./components/SettingsPage"),
} satisfies Record<Page, () => Promise<unknown>>;

export function preloadPage(page: Page) {
  void pageLoaders[page]?.().catch(() => { /* Navigation handles a failed lazy chunk; prefetch must stay silent. */ });
}

document.documentElement.dataset.simpleDisplay=String(simpleDisplay());

function pageFromPath(pathname: string): Page {
  if (pathname.startsWith("/knowledge")) return "knowledge";
  const page = pathname.replace(/^\//, "") as Page;
  return Object.prototype.hasOwnProperty.call(pageLoaders,page)
    ? page
    : "today";
}

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable
    || target.closest("[contenteditable='true']") !== null
    || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

function titleForPath(pathname: string) {
  if (pathname === "/today" || pathname === "/") return "今日";
  if (pathname.startsWith("/knowledge/new")) return "新建知识条目";
  if (pathname.startsWith("/knowledge/trash")) return "回收站";
  if (pathname.startsWith("/knowledge/")) return "知识条目";
  const labels: Record<string, string> = {
    "/knowledge": "知识",
    "/review": "复习",
    "/stats": "统计",
    "/search": "搜索",
    "/history": "记录",
    "/archive": "记录",
    "/reviews": "复盘",
    "/settings": "设置",
  };
  return labels[pathname] || "每日总结";
}

declare module "@tanstack/history" {
  interface HistoryState {
    knowledgeRelationOrigin?: number;
  }
}

export interface AppShellContextValue {
  navigate: (page: Page) => void;
  updateSearch: (patch: Record<string, unknown>, replace?: boolean) => void;
  openRecordDate: (date: string, returnTo?: string, editing?: boolean) => void;
  openReviewLibrary: (returnTo?: string) => void;
  returnFromToday: (returnTo?: string) => void;
  openSearchTerm: (query: string) => void;
  openKnowledgeCard: (cardId: string, fromRelation?: boolean) => void;
  openKnowledgeQuality: (quality: api.KnowledgeCardQuality) => void;
  openNewKnowledgeCard: () => void;
  backToKnowledge: () => void;
  returnFromConnectionSettings: (message?: string) => void;
  zen: boolean;
  onToggleZen: () => void;
  dark: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  accentTheme: string;
  onChangeAccentTheme: (theme: string) => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

export function useAppShell() {
  const value = useContext(AppShellContext);
  if (!value) throw new Error("useAppShell must be used inside AppShell");
  return value;
}

export function AppShell() {
  const routerNavigate = useRouterNavigate();
  const location = useLocation();
  const [zen, setZen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteReturnFocus=useRef<HTMLElement|null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    if (typeof window !== "undefined") {
      const stored = readLocalStorage("themeMode");
      if (stored === "light" || stored === "dark" || stored === "system") return stored;
    }
    return "system";
  });
  const [systemDark, setSystemDark] = useState(() => {
    if (typeof window !== "undefined") return window.matchMedia("(prefers-color-scheme: dark)").matches;
    return false;
  });
  const [accentTheme, setAccentTheme] = useState<string>(() => {
    if (typeof window !== "undefined") return readLocalStorage("accentTheme") || "";
    return "";
  });
  const dark = resolveDarkTheme(themeMode, systemDark);

  // 侧栏「今日到期」角标：useQuery 缓存 + 每分钟自动刷新；失败时静默隐藏。
  const { data: dueCount } = useQuery({
    ...dueStatsQuery(),
    select: stats => stats.due,
    // 复习队列本身已包含本轮统计，不为角标再请求一份题目。
    enabled: location.pathname !== "/review",
    refetchInterval: 60_000,
  });

  useEffect(() => {
    if (themeMode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, [themeMode]);

  useEffect(() => {
    const el = document.documentElement;
    if (accentTheme) el.dataset.theme = accentTheme;
    else delete el.dataset.theme;
  }, [accentTheme]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    const colorScheme = colorSchemeForMode(dark);
    root.style.colorScheme = colorScheme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", colorScheme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColorForMode(dark));
  }, [dark]);

  const toggleZen = useCallback(() => setZen((value) => !value), []);
  const changeThemeMode = useCallback((mode: ThemeMode) => {
    setThemeMode(mode);
    if (typeof window !== "undefined") writeLocalStorage("themeMode", mode);
  }, []);
  const openPalette = useCallback(() => { paletteReturnFocus.current=document.activeElement instanceof HTMLElement ? document.activeElement : null;setPaletteOpen(true); }, []);
  const changeAccentTheme = useCallback((theme: string) => {
    setAccentTheme(theme);
    if (typeof window !== "undefined") writeLocalStorage("accentTheme", theme);
  }, []);
  const go = useCallback((to: string, search: Record<string, unknown> = {}, params?: Record<string, string>) => {
    void routerNavigate({
      to: to as never,
      params: params as never,
      search: search as never,
    });
  }, [routerNavigate]);

  const navigate = useCallback((nextPage: Page) => {
    preloadPage(nextPage);
    if (nextPage === "knowledge") go("/knowledge");
    else if (nextPage === "archive") go("/history", { historyView: "month" });
    else go(`/${nextPage}`);
    if (nextPage !== "today") setZen(false);
  }, [go]);

  const updateSearch = useCallback((patch: Record<string, unknown>, replace = false) => {
    void routerNavigate({
      replace,
      state: (previous) => ({ knowledgeRelationOrigin: previous.knowledgeRelationOrigin }),
      search: (previous) => {
        const next = { ...previous, ...patch };
        const previousSearch = previous as unknown as Record<string, unknown>;
        const nextSearch = next as Record<string, unknown>;
        const changed = Object.keys(patch).some((key) => previousSearch[key] !== nextSearch[key]);
        return (changed ? next : previous) as never;
      },
    });
  }, [routerNavigate]);

  const openRecordDate = useCallback((date: string, returnTo?: string, editing = false) => {
    go("/today", { date, returnTo, tab: editing ? "edit" : undefined });
  }, [go]);

  const openReviewLibrary = useCallback((returnTo?: string) => {
    const search: Record<string, unknown> = {};
    if (returnTo && returnTo.startsWith("/") && typeof window !== "undefined") {
      try {
        const url = new URL(returnTo, window.location.origin);
        for (const key of ["q", "reviewKind", "reviewStatus", "reviewId"]) {
          const value = url.searchParams.get(key);
          if (value) search[key] = value;
        }
      } catch {
        // Ignore malformed return targets and open the default library view.
      }
    }
    go("/reviews", search);
  }, [go]);

  const returnFromToday = useCallback((returnTo?: string) => {
    const fallback = () => go("/history");
    if (!returnTo || !returnTo.startsWith("/") || typeof window === "undefined") {
      fallback();
      return;
    }
    try {
      const url = new URL(returnTo, window.location.origin);
      const allowedPaths = new Set(["/history", "/reviews", "/search", "/stats", "/knowledge", "/review"]);
      if (url.origin !== window.location.origin || !allowedPaths.has(url.pathname)) {
        fallback();
        return;
      }
      const search: Record<string, unknown> = {};
      const searchKeys = [
        "q", "date", "historyView", "historyMonth", "returnTo", "page", "scope", "project", "tag",
        "status", "type", "sort", "usage", "quality", "view", "tab", "reviewKind", "reviewStatus", "reviewId",
      ];
      for (const key of searchKeys) {
        const value = url.searchParams.get(key);
        if (!value) continue;
        search[key] = key === "page" ? Number(value) : value;
      }
      void routerNavigate({ to: url.pathname as never, search: search as never });
    } catch {
      fallback();
    }
  }, [go, routerNavigate]);

  const openSearchTerm = useCallback((query: string) => {
    preloadPage("search");
    go("/search", query.trim() ? { q: query.trim() } : {});
  }, [go]);

  const readingOrigin = useRef<{ href: string; index: number } | null>(null);
  const openKnowledgeCard = useCallback((cardId: string, fromRelation = false) => {
    const origin = !location.pathname.startsWith("/knowledge") ? `${location.pathname}${location.searchStr}` : undefined;
    if (origin) readingOrigin.current = { href: origin, index: window.history.state?.__TSR_index };
    preloadPage("knowledge");
    void routerNavigate({
      to: "/knowledge/$cardId" as never,
      params: { cardId } as never,
      state: { knowledgeRelationOrigin: fromRelation ? location.state.__TSR_index : undefined },
      search: (previous) => ({
        q: previous.q,
        returnTo: origin || previous.returnTo,
        project: previous.project,
        tag: previous.tag,
        status: previous.status,
        type: previous.type,
        sort: previous.sort,
        usage: previous.usage,
        quality: previous.quality,
        page: previous.page,
        view: "detail",
      }) as never,
    });
  }, [routerNavigate, location.pathname, location.searchStr, location.state.__TSR_index]);

  const openKnowledgeQuality = useCallback((quality: api.KnowledgeCardQuality) => {
    preloadPage("knowledge");
    go("/knowledge", { quality, status: "all", view: "list" });
  }, [go]);

  const openNewKnowledgeCard = useCallback(() => {
    preloadPage("knowledge");
    go("/knowledge/new", { view: "detail" });
  }, [go]);

  // Keyboard shortcuts: Ctrl/Cmd+1-9 keeps the existing fast navigation workflow.
  useEffect(() => {
    const map = pageShortcuts;
    const handler = (event: KeyboardEvent) => {
      if (isInteractionBlocked(event) || isEditableTarget(event.target) || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      if ((event.ctrlKey || event.metaKey) && map[event.key]) {
        event.preventDefault();
        navigate(map[event.key]);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigate]);

  // Ctrl/Cmd+K 命令面板
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isInteractionBlocked(event) || isEditableTarget(event.target) || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openPalette();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [openPalette]);

  // Route chunks are loaded on navigation or explicit hover/focus intent.

  const backToKnowledge = useCallback(() => {
    const { knowledgeRelationOrigin, __TSR_index } = location.state;
    if (knowledgeRelationOrigin !== undefined && knowledgeRelationOrigin < __TSR_index) {
      window.history.go(knowledgeRelationOrigin - __TSR_index);
      return;
    }
    const target = location.search.returnTo;
    if (typeof target === "string") {
      const origin = readingOrigin.current;
      const index = window.history.state?.__TSR_index;
      if (origin?.href === target && Number.isInteger(origin.index) && Number.isInteger(index) && index > origin.index) window.history.go(origin.index - index);
      else returnFromToday(target);
      return;
    }
    void routerNavigate({
      to: "/knowledge" as never,
      search: (previous) => ({ ...previous, view: undefined }) as never,
    });
  }, [routerNavigate, location.search.returnTo, location.state, returnFromToday]);

  const returnFromConnectionSettings = useCallback((message?: string) => {
    if (message) toast.success(message);
    const target = readSessionStorage(connectionReturnStorageKey);
    removeSessionStorage(connectionReturnStorageKey);
    if (!target || !target.startsWith("/")) {
      return;
    }
    try {
      const url = new URL(target, window.location.origin);
      const search: Record<string, unknown> = {};
      const searchKeys = ["q", "date", "historyView", "historyMonth", "returnTo", "page", "scope", "project", "tag", "status", "type", "sort", "usage", "quality", "view", "tab"];
      for (const key of searchKeys) {
        const value = url.searchParams.get(key);
        if (!value) continue;
        search[key] = key === "page" ? Number(value) : value;
      }
      void routerNavigate({
        to: url.pathname as never,
        search: search as never,
      });
    } catch {
      go("/knowledge");
    }
  }, [go, routerNavigate]);

  const simple=useSimpleDisplay();
  const [aiTaskMounted,setAiTaskMounted]=useState(() => api.rememberedAiTasks().length > 0);
  const [aiTaskOpen,setAiTaskOpen]=useState(false);
  const [runningAiTasks,setRunningAiTasks]=useState(0);
  const aiTaskReturnFocus = useRef<HTMLElement | null>(null);
  useEffect(()=>{const mount=()=>setAiTaskMounted(true);window.addEventListener("ai-tasks-changed",mount);return()=>window.removeEventListener("ai-tasks-changed",mount);},[]);
  useEffect(() => {
    const open = (event: Event) => {
      aiTaskReturnFocus.current = event instanceof CustomEvent && event.detail instanceof HTMLElement ? event.detail : null;
      setAiTaskMounted(true);
      setAiTaskOpen(true);
    };
    window.addEventListener("ai-tasks-open", open);
    return () => window.removeEventListener("ai-tasks-open", open);
  }, []);
  useEffect(()=>{document.documentElement.dataset.simpleDisplay=String(simple);},[simple]);
  const currentPage = useMemo(() => pageFromPath(location.pathname), [location.pathname]);

  useEffect(() => {
    document.title = `${titleForPath(location.pathname)} — 每日总结`;
  }, [location.pathname]);

  const contextValue = useMemo<AppShellContextValue>(() => ({
    navigate,
    updateSearch,
    openRecordDate,
    openReviewLibrary,
    returnFromToday,
    openSearchTerm,
    openKnowledgeCard,
    openKnowledgeQuality,
    openNewKnowledgeCard,
    backToKnowledge,
    returnFromConnectionSettings,
    zen,
    onToggleZen: toggleZen,
    dark,
    themeMode,
    onChangeThemeMode: changeThemeMode,
    accentTheme,
    onChangeAccentTheme: changeAccentTheme,
  }), [
    navigate, updateSearch, openRecordDate, openReviewLibrary, returnFromToday,
    openSearchTerm, openKnowledgeCard, openKnowledgeQuality, openNewKnowledgeCard,
    backToKnowledge, returnFromConnectionSettings, zen, toggleZen, dark,
    themeMode, changeThemeMode, accentTheme, changeAccentTheme,
  ]);

  return (
    <AppShellContext.Provider value={contextValue}>
      <div className={dark ? "dark" : ""} style={{ display: "contents" }}>
        <div className="app-shell flex h-full w-full min-w-0 transition-colors duration-300" data-ai-running={runningAiTasks > 0} data-zen={zen}>
          <a
            href="#main-content"
            className="sr-only fixed left-3 top-3 z-[100] rounded-lg bg-[var(--ui-accent-solid)] px-3 py-2 text-sm font-semibold text-white shadow-lg focus:not-sr-only"
          >
            跳到主要内容
          </a>
          {!zen && (
            <Sidebar
              page={currentPage}
              onOpenPalette={openPalette}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              themeMode={themeMode}
              onChangeThemeMode={changeThemeMode}
              dueCount={dueCount}
              aiRunning={runningAiTasks > 0}
            />
          )}
          <main
            id="main-content"
            data-scroll-restoration-id={currentPage}
            className="app-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto"
            tabIndex={-1}
          >
            <ConnectionStatus/>
            <Suspense fallback={<PageFallback />}>
              <Outlet />
            </Suspense>
          </main>
          {runningAiTasks > 0 && <AiTaskLauncher running={runningAiTasks} open={aiTaskOpen} onOpen={() => {
            aiTaskReturnFocus.current = null;
            setAiTaskOpen((value) => !value);
          }} />}
          {aiTaskMounted && <Suspense fallback={null}><AiTaskTray open={aiTaskOpen} onOpenChange={setAiTaskOpen} onRunningCountChange={setRunningAiTasks} returnFocus={aiTaskReturnFocus}/></Suspense>}
          <WorkspaceInteractions pageKey={currentPage} open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
          {paletteOpen && <Suspense fallback={<div className="sr-only" role="status">正在打开快捷搜索…</div>}><CommandPalette returnFocus={paletteReturnFocus} open={paletteOpen} onClose={() => setPaletteOpen(false)} onNavigate={(page) => { navigate(page); setPaletteOpen(false); }} /></Suspense>}
        </div>
        <Toaster richColors position="bottom-center" theme={dark ? "dark" : "light"} />
      </div>
    </AppShellContext.Provider>
  );
}

export function PageFallback() {
  return (
    <div className="min-h-full p-4 md:p-8" role="status" aria-label="正在加载页面" aria-busy="true">
      <div className="ix-loading-indicator" aria-hidden="true" />
      <div className="ui-skeleton mb-4 h-8 w-48" />
      <div className="ui-skeleton mb-4 h-16 w-full max-w-2xl" />
      <div className="space-y-4">
        <div className="ui-skeleton h-24 w-full" />
        <div className="ui-skeleton h-24 w-full" />
        <div className="ui-skeleton h-40 w-full" />
      </div>
    </div>
  );
}

export default AppShell;
