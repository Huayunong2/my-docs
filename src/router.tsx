import { useCallback } from "react";
import {
  Navigate,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type RouteComponent,
  useLocation,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { loadMarkdown } from "./components/workspace/DeferredMarkdown";
import { loadEditor } from "./components/workspace/DeferredEditor";
import { preloadSplit } from "./components/workspace/ResponsiveSplit";
import PageLoadError from "./components/workspace/PageLoadError";
import AppShell, { PageFallback, pageLoaders, useAppShell } from "./App";
import type { KnowledgeCardStatus, KnowledgeCardType } from "./lib/api";

const TodayPage = lazyRouteComponent(pageLoaders.today);
const HistoryPage = lazyRouteComponent(pageLoaders.history);
const SearchPage = lazyRouteComponent(pageLoaders.search);
const StatsPage = lazyRouteComponent(pageLoaders.stats);
const ReviewsPage = lazyRouteComponent(pageLoaders.reviews);
const ReviewPage = lazyRouteComponent(pageLoaders.review);
const KnowledgePage = lazyRouteComponent(pageLoaders.knowledge);
const KnowledgeTrashPage = lazyRouteComponent(() => import("./components/KnowledgeTrashPage"));
const SettingsPage = lazyRouteComponent(pageLoaders.settings);

// The route wrappers bind URL state and shell callbacks. Let the router load
// the requested page while it resolves that route, before rendering the wrapper.
function withPage(route: RouteComponent, page: Pick<RouteComponent, "preload">): RouteComponent {
  return Object.assign(route, { preload: () => page.preload?.() });
}

export type AppSearch = {
  q?: string;
  entry?: string;
  date?: string;
  historyView?: "timeline" | "month" | "trash";
  historyMonth?: string;
  tab?: string;
  returnTo?: string;
  page?: number;
  scope?: string;
  project?: string;
  tag?: string;
  status?: string;
  type?: string;
  sort?: string;
  usage?: string;
  quality?: string;
  view?: "list" | "detail";
  reviewKind?: "weekly" | "monthly";
  reviewId?: string;
  reviewStatus?: "draft" | "confirmed";
};

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function positiveInteger(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function validateAppSearch(search: Record<string, unknown>): AppSearch {
  const view = stringValue(search.view);
  return {
    q: stringValue(search.q),
    entry: stringValue(search.entry),
    date: stringValue(search.date),
    tab: stringValue(search.tab),
    returnTo: stringValue(search.returnTo),
    scope: stringValue(search.scope),
    project: stringValue(search.project),
    tag: stringValue(search.tag),
    status: stringValue(search.status),
    type: stringValue(search.type),
    sort: stringValue(search.sort),
    usage: stringValue(search.usage),
    quality: stringValue(search.quality),
    historyView: validHistoryView(stringValue(search.historyView)),
    historyMonth: validHistoryMonth(stringValue(search.historyMonth)),
    page: positiveInteger(search.page),
    view: view === "detail" ? "detail" : view === "list" ? "list" : undefined,
    reviewKind: validReviewKind(stringValue(search.reviewKind)),
    reviewId: stringValue(search.reviewId),
    reviewStatus: validReviewStatus(stringValue(search.reviewStatus)),
  };
}

function stringNonce(value?: string) {
  if (!value) return undefined;
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  return Math.abs(hash) || 1;
}

function validStatus(value?: string): KnowledgeCardStatus | "all" | undefined {
  return value === "all" || value === "draft" || value === "confirmed" || value === "outdated" ? value : undefined;
}

function validType(value?: string): KnowledgeCardType | undefined {
  return value === "fact" || value === "method" || value === "concept" || value === "decision" || value === "case" || value === "quote" || value === "principle" || value === "snippet"
    ? value
    : undefined;
}

function validSort(value?: string): "updated" | "created" | "usage" | "review" | undefined {
  return value === "updated" || value === "created" || value === "usage" || value === "review" ? value : undefined;
}

function validUsage(value?: string): "never_used" | undefined {
  return value === "never_used" ? value : undefined;
}

function validQuality(value?: string): "missing_source" | "missing_project" | "missing_tags" | "short_content" | undefined {
  return value === "missing_source" || value === "missing_project" || value === "missing_tags" || value === "short_content" ? value : undefined;
}

function validSearchScope(value?: string): "articles" | "cards" | "reviews" | undefined {
  return value === "articles" || value === "cards" || value === "reviews" ? value : undefined;
}

function validReviewKind(value?: string): "weekly" | "monthly" | undefined {
  return value === "weekly" || value === "monthly" ? value : undefined;
}

function validReviewStatus(value?: string): "draft" | "confirmed" | undefined {
  return value === "draft" || value === "confirmed" ? value : undefined;
}

function validHistoryView(value?: string): "timeline" | "month" | "trash" | undefined {
  return value === "timeline" || value === "month" || value === "trash" ? value : undefined;
}

function validHistoryMonth(value?: string): string | undefined {
  return value && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value) ? value : undefined;
}

const rootRoute = createRootRoute({
  validateSearch: validateAppSearch,
  component: AppShell,
  notFoundComponent: () => <Navigate to="/today" replace />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: () => <Navigate to="/today" replace />,
});

const todayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/today",
  beforeLoad: ({ preload }) => {
    if (preload || !window.matchMedia("(min-width: 768px)").matches) return;
    preloadSplit(768);
    void loadEditor().catch(() => { /* DeferredEditor retains the plain text fallback. */ });
  },
  component: withPage(TodayRoute, TodayPage),
});

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history",
  component: withPage(HistoryRoute, HistoryPage),
});

const archiveRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/archive",
  component: ArchiveRoute,
});

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/search",
  component: withPage(SearchRoute, SearchPage),
});

const statsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/stats",
  component: withPage(StatsRoute, StatsPage),
});

const reviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reviews",
  component: withPage(ReviewsRoute, ReviewsPage),
});

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/review",
  component: withPage(ReviewRoute, ReviewPage),
});

const knowledgeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/knowledge",
  component: withPage(KnowledgeRoute, KnowledgePage),
});

const knowledgeNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/knowledge/new",
  component: withPage(KnowledgeNewRoute, KnowledgePage),
});

const knowledgeTrashRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/knowledge/trash",
  component: KnowledgeTrashPage,
});

const knowledgeDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/knowledge/$cardId",
  beforeLoad: () => {
    preloadSplit();
    // Let the document request start as soon as its page is ready.
    void loadMarkdown().catch(() => { /* DeferredMarkdown handles rendering failures. */ });
  },
  component: withPage(KnowledgeDetailRoute, KnowledgePage),
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: withPage(SettingsRoute, SettingsPage),
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  todayRoute,
  historyRoute,
  archiveRoute,
  searchRoute,
  statsRoute,
  reviewsRoute,
  reviewRoute,
  knowledgeRoute,
  knowledgeNewRoute,
  knowledgeTrashRoute,
  knowledgeDetailRoute,
  settingsRoute,
]);

function useRootSearch() {
  return useSearch({ from: rootRoute.id }) as AppSearch;
}

function TodayRoute() {
  const search = useRootSearch();
  const shell = useAppShell();
  const returnFromToday = useCallback(() => {
    if (search.returnTo) shell.returnFromToday(search.returnTo);
  }, [search.returnTo, shell.returnFromToday]);
  return (
    <TodayPage
      targetDate={search.date}
      targetNonce={stringNonce(search.date)}
      initialEditing={search.tab === "edit"}
      onRead={() => shell.updateSearch({ tab: undefined }, true)}
      onDateChange={(date) => shell.openRecordDate(date, search.returnTo)}
      returnTo={search.returnTo}
      onReturn={search.returnTo ? returnFromToday : undefined}
      returnLabel={search.returnTo?.startsWith("/history") ? "记录" : search.returnTo?.startsWith("/search") ? "搜索结果" : search.returnTo === "/review" ? "记忆复习" : search.returnTo?.startsWith("/stats") ? "统计" : "复盘库"}
      onNavigate={shell.navigate}
      zen={shell.zen}
      onToggleZen={shell.onToggleZen}
      dark={shell.dark}
      onWikiLink={shell.openSearchTerm}
    />
  );
}

function HistoryRoute() {
  const search = useRootSearch();
  const shell = useAppShell();
  return (
    <HistoryPage
      onEditDate={(date, returnTo) => shell.openRecordDate(date, returnTo, true)}
      initialView={search.historyView || "timeline"}
      activeTag={search.tag}
      onWikiLink={shell.openSearchTerm}
      initialMonth={search.historyMonth}
      onViewChange={(view) => shell.updateSearch({
        historyView: view === "timeline" ? undefined : view,
        historyMonth: view === "month" ? search.historyMonth : undefined,
        tag: undefined,
      })}
      onMonthChange={(month, tag) => shell.updateSearch({ historyView: "month", historyMonth: month, tag })}
    />
  );
}

function ArchiveRoute() {
  const { historyMonth, tag } = useRootSearch();
  return <Navigate to="/history" search={{ historyView: "month", historyMonth, tag } as never} replace />;
}

function SearchRoute() {
  const search = useRootSearch();
  const shell = useAppShell();
  return (
    <SearchPage
      onEditDate={date => shell.openRecordDate(date, `${window.location.pathname}${window.location.search}`, true)}
      onOpenKnowledgeCard={shell.openKnowledgeCard}
      initialQuery={search.q}
      initialScope={validSearchScope(search.scope)}
      initialPage={search.page}
      initialTag={search.tag}
      onChange={(q, scope, page, tag, replace) => shell.updateSearch({
        q: q || undefined,
        scope: scope === "all" ? undefined : scope,
        page: page > 1 ? page : undefined,
        tag: tag || undefined,
      }, replace)}
    />
  );
}

function StatsRoute() {
  const search = useRootSearch();
  const shell = useAppShell();
  return (
    <StatsPage
      requestedTab={search.tab}
      onTabChange={(tab) => shell.updateSearch({ tab: tab === "records" ? undefined : tab }, true)}
      onEditDate={date => shell.openRecordDate(date, window.location.pathname + window.location.search, true)}
      onSearchTerm={shell.openSearchTerm}
      onNavigate={shell.navigate}
      onOpenKnowledgeQuality={shell.openKnowledgeQuality}
      initialMonth={search.date}
      onMonthChange={(month) => shell.updateSearch({ date: month })}
    />
  );
}

function ReviewsRoute() {
  const search = useRootSearch();
  const shell = useAppShell();
  const handleQueryChange = useCallback((query: string) => {
    shell.updateSearch({ q: query || undefined }, true);
  }, [shell.updateSearch]);
  const handleKindChange = useCallback((kind: "all" | "weekly" | "monthly") => {
    shell.updateSearch({ reviewKind: kind === "all" ? undefined : kind });
  }, [shell.updateSearch]);
  const handleStatusChange = useCallback((status: "all" | "draft" | "confirmed") => {
    shell.updateSearch({ reviewStatus: status === "all" ? undefined : status });
  }, [shell.updateSearch]);
  return (
    <ReviewsPage
      onNavigate={shell.navigate}
      onEditDate={shell.openRecordDate}
      initialQuery={search.q}
      initialKind={search.reviewKind}
      initialStatus={search.reviewStatus}
      reviewId={search.reviewId}
      onCloseLinkedReview={() => shell.updateSearch({reviewId: undefined},true)}
      onQueryChange={handleQueryChange}
      onKindChange={handleKindChange}
      onStatusChange={handleStatusChange}
      onReset={() => shell.updateSearch({ q: undefined, reviewKind: undefined, reviewStatus: undefined })}
    />
  );
}

function ReviewRoute() {
  const shell = useAppShell();
  return <ReviewPage onEditDate={date => shell.openRecordDate(date, "/review", true)} onNavigate={shell.navigate} onOpenKnowledgeCard={shell.openKnowledgeCard} />;
}

function KnowledgeRoute() {
  return <KnowledgeRouteContent />;
}

function KnowledgeNewRoute() {
  return <KnowledgeRouteContent forcedView="detail" />;
}

function KnowledgeDetailRoute() {
  const { cardId } = useParams({ from: knowledgeDetailRoute.id });
  return <KnowledgeRouteContent cardId={cardId} />;
}

function KnowledgeRouteContent({ cardId, forcedView }: { cardId?: string; forcedView?: "list" | "detail" }) {
  const search = useRootSearch();
  const shell = useAppShell();
  const initialView = forcedView || search.view || (cardId ? "detail" : "list");
  const returningToRelation = useLocation({
    select: ({ state }) => state.knowledgeRelationOrigin !== undefined && state.knowledgeRelationOrigin < state.__TSR_index,
  });
  return (
    <KnowledgePage
      onEditDate={(date, editing) => shell.openRecordDate(date, undefined, editing)}
      onNavigate={shell.navigate}
      initialCardId={cardId}
      initialNonce={stringNonce(cardId)}
      initialQuery={search.q}
      initialProject={search.project}
      initialTag={search.tag}
      initialStatus={validStatus(search.status)}
      initialType={validType(search.type)}
      initialSort={validSort(search.sort)}
      initialUsage={validUsage(search.usage)}
      initialQuality={validQuality(search.quality)}
      initialView={initialView}
      initialPage={search.page}
      onSearchParamsChange={shell.updateSearch}
      onOpenCard={shell.openKnowledgeCard}
      onNewCard={shell.openNewKnowledgeCard}
      onBackToList={shell.backToKnowledge}
      backLabel={returningToRelation ? "返回上一条知识" : search.returnTo?.startsWith("/search") ? "返回搜索结果" : search.returnTo?.startsWith("/reviews") ? "返回复盘" : search.returnTo?.startsWith("/review") ? "返回复习" : search.returnTo?.startsWith("/stats") ? "返回统计" : "返回知识库"}
      dark={shell.dark}
      onWikiLink={shell.openSearchTerm}
    />
  );
}

function SettingsRoute() {
  const shell = useAppShell();
  const search = useSearch({ strict: false });
  return (
    <SettingsPage
      requestedTab={search.tab}
      onTabChange={tab => shell.updateSearch({ tab })}
      accentTheme={shell.accentTheme}
      onChangeAccentTheme={shell.onChangeAccentTheme}
      themeMode={shell.themeMode}
      onChangeThemeMode={shell.onChangeThemeMode}
      onConnectionSaved={shell.returnFromConnectionSettings}
    />
  );
}

export const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  defaultPendingComponent: PageFallback,
  defaultPendingMs: 120,
  defaultPendingMinMs: 0,
  defaultErrorComponent: PageLoadError,
  // The journal restores its own paginated list after the rows have mounted.
  scrollRestoration: ({ location }) => location.pathname !== "/history",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export default router;
