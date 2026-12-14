import { Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQueries, useQueryClient } from "@tanstack/react-query";
import { articleDetailQuery } from "../lib/articleQueries";
import { invalidateReviewQueries, reviewDocumentQuery } from "../lib/reviewQueries";
import { scrollBehavior } from "../lib/navigationInteractions";
import { contentLength } from "../lib/textMetrics";
import { Button, IconButton } from "./ui/button";
import "./reviews/library.css";
import { SelectField } from "./ui/select";
import { Input } from "./ui/reading-surface";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BookOpenText,
  ArrowRight,
  ChevronRight,
  Link2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  FileClock,
  GitCompareArrows,
  Layers3,
  LoaderCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import * as api from "../lib/api";
import type { Review, ReviewKind, ReviewStatus } from "../lib/api";
import type { Page } from "../App";
import {
  formatReviewMonth,
  formatReviewTimestamp,
  normalizeReviewContent,
  reviewBodyContent,
  reviewExcerpt,
  reviewPreview,
} from "../lib/reviewContent";
import { selectLatestReview } from "../lib/reviewGeneration";
import { ReviewViewerModal, ReviewStatusPill } from "./reviews/ReviewShared";
import DeferredMarkdown from "./workspace/DeferredMarkdown";
import {
  EmptyState,
  InlineError,
  LoadingState,
  useConfirmDialog,
} from "./ui/Feedback";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import {
  readSessionStorage,
  removeSessionStorage,
  reviewLibraryReturnStorageKey,
  writeSessionStorage,
} from "../lib/storage";
import { toast } from "sonner";

type KindFilter = "all" | ReviewKind;
type StatusFilter = "all" | ReviewStatus;

type PeriodGroup = {
  key: string;
  kind: ReviewKind;
  periodStart: string;
  periodEnd: string;
  latest: Review;
  confirmed: Review | null;
  versions: Review[];
};

type MonthGroup = {
  month: string;
  periods: PeriodGroup[];
};

type ReviewAction = { id: string; kind: "confirm" | "delete" };

type ReviewLibraryReturnState = {
  path: string;
  expandedPeriods: string[];
  visibleMonths?: number;
  sourceId?: string;
  scrollTop: number;
  savedAt: number;
};

const MONTH_PAGE_SIZE = 6;
const REVIEW_PAGE_SIZE = 36;
const REVIEW_RETURN_MAX_AGE_MS = 30 * 60 * 1000;

function readReviewLibraryReturnState(): ReviewLibraryReturnState | null {
  const raw = readSessionStorage(reviewLibraryReturnStorageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReviewLibraryReturnState>;
    if (
      typeof parsed.path !== "string" ||
      !Array.isArray(parsed.expandedPeriods) ||
      typeof parsed.scrollTop !== "number" ||
      typeof parsed.savedAt !== "number" ||
      Date.now() - parsed.savedAt > REVIEW_RETURN_MAX_AGE_MS
    )
      return null;
    return {
      path: parsed.path,
      expandedPeriods: parsed.expandedPeriods.filter(
        (key): key is string => typeof key === "string",
      ),
      visibleMonths: typeof parsed.visibleMonths === "number" ? parsed.visibleMonths : MONTH_PAGE_SIZE,
      sourceId: typeof parsed.sourceId === "string" ? parsed.sourceId : undefined,
      scrollTop: Math.max(0, parsed.scrollTop),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export default function ReviewsPage({
  onNavigate,
  onEditDate,
  initialQuery,
  initialKind,
  initialStatus,
  reviewId,
  onCloseLinkedReview,
  onQueryChange,
  onKindChange,
  onStatusChange,
  onReset,
}: {
  onNavigate?: (page: Page) => void;
  onEditDate?: (date: string, returnTo?: string) => void;
  initialQuery?: string;
  initialKind?: ReviewKind;
  initialStatus?: ReviewStatus;
  reviewId?: string;
  onCloseLinkedReview?: () => void;
  onQueryChange?: (query: string) => void;
  onKindChange?: (kind: KindFilter) => void;
  onStatusChange?: (status: StatusFilter) => void;
  onReset: () => void;
}) {
  const client = useQueryClient();
  const [composing, setComposing] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>(
    initialKind || "all",
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    initialStatus || "all",
  );
  const [query, setQuery] = useState(initialQuery || "");
  const [expandedPeriods, setExpandedPeriods] = useState<
    Record<string, boolean>
  >({});
  const [actionError, setError] = useState("");
  const [actionStatus, setErrorStatus] = useState<number | null>(null);
  const [editingReview, setEditingReview] = useState<Review | null>(null);
  const [viewerReadOnly, setViewerReadOnly] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [comparePair, setComparePair] = useState<{
    current: Review;
    previous: Review;
    versions: Review[];
    partial: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reviewAction, setReviewAction] = useState<ReviewAction | null>(null);
  const [extractingKnowledgeId, setExtractingKnowledgeId] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeHasAction, setNoticeHasAction] = useState(false);
  const [visibleMonthCount, setVisibleMonthCount] = useState(MONTH_PAGE_SIZE);
  const [sourceModal, setSourceModal] = useState<Review | null>(null);
  const deleteConfirmingRef = useRef(false);
  const onQueryChangeRef = useRef(onQueryChange);
  const lastSyncedQueryRef = useRef((initialQuery || "").trim());
  const [returnState, setReturnState] = useState(readReviewLibraryReturnState);
  const editingTriggerRef = useRef<HTMLButtonElement | null>(null);
  const compareTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sourceTriggerRef = useRef<HTMLButtonElement | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const term = (initialQuery || "").trim();
  const library = useInfiniteQuery({
    queryKey: ["reviewLibrary", api.getServerUrl(), kindFilter, statusFilter, term],
    queryFn: ({ signal, pageParam }) => api.queryReviews({
      kind: kindFilter === "all" ? undefined : kindFilter,
      status: statusFilter === "all" ? undefined : statusFilter,
      q: term || undefined,
      page: pageParam,
      page_size: REVIEW_PAGE_SIZE,
    }, { signal }),
    initialPageParam: 1,
    getNextPageParam: (last, _pages, page) => last.has_more ? page + 1 : undefined,
    staleTime: 30_000,
  });
  const reviews = useMemo(() => {
    const versions = new Map<string, Review>();
    for (const page of library.data?.pages ?? []) {
      for (const review of page.reviews) versions.set(review.id, review);
    }
    return [...versions.values()];
  }, [library.data]);
  const summary = library.data?.pages.at(-1);
  const reviewSummary = {
    draftCount: summary?.draft_count ?? 0,
    confirmedCount: summary?.confirmed_count ?? 0,
    latest: summary?.latest_generated_at || "",
  };
  const totalReviewCount = summary?.total ?? 0;
  const hasMoreReviews = library.hasNextPage;
  const loading = library.isPending;
  const loadingMore = library.isFetchingNextPage;
  const refreshing = library.isRefetching && !loadingMore;
  const error = actionError || (library.error ? api.getErrorMessage(library.error) : "");
  const errorStatus = actionStatus ?? (library.error instanceof api.ApiError ? library.error.status : null);
  const reload = () => {
    setError("");
    setErrorStatus(null);
    if (library.isFetchNextPageError) void library.fetchNextPage();
    else void library.refetch();
  };

  useEffect(() => {
    onQueryChangeRef.current = onQueryChange;
  }, [onQueryChange]);

  useEffect(() => {
    const nextQuery = initialQuery || "";
    lastSyncedQueryRef.current = nextQuery.trim();
    setQuery((current) => (current === nextQuery ? current : nextQuery));
  }, [initialQuery]);

  useEffect(() => {
    const nextKind = initialKind || "all";
    setKindFilter((current) => (current === nextKind ? current : nextKind));
  }, [initialKind]);

  useEffect(() => {
    const nextStatus = initialStatus || "all";
    setStatusFilter((current) =>
      current === nextStatus ? current : nextStatus,
    );
  }, [initialStatus]);

  useEffect(() => {
    if (composing || query.trim() === lastSyncedQueryRef.current) return;
    const delay = query.trim() ? 250 : 0;
    const timeout = window.setTimeout(() => {
      const normalizedQuery = query.trim();
      // Keep URL synchronisation one-way for the current value. Writing the
      // same value back during mount can re-render the route, recreate its
      // callback, and start the request effect again indefinitely.
      if (normalizedQuery !== lastSyncedQueryRef.current) {
        lastSyncedQueryRef.current = normalizedQuery;
        onQueryChangeRef.current?.(normalizedQuery);
      }

    }, delay);
    return () => window.clearTimeout(timeout);
  }, [composing, query]);

  useEffect(() => {
    setVisibleMonthCount(MONTH_PAGE_SIZE);
    setError("");
    setErrorStatus(null);
  }, [kindFilter, term, statusFilter]);

  useEffect(() => {
    const saved = returnState;
    if (!saved || loading || typeof window === "undefined") return;
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (saved.path !== currentPath) return;
    setVisibleMonthCount(saved.visibleMonths ?? MONTH_PAGE_SIZE);
    setExpandedPeriods(
      Object.fromEntries(saved.expandedPeriods.map((key) => [key, true])),
    );
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>("main")
        ?.scrollTo({ top: saved.scrollTop, behavior: "auto" });
      removeSessionStorage(reviewLibraryReturnStorageKey);
      if (saved.sourceId) {
        document.querySelector<HTMLElement>(`[data-period-id="${CSS.escape(saved.sourceId)}"] h3 button`)?.focus({ preventScroll: true });
      }
      setReturnState(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, returnState]);

  const monthGroups = useMemo(() => groupReviewsByMonth(reviews), [reviews]);
  const nextDraft = reviews.find(review => review.status === "draft");
  const searchRef = useRef<HTMLInputElement>(null);
  const hasActiveFilters =
    kindFilter !== "all" || statusFilter !== "all" || query.trim().length > 0;
  const visibleMonthGroups = monthGroups.slice(0, visibleMonthCount);
  const canRevealMoreMonths = visibleMonthGroups.length < monthGroups.length;

  const jumpToMonth = (month: string) => {
    const target = document.getElementById(`review-month-${month}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
  };

  const changeKind = (value: string) => {
    const next = value as KindFilter;
    setKindFilter(next);
    onKindChange?.(next);
  };

  const changeStatus = (value: string) => {
    const next = value as StatusFilter;
    setStatusFilter(next);
    onStatusChange?.(next);
  };

  const clearFilters = () => {
    setQuery("");
    setKindFilter("all");
    setStatusFilter("all");
    lastSyncedQueryRef.current = "";
    onReset();
  };

  const openEditor = (
    review: Review,
    event?: React.MouseEvent<HTMLButtonElement>,
    readOnly = false,
  ) => {
    if (event) editingTriggerRef.current = event.currentTarget;
    setEditingReview(review);
    setViewerReadOnly(readOnly);
    setEditTitle(review.title);
    setEditContent(review.content);
  };

  useEffect(() => {
    if (!reviewId) return;
    const controller = new AbortController();
    void api.getReview(reviewId, {signal:controller.signal}).then(review => {
      if (!controller.signal.aborted) openEditor(review, undefined, true);
    }).catch(error => {
      if (!controller.signal.aborted) toast.error(api.getErrorMessage(error));
    });
    return () => controller.abort();
  },[reviewId]);

  const saveReview = async (status?: ReviewStatus): Promise<boolean> => {
    if (!editingReview || saving || reviewAction) return false;
    setSaving(true);
    setError("");
    setErrorStatus(null);
    try {
      const updated = await api.updateReview(editingReview.id, {
        title: editTitle,
        content: editContent,
        status,
      });
      setEditingReview(updated);
      setEditTitle(updated.title);
      setEditContent(updated.content);
      await invalidateReviewQueries(client, updated);
      toast.success(
        status === "confirmed"
          ? "已确认此复盘版本"
          : updated.status === "confirmed"
            ? "复盘修改已保存"
            : "复盘草稿已保存",
      );
      return true;
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      setErrorStatus(e instanceof api.ApiError ? e.status : null);
      toast.error(message);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const deleteReview = async (review: Review): Promise<boolean> => {
    if (reviewAction || saving || deleteConfirmingRef.current) return false;
    deleteConfirmingRef.current = true;
    setReviewAction({ id: review.id, kind: "delete" });
    try {
      const ok = await confirm({
        title: "删除 AI 复盘",
        message: `删除「${review.title}」v${review.version}？\n\n只会删除这个复盘版本，不会删除每日记录或其他版本。`,
        confirmText: "删除",
        danger: true,
      });
      if (!ok) return false;
      setError("");
      setErrorStatus(null);
      await api.deleteReview(review.id);
      if (editingReview?.id === review.id) { setEditingReview(null); if (reviewId) onCloseLinkedReview?.(); }
      await invalidateReviewQueries(client, review);
      toast.success(`已删除「${review.title}」v${review.version}`);
      return true;
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      setErrorStatus(e instanceof api.ApiError ? e.status : null);
      toast.error(message);
      return false;
    } finally {
      deleteConfirmingRef.current = false;
      setReviewAction(null);
    }
  };

  const confirmReview = async (review: Review): Promise<boolean> => {
    if (reviewAction || saving) return false;
    setError("");
    setErrorStatus(null);
    setReviewAction({ id: review.id, kind: "confirm" });
    try {
      const updated = await api.updateReview(review.id, {
        status: "confirmed",
      });
      if (editingReview?.id === review.id) {
        setEditingReview(updated);
        setEditTitle(updated.title);
        setEditContent(updated.content);
      }
      await invalidateReviewQueries(client, review);
      toast.success(`已确认「${review.title}」v${review.version}`);
      return true;
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      setErrorStatus(e instanceof api.ApiError ? e.status : null);
      toast.error(message);
      return false;
    } finally {
      setReviewAction(null);
    }
  };

  const extractKnowledgeFromReview = async (review: Review) => {
    setExtractingKnowledgeId(review.id);
    setNotice("");
    setNoticeHasAction(false);
    setError("");
    setErrorStatus(null);
    try {
      const { cards, skipped } = await api.extractKnowledgeCards({
        content: normalizeReviewContent(
          review.kind,
          review.title,
          review.content,
        ),
        source_review_id: review.id,
        source_date: review.period_end,
        max_cards: review.kind === "monthly" ? 12 : 8,
      });
      if (cards.length) {
        for (const queryKey of [api.knowledgeQueryKeys.cardsRoot, api.knowledgeQueryKeys.tags, api.knowledgeQueryKeys.labelsRoot, api.knowledgeQueryKeys.spaces]) {
          void client.invalidateQueries({ queryKey });
        }
      }
      setNotice(
        cards.length
          ? skipped > 0
            ? `已从「${review.title}」提取 ${cards.length} 条新草稿，跳过 ${skipped} 条重复内容。`
            : `已从「${review.title}」提取 ${cards.length} 条知识草稿，可到知识库确认。`
          : skipped > 0
            ? `这份复盘的 ${skipped} 个知识点已沉淀过，无需重复提取。`
            : "这份复盘里暂时没有适合提取的知识条目。",
      );
      setNoticeHasAction(cards.length > 0);
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      setErrorStatus(e instanceof api.ApiError ? e.status : null);
      toast.error(message);
    } finally {
      setExtractingKnowledgeId("");
    }
  };

  const togglePeriod = (key: string) => {
    setExpandedPeriods((current) => ({ ...current, [key]: !current[key] }));
  };

  const openCompare = (period: PeriodGroup) => {
    const previous =
      period.versions.find(
        (review) =>
          review.id !== period.latest.id &&
          review.version < period.latest.version,
      ) || period.versions.find((review) => review.id !== period.latest.id);
    if (previous)
      setComparePair({
        current: period.latest,
        previous,
        versions: period.versions,
        partial: hasMoreReviews || !!query.trim() || statusFilter !== "all",
      });
  };

  const confirmDiscardChanges = useCallback(
    () =>
      confirm({
        title: "放弃未保存修改？",
        message: "关闭或取消编辑后，刚才修改的标题和正文不会保存。",
        confirmText: "放弃修改",
      }),
    [confirm],
  );

  const openSources = (
    review: Review,
    event?: React.MouseEvent<HTMLButtonElement> | HTMLButtonElement | null,
  ) => {
    if (event) sourceTriggerRef.current = event instanceof HTMLButtonElement ? event : event.currentTarget;
    setSourceModal(review);
  };
  const closeSources = () => setSourceModal(null);

  const openSourceArticle = (article: api.Article) => {
    closeSources();
    const returnTo =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "";
    if (returnTo) {
      const main = document.querySelector<HTMLElement>("main");
      writeSessionStorage(
        reviewLibraryReturnStorageKey,
        JSON.stringify({
          path: returnTo,
          visibleMonths: visibleMonthCount,
          sourceId: sourceModal?.id,
          expandedPeriods: Object.entries(expandedPeriods)
            .filter(([, expanded]) => expanded)
            .map(([key]) => key),
          scrollTop: main?.scrollTop || 0,
          savedAt: Date.now(),
        } satisfies ReviewLibraryReturnState),
      );
    }
    if (onEditDate) onEditDate(article.date, returnTo || undefined);
    else onNavigate?.("today");
  };

  const openSourceReview = (review: Review) => {
    const trigger = sourceTriggerRef.current;
    closeSources();
    editingTriggerRef.current = trigger;
    sourceTriggerRef.current = null;
    openEditor(review, undefined, true);
  };

  return (
    <div className="wb-page recap">
      <header className="rc-heading">
        <h1>复盘</h1>
        <div className="rc-search">
          <Search size={17} aria-hidden="true" />
          <Input ref={searchRef} id="review-library-search" type="search"
            aria-label="搜索复盘标题、正文、周期或模型" placeholder="搜索标题、正文、周期或模型"
            value={query} onChange={event => setQuery(event.target.value)}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={event => { setQuery(event.currentTarget.value); setComposing(false); }}
            onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === "Escape") setQuery(""); }} />
          {query && <IconButton label="清除复盘搜索" variant="ghost"
            onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X size={16}/></IconButton>}
        </div>
        <IconButton label="刷新复盘列表" variant="ghost" disabled={loading || refreshing || loadingMore}
          onClick={reload}>
          <RefreshCw size={17} className={refreshing ? "animate-spin" : ""} />
        </IconButton>
        <Button variant="primary" asChild>
          <Link to="/stats" search={{ tab: "generate" }}><Sparkles size={16}/>生成复盘</Link>
        </Button>
      </header>
      {error && (
        <div className="mb-4 flex flex-col items-start gap-2">
          <InlineError
            message={error}
            onRetry={
              reviews.length > 0
                ? reload
                : undefined
            }
            retrying={refreshing}
          />
          {(errorStatus === 401 || errorStatus === 0) &&
            onNavigate &&
            reviews.length > 0 && (
              <Link to="/settings" search={{ tab: "connect" }} className="ui-button-secondary h-8 min-h-8 px-3 text-xs">去连接设置</Link>
            )}
        </div>
      )}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="ui-alert-good mb-4 flex flex-wrap items-center justify-between gap-2"
        >
          <span>{notice}</span>
          {noticeHasAction && onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate("knowledge")}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
            >
              去知识工作台
            </button>
          )}
        </div>
      )}

      <div className="rc-toolbar">
        <Tabs value={kindFilter} onValueChange={changeKind}>
          <TabsList aria-label="复盘类型">
            <TabsTrigger value="all" aria-controls="period-results">全部周期</TabsTrigger>
            <TabsTrigger value="weekly" aria-controls="period-results">周复盘</TabsTrigger>
            <TabsTrigger value="monthly" aria-controls="period-results">月复盘</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select value={statusFilter} onValueChange={changeStatus}>
          <SelectTrigger className="rc-status" aria-label="复盘状态"><SelectValue /></SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="draft">待确认</SelectItem>
            <SelectItem value="confirmed">已确认</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {hasActiveFilters && !loading && !!reviews.length && (
        <div className="rc-results" role="status">
          找到 {totalReviewCount} 个匹配版本
          <Button variant="ghost" onClick={clearFilters}>清除筛选 <X size={14}/></Button>
        </div>
      )}
      <div className="rc-layout">
        <section className="rc-main" id="period-results" role="tabpanel" aria-label="复盘列表">
          <div className="reviews-content-stage min-w-0 min-h-[320px]">
            {loading ? (
              <LoadingState label="加载复盘..." rows={3} />
            ) : monthGroups.length === 0 ? (
              <EmptyState
                icon={BookOpenText}
                title={
                  error && reviews.length === 0
                    ? "暂时无法加载复盘"
                    : hasActiveFilters
                      ? "没有符合条件的复盘"
                      : "还没有周期回顾"
                }
                description={
                  error && reviews.length === 0
                    ? "请检查连接后重试。首次使用时，请先在设置里确认服务器地址和令牌。"
                    : hasActiveFilters
                      ? "当前筛选没有结果，清除筛选后继续浏览。"
                      : "先在统计页生成周复盘或月复盘，生成的版本会保留在这里。"
                }
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {error && reviews.length === 0 && (
                      <button
                        type="button"
                        onClick={reload}
                        disabled={loading || refreshing}
                        aria-busy={refreshing}
                        className="ui-button-primary disabled:cursor-wait"
                      >
                        {refreshing && (
                          <LoaderCircle size={14} className="animate-spin" />
                        )}
                        {refreshing ? "重试中…" : "重试加载"}
                      </button>
                    )}
                    {hasActiveFilters && !(error && reviews.length === 0) && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="ui-button-secondary"
                      >
                        清除筛选
                      </button>
                    )}
                    {!hasActiveFilters &&
                      !(error && reviews.length === 0) &&
                      onNavigate && (
                        <Button asChild variant="primary">
                          <Link to="/stats" search={{ tab: "generate" }}><Sparkles size={14}/>生成第一份复盘</Link>
                        </Button>
                      )}
                    {error && reviews.length === 0 && onNavigate && (
                      <Link to="/settings" search={{ tab: "connect" }} className="ui-button-secondary">去连接设置</Link>
                    )}
                  </div>
                }
              />
            ) : (
              <>
                <div className="rc-months">
                  {visibleMonthGroups.map((group) => (
                    <section
                      key={group.month}
                      id={`review-month-${group.month}`}
                      className="rc-month" tabIndex={-1}
                    >
                      <header>
                        <h2>{formatReviewMonth(group.month)}</h2>
                        <span>{group.periods.length} 个周期</span>
                        {visibleMonthGroups.length > 1 && group === visibleMonthGroups[0] && (
                          <SelectField className="rc-jump" aria-label="跳转到月份" value="" placeholder="跳至月份"
                            onValueChange={month => requestAnimationFrame(() => jumpToMonth(month))}>
                            {visibleMonthGroups.map(item => (
                              <SelectItem key={item.month} value={item.month}>{formatReviewMonth(item.month)}</SelectItem>
                            ))}
                          </SelectField>
                        )}
                      </header>
                      <div className="rc-periods">
                        {group.periods.map((period) => (
                          <PeriodCard
                            key={period.key}
                            period={period}
                            expanded={!!expandedPeriods[period.key]}
                            onToggle={() => togglePeriod(period.key)}
                            onOpen={openEditor}
                            onConfirm={confirmReview}
                            onDelete={deleteReview}
                            onOpenSources={openSources}
                            actionInFlight={reviewAction}
                            partial={hasMoreReviews || !!query.trim() || statusFilter !== "all"}
                            onCompare={(event) => {
                              compareTriggerRef.current = event.currentTarget;
                              openCompare(period);
                            }}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
                {(canRevealMoreMonths || (hasMoreReviews && !library.isFetchNextPageError)) && (
                  <Button className="rc-more" loading={loadingMore} onClick={() => {
                    if (canRevealMoreMonths) setVisibleMonthCount(count => count + MONTH_PAGE_SIZE);
                    else void library.fetchNextPage();
                  }}>
                    {canRevealMoreMonths ? "显示更早月份" : `加载更早复盘（${reviews.length} / ${totalReviewCount}）`}
                    <ChevronDown size={16}/>
                  </Button>
                )}
              </>
            )}
          </div>
        </section>
        {!loading && !!reviews.length && (
          <aside className="rc-index">
            <section>
              <h2>{hasActiveFilters ? "筛选结果" : "版本概览"}</h2>
              <p className="rc-total"><strong>{totalReviewCount}</strong> 个版本</p>
              {statusFilter === "all" ? (
                <>
                  <div className="rc-balance" aria-hidden="true">
                    <i style={{ width: `${100 * reviewSummary.confirmedCount / totalReviewCount}%` }} />
                  </div>
                  <div className="rc-breakdown">
                    <button onClick={() => changeStatus("confirmed")}>
                      <CheckCircle2 size={16} />已确认 <b>{reviewSummary.confirmedCount}</b>
                    </button>
                    <button onClick={() => changeStatus("draft")}>
                      <FileClock size={16} />待确认 <b>{reviewSummary.draftCount}</b>
                    </button>
                  </div>
                </>
              ) : (
                <Button variant="ghost" onClick={() => changeStatus("all")}>查看全部状态 <X size={14}/></Button>
              )}
              {reviewSummary.latest && <small>最近生成于 {formatReviewTimestamp(reviewSummary.latest)}</small>}
            </section>
            {nextDraft && (
              <button type="button" className="rc-draft" onClick={event => openEditor(nextDraft, event)} disabled={!!reviewAction}>
                <span><FileClock size={16} />待确认草稿</span>
                <strong>{nextDraft.title || "未命名复盘"}</strong>
                <span>查看草稿 <ArrowRight size={15}/></span>
              </button>
            )}
            <nav aria-label="跳转到已加载的月份">
              <h2>按月查找</h2>
              {visibleMonthGroups.map(group => (
                <button key={group.month} type="button" onClick={() => jumpToMonth(group.month)}>
                  <CalendarDays size={16}/>{formatReviewMonth(group.month)}
                  <span>{group.periods.length} 个周期</span><ChevronRight size={15}/>
                </button>
              ))}
            </nav>
          </aside>
        )}
      </div>
      {editingReview && (
        <ReviewViewerModal
          review={editingReview}
          title={editTitle}
          content={editContent}
          saving={saving || !!reviewAction}
          onTitleChange={setEditTitle}
          onContentChange={setEditContent}
          onSave={() => saveReview()}
          onConfirm={() => saveReview("confirmed")}
          onDelete={() => deleteReview(editingReview)}
          onExtractKnowledge={() => extractKnowledgeFromReview(editingReview)}
          extractingKnowledge={extractingKnowledgeId === editingReview.id}
          onOpenSources={(event) => void openSources(editingReview, event)}
          onDiscardChanges={confirmDiscardChanges}
          readOnly={viewerReadOnly}
          onClose={() => {
            setEditingReview(null);
            if (reviewId) onCloseLinkedReview?.();
            setViewerReadOnly(false);
          }}
          onRestoreFocus={() => editingTriggerRef.current?.focus({ preventScroll: true })}
        />
      )}
      {comparePair && (
        <ReviewCompareModal
          current={comparePair.current}
          previous={comparePair.previous}
          versions={comparePair.versions}
          partial={comparePair.partial}
          onClose={() => setComparePair(null)}
          onRestoreFocus={() => compareTriggerRef.current?.focus({ preventScroll: true })}
        />
      )}
      {sourceModal && (
        <ReviewSourcesModal
          review={sourceModal}
          onClose={closeSources}
          onOpenArticle={openSourceArticle}
          onOpenReview={openSourceReview}
          onRestoreFocus={() => sourceTriggerRef.current?.focus({ preventScroll: true })}
        />
      )}
      {dialog}
    </div>
  );
}

function PeriodCard({
  period,
  expanded,
  onToggle,
  onOpen,
  onConfirm,
  onDelete,
  onOpenSources,
  actionInFlight,
  partial,
  onCompare,
}: {
  period: PeriodGroup;
  expanded: boolean;
  onToggle: () => void;
  onOpen: (review: Review, event?: React.MouseEvent<HTMLButtonElement>) => void;
  onConfirm: (review: Review) => void | Promise<boolean>;
  onDelete: (review: Review) => void | Promise<boolean>;
  onOpenSources: (
    review: Review,
    event?: React.MouseEvent<HTMLButtonElement>,
  ) => void;
  actionInFlight: ReviewAction | null;
  partial: boolean;
  onCompare: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const latest = period.latest;
  const confirmedVersion =
    period.confirmed && period.confirmed.id !== latest.id
      ? period.confirmed
      : null;
  const previewContent = reviewPreview(
    latest.kind,
    latest.title,
    latest.content,
    300,
  );
  const kindLabel = period.kind === "weekly" ? "周复盘" : "月复盘";
  const sourceCount =
    period.kind === "weekly"
      ? latest.source_article_ids.length
      : latest.source_review_ids.length;
  const versionsId = `review-versions-${period.key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  return (
    <article className="rc-period" data-kind={period.kind} data-period-id={latest.id}>
      <div className="rc-book" aria-hidden="true">
        <BookOpenText size={22} strokeWidth={1.6} />
        <span>{period.kind === "weekly" ? "周" : "月"}</span>
      </div>
      <div className="rc-copy">
        <div className="rc-meta">
          <span>{kindLabel}</span>
          <time title={`${period.periodStart} 至 ${period.periodEnd}`}>
            {period.periodStart.slice(5).replace("-", "/")} – {period.periodEnd.slice(5).replace("-", "/")}
          </time>
          <ReviewStatusPill status={latest.status} />
          <span>v{latest.version}</span>
        </div>
        <h3>
          <button type="button" disabled={!!actionInFlight} onClick={event => onOpen(latest, event)}>
            {latest.title || "未命名复盘"} <ChevronRight size={17}/>
          </button>
        </h3>
        <p>{previewContent}</p>
        {confirmedVersion && latest.status === "draft" && (
          <button className="rc-base" disabled={!!actionInFlight} onClick={event => onOpen(confirmedVersion, event)}>
            <CheckCircle2 size={14}/>查看已确认的 v{confirmedVersion.version}
          </button>
        )}
        <div className="rc-actions">
          <button type="button" disabled={!!actionInFlight} onClick={onToggle}
            aria-expanded={expanded} aria-controls={expanded ? versionsId : undefined}>
            <Layers3 size={15} />{partial ? "当前 " : ""}{period.versions.length} 个版本
            <ChevronDown size={14} className={expanded ? "rotate-180" : ""} />
          </button>
          {period.versions.length > 1 && (
            <button type="button" disabled={!!actionInFlight} onClick={onCompare}>
              <GitCompareArrows size={15} />版本对比
            </button>
          )}
          {sourceCount > 0 && (
            <button type="button" disabled={!!actionInFlight} onClick={event => onOpenSources(latest, event)}>
              <Link2 size={15}/>来源 {sourceCount} {period.kind === "weekly" ? "篇记录" : "份复盘"}
            </button>
          )}
          <time dateTime={latest.generated_at}>{formatReviewTimestamp(latest.generated_at)}</time>
        </div>
      </div>
      {expanded && (
        <div
          id={versionsId}
          className="rc-versions"
        >
          {period.versions.map((review) => {
            const itemAction =
              actionInFlight?.id === review.id ? actionInFlight.kind : null;
            return (
              <div key={review.id} className="rc-version">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[var(--ui-text-muted)]">
                        v{review.version}
                      </span>
                      <ReviewStatusPill status={review.status} />
                      {review.id === latest.id && (
                        <span className="ui-status-accent rounded-full px-2 py-0.5 text-[11px] font-medium">
                          {partial ? "当前匹配" : "最新"}
                        </span>
                      )}
                      <span className="text-[11px] text-[var(--ui-text-subtle)]">
                        {formatReviewTimestamp(review.generated_at)}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[var(--ui-text-muted)]">
                      {review.title}
                    </p>
                  </div>
                  <div className="rc-version-buttons">
                    <Button size="small" onClick={event => onOpen(review, event)} disabled={!!actionInFlight}>
                      查看与编辑
                    </Button>
                    {review.status !== "confirmed" && (
                      <Button size="small" variant="success" onClick={() => void onConfirm(review)}
                        disabled={!!actionInFlight} loading={itemAction === "confirm"}>
                        {itemAction !== "confirm" && <CheckCircle2 size={14}/>}
                        {itemAction === "confirm" ? "确认中…" : "确认版本"}
                      </Button>
                    )}
                    <IconButton variant="ghost" label={`删除 v${review.version}`} onClick={() => void onDelete(review)}
                      disabled={!!actionInFlight} loading={itemAction === "delete"}>
                      {itemAction !== "delete" && <Trash2 size={16}/>}
                    </IconButton>
                  </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

function ReviewCompareModal({
  current,
  previous,
  versions,
  partial,
  onClose,
  onRestoreFocus,
}: {
  current: Review;
  previous: Review;
  versions: Review[];
  partial: boolean;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const [currentId, setCurrentId] = useState(current.id);
  const [previousId, setPreviousId] = useState(previous.id);

  useEffect(() => {
    setCurrentId(current.id);
    setPreviousId(previous.id);
  }, [current.id, previous.id]);

  const currentReview =
    versions.find((review) => review.id === currentId) || current;
  const previousReview =
    versions.find((review) => review.id === previousId) || previous;
  const previousOptions = versions.filter(
    (review) => review.id !== currentReview.id,
  );

  const selectCurrent = (id: string) => {
    setCurrentId(id);
    if (id === previousId) {
      const fallback = versions.find((review) => review.id !== id);
      if (fallback) setPreviousId(fallback.id);
    }
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
        <Dialog.Content
          className="rc-compare ui-modal-surface fixed inset-x-3 bottom-3 z-50 flex w-[calc(100%-1.5rem)] min-w-0 max-h-[min(92dvh,860px)] max-w-6xl flex-col overflow-hidden outline-hidden sm:left-1/2 sm:right-auto sm:top-1/2 sm:bottom-auto sm:w-[calc(100%-1.5rem)] sm:-translate-x-1/2 sm:-translate-y-1/2"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus();
          }}
        >
          <div className="ui-soft-divider flex items-start justify-between gap-3 border-b px-4 py-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <GitCompareArrows
                  size={17}
                  className="text-[var(--ui-accent-text)]"
                />
                <Dialog.Title className="text-base font-bold text-[var(--ui-text)]">
                  版本对比
                </Dialog.Title>
              </div>
              <Dialog.Description className="mt-1 break-words text-xs leading-5 text-[var(--ui-text-subtle)]">
                {currentReview.period_start} 至 {currentReview.period_end} · v
                {currentReview.version} 对比 v{previousReview.version}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="ui-icon-button h-11 w-11 sm:h-9 sm:w-9"
                aria-label="关闭版本对比"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>
          {versions.length > 2 && (
            <div className="rc-version-pickers ui-soft-divider grid grid-cols-2 gap-3 border-b px-4 py-3 sm:px-5">
              <label className="min-w-0 text-xs font-semibold text-[var(--ui-text-muted)]">
                主版本
                <SelectField
                  value={currentReview.id}
                  onValueChange={(event) => selectCurrent(event)}
                  className="ui-field mt-1.5 h-10 w-full text-sm font-normal"
                  aria-label="选择主版本"
                >
                  {versions.map((review) => (
                    <SelectItem key={review.id} value={review.id}>
                      v{review.version} ·{" "}
                      {review.status === "confirmed" ? "已确认" : "草稿"}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
              <label className="min-w-0 text-xs font-semibold text-[var(--ui-text-muted)]">
                对比版本
                <SelectField
                  value={previousReview.id}
                  onValueChange={(event) => setPreviousId(event)}
                  className="ui-field mt-1.5 h-10 w-full text-sm font-normal"
                  aria-label="选择对比版本"
                >
                  {previousOptions.map((review) => (
                    <SelectItem key={review.id} value={review.id}>
                      v{review.version} ·{" "}
                      {review.status === "confirmed" ? "已确认" : "草稿"}
                    </SelectItem>
                  ))}
                </SelectField>
              </label>
              {partial && <p className="col-span-2 text-xs text-[var(--ui-text-muted)]">
                仅显示已加载的 {versions.length} 个版本。
              </p>}
            </div>
          )}
          <Tabs defaultValue="current" className="rc-comparison">
            <TabsList aria-label="切换复盘版本" className="rc-compare-tabs">
              <TabsTrigger value="current">主版本 v{currentReview.version}</TabsTrigger>
              <TabsTrigger value="previous">对比版本 v{previousReview.version}</TabsTrigger>
            </TabsList>
            <TabsContent value="current" forceMount className="rc-compare-pane" key={"current-" + currentReview.id}>
              <ComparePane label="主版本" review={currentReview} accent />
            </TabsContent>
            <TabsContent value="previous" forceMount className="rc-compare-pane" key={"previous-" + previousReview.id}>
              <ComparePane label="对比版本" review={previousReview} />
            </TabsContent>
          </Tabs>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ComparePane({
  label,
  review,
  accent = false,
}: {
  label: string;
  review: Review;
  accent?: boolean;
}) {
  const body = useMemo(() => reviewBodyContent(review.kind, review.title, review.content), [review]);
  const length = useMemo(() => contentLength(body), [body]);
  return (
    <section>
      <div className="rc-compare-label">
        <span
          className={[
            "rounded-full px-2.5 py-1 text-[11px] font-semibold",
            accent ? "ui-status-accent" : "ui-status-muted",
          ].join(" ")}
        >
          {label}
        </span>
        <ReviewStatusPill status={review.status} />
        <span className="text-xs text-[var(--ui-text-subtle)]">
          v{review.version}
        </span>
        <span className="ml-auto text-xs text-[var(--ui-text-muted)]">{length.toLocaleString()} 字</span>
      </div>
      <h4 className="rc-compare-title">
        {review.title || "（无标题）"}
      </h4>
      <DeferredMarkdown content={body} />
    </section>
  );
}

function ReviewSourcesModal({
  review,
  onClose,
  onOpenArticle,
  onOpenReview,
  onRestoreFocus,
}: {
  review: Review;
  onClose: () => void;
  onOpenArticle: (article: api.Article) => void;
  onOpenReview: (review: Review) => void;
  onRestoreFocus: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const isWeekly = review.kind === "weekly";
  const articleQueries = useQueries({
    queries: isWeekly ? [...new Set(review.source_article_ids)].map(articleDetailQuery) : [],
  });
  const reviewQueries = useQueries({
    queries: isWeekly ? [] : [...new Set(review.source_review_ids)].map(reviewDocumentQuery),
  });
  const sources = [...articleQueries, ...reviewQueries];
  const articles = articleQueries.flatMap(source => source.data ? [source.data] : []);
  const sourceReviews = reviewQueries.flatMap(source => source.data ? [source.data] : []);
  const loading = sources.some(source => source.isFetching);
  const failed = sources.filter(source => source.isError);
  const onRetry = () => { for (const source of failed) void source.refetch(); };
  const sourceCount = sources.length;
  const loadedCount = articles.length + sourceReviews.length;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
        <Dialog.Content
          className="ui-modal-surface fixed inset-x-3 bottom-3 z-50 flex w-[calc(100%-1.5rem)] min-w-0 max-h-[min(92dvh,760px)] max-w-2xl flex-col overflow-hidden outline-hidden sm:left-1/2 sm:right-auto sm:top-1/2 sm:bottom-auto sm:w-[calc(100%-1.5rem)] sm:-translate-x-1/2 sm:-translate-y-1/2"
          onOpenAutoFocus={(event) => {
            if (!headingRef.current) return;
            event.preventDefault();
            headingRef.current.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onRestoreFocus();
          }}
        >
          <div className="ui-soft-divider flex items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
            <div className="min-w-0 flex-1">
              <Dialog.Title asChild>
                <h2
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-base font-bold text-[var(--ui-text)]"
                >
                  查看来源
                </h2>
              </Dialog.Title>
              <Dialog.Description className="mt-1 break-words text-xs leading-5 text-[var(--ui-text-subtle)]">
                {isWeekly ? "周复盘" : "月复盘"} · {review.period_start}{" "}
                至 {review.period_end} · 共 {sourceCount}{" "}
                {isWeekly ? "篇今日记录" : "个周期回顾"}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="ui-icon-button h-11 w-11 shrink-0 sm:h-9 sm:w-9"
                aria-label="关闭来源列表"
                title="关闭来源列表"
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-5">
            {loading && !loadedCount ? (
              <div
                className="ui-panel-muted flex min-h-32 items-center justify-center gap-2 text-sm text-[var(--ui-text-muted)]"
                role="status"
                aria-live="polite"
              >
                <LoaderCircle
                  size={16}
                  className="animate-spin text-[var(--ui-accent-text)]"
                />{" "}
                正在加载来源…
              </div>
            ) : (
              <>
                {failed.length > 0 && (
                  <div
                    className="ui-alert-bad mb-3 flex flex-wrap items-center justify-between gap-2"
                    role="alert"
                  >
                    <span>{failed.length} 个来源暂时无法加载。</span>
                    <button
                      type="button"
                      onClick={onRetry} disabled={loading}
                      className="font-semibold underline underline-offset-2"
                    >
                      重试
                    </button>
                  </div>
                )}
                {loading && <p className="mb-3 text-sm text-[var(--ui-text-muted)]" role="status">已读取 {loadedCount} / {sourceCount} 个来源</p>}
                {loadedCount === 0 ? (
                  <div className="ui-panel-muted flex min-h-32 items-center justify-center px-4 text-center text-sm text-[var(--ui-text-subtle)]">
                    暂时没有可打开的来源。
                  </div>
                ) : (
                  <ul className="space-y-2" aria-label="复盘来源列表">
                    {articles.map((article) => (
                      <li
                        key={article.id}
                        className="ui-panel-muted flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="ui-chip h-6 gap-1 px-2 py-0 text-[11px]">
                              <CalendarDays size={12} /> {article.date}
                            </span>
                            <span className="min-w-0 break-words text-xs font-semibold text-[var(--ui-text)]">
                              {article.title || "（无标题）"}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-[var(--ui-text-muted)]">
                            {reviewExcerpt(article.content || "暂无正文", 150)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenArticle(article)}
                          className="ui-button-secondary min-h-11 w-full shrink-0 px-3 text-xs sm:h-9 sm:min-h-9 sm:w-auto"
                        >
                          打开今日记录
                        </button>
                      </li>
                    ))}
                    {sourceReviews.map((review) => (
                      <li
                        key={review.id}
                        className="ui-panel-muted flex flex-col gap-3 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="ui-chip h-6 px-2 py-0 text-[11px]">
                              {review.kind === "weekly" ? "周复盘" : "月复盘"}
                            </span>
                            <ReviewStatusPill status={review.status} />
                            <span className="text-[11px] text-[var(--ui-text-subtle)]">
                              v{review.version}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 break-words text-xs font-semibold text-[var(--ui-text)]">
                            {review.title || "（无标题）"}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--ui-text-subtle)]">
                            {review.period_start} 至 {review.period_end}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenReview(review)}
                          className="ui-button-secondary min-h-11 w-full shrink-0 px-3 text-xs sm:h-9 sm:min-h-9 sm:w-auto"
                        >
                          查看复盘
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className="ui-soft-divider border-t px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] text-xs text-[var(--ui-text-subtle)] sm:px-5 sm:pb-3">
            点击来源可回到原始内容，帮助核对这份周期回顾的依据。
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function majorityMonth(start: string, end: string): string {
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  const counts = new Map<string, number>();
  const d = new Date(s);
  while (d <= e) {
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    counts.set(key, (counts.get(key) || 0) + 1);
    d.setDate(d.getDate() + 1);
  }
  let best = start.slice(0, 7);
  let bestCount = 0;
  for (const [month, count] of counts) {
    if (count > bestCount) {
      best = month;
      bestCount = count;
    }
  }
  return best;
}

function groupReviewsByMonth(reviews: Review[]): MonthGroup[] {
  const periodMap = new Map<string, Review[]>();
  for (const review of reviews) {
    const key = `${review.kind}:${review.period_start}:${review.period_end}`;
    periodMap.set(key, [...(periodMap.get(key) || []), review]);
  }

  const monthMap = new Map<string, PeriodGroup[]>();
  for (const [key, versions] of periodMap.entries()) {
    const sorted = [...versions].sort(
      (a, b) =>
        b.version - a.version || b.generated_at.localeCompare(a.generated_at),
    );
    const latest = selectLatestReview(sorted);
    if (!latest) continue;
    const confirmed =
      sorted.find((review) => review.status === "confirmed") || null;
    const orderedVersions = [
      latest,
      ...sorted.filter((review) => review.id !== latest.id),
    ];
    const month = majorityMonth(latest.period_start, latest.period_end);
    const period: PeriodGroup = {
      key,
      kind: latest.kind,
      periodStart: latest.period_start,
      periodEnd: latest.period_end,
      latest,
      confirmed,
      versions: orderedVersions,
    };
    monthMap.set(month, [...(monthMap.get(month) || []), period]);
  }

  return [...monthMap.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, periods]) => ({
      month,
      periods: periods.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "monthly" ? -1 : 1;
        return b.periodStart.localeCompare(a.periodStart);
      }),
    }));
}
