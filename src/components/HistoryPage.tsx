import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useWideLayout } from "../lib/useWideLayout";
import { Button, IconButton } from "./ui/button";
import "./journal.css";
import { Link } from "@tanstack/react-router";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "./ui/dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronLeft,
  ChevronRight,
  X,
  CalendarRange,
  Folder,
  List,
  PenLine,
  RotateCcw,
  SearchX,
  Search,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import * as api from "../lib/api";
import type { Article, ArticleSummary, ArchiveMonth } from "../lib/api";
import { offerArticleUndo } from "../lib/articleUndo";
import ArticleDetail from "./ArticleDetail";
import { InlineError, useConfirmDialog } from "./ui/Feedback";
import DatePickerPopover from "./ui/date-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

const PAGE_SIZE = 20;
export type HistoryView = "timeline" | "month" | "trash";

interface HistoryPageProps {
  onEditDate: (date: string, returnTo?: string) => void;
  initialView?: HistoryView;
  initialMonth?: string;
  onViewChange?: (view: HistoryView) => void;
  onMonthChange?: (month: string, tag?: string) => void;
  activeTag?: string;
  onWikiLink?: (term: string) => void;
}

type DetailStatus = "idle" | "loading" | "ready" | "error";

export default function HistoryPage({
  onEditDate,
  initialView = "timeline",
  initialMonth,
  onViewChange,
  onMonthChange,
  activeTag = "",
  onWikiLink,
}: HistoryPageProps) {
  const [view, setView] = useState<HistoryView>(initialView);
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [failedPage, setFailedPage] = useState<number | null>(null);
  const [months, setMonths] = useState<ArchiveMonth[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(initialMonth || "");
  const [jumpDate, setJumpDate] = useState(() => formatDate(new Date()));
  const [dateLookupLoading, setDateLookupLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Article | null>(null);
  const [detailStatus, setDetailStatus] = useState<DetailStatus>("idle");
  const [detailError, setDetailError] = useState("");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const focusTrigger = useRef<HTMLElement | null>(null);
  const focusScrollTop = useRef(0);
  const viewRef = useRef(view);
  const pageRef = useRef(page);
  const selectedMonthRef = useRef(selectedMonth);
  viewRef.current = view;
  pageRef.current = page;
  selectedMonthRef.current = selectedMonth;
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const detailRequestRef = useRef(0);
  const listRequestRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const wide = useWideLayout();
  const client = useQueryClient();
  const scroll = useRef<HTMLDivElement>(null);
  const lookup = useRef(0);
  const today = formatDate(new Date());
  const [browseMonth, setBrowseMonth] = useState(today.slice(0, 7));
  const calendarMonth = view === "month" ? selectedMonth : browseMonth;
  const monthQuery = useQuery({
    queryKey: ["journalMonth", api.getServerUrl(), browseMonth],
    queryFn: () => api.getArticlesByMonth(Number(browseMonth.slice(0, 4)), Number(browseMonth.slice(5))),
    enabled: wide && view === "timeline" && !selectedId,
    staleTime: 15_000,
  });
  const calendarRows = view === "month" ? articles : monthQuery.data ?? [];
  const groupedArticles = useMemo(() => groupArticlesByTime(
    view === "month" && activeTag ? articles.filter(a => a.tags.includes(activeTag)) : articles,
  ), [articles, view, activeTag]);
  const refreshArticles = useCallback(() => {
    for (const key of [["journalMonth"], ["searchStart"], ["searchArticle"], ["knowledgeSearch", "articles"]])
      void client.invalidateQueries({ queryKey: key });
  }, [client]);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  const closeDetail = useCallback(() => {
    detailRequestRef.current += 1;
    setMobileDetailOpen(false);
    setFocused(false);
    if (closeTimerRef.current !== null)
      window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => {
      setSelectedId(null);
      setDetail(null);
      setDetailStatus("idle");
      setDetailError("");
      if (
        detailTriggerRef.current &&
        document.contains(detailTriggerRef.current)
      ) {
        detailTriggerRef.current.focus({preventScroll:true});
      }
      closeTimerRef.current = null;
    }, 140);
  }, []);

  useEffect(
    () => () => {
      ++lookup.current;
      ++detailRequestRef.current;
      ++listRequestRef.current;
      if (closeTimerRef.current !== null)
        window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  const loadPage = useCallback(
    async (
      nextPage: number,
      targetView: HistoryView,
      replace = nextPage === 1,
    ) => {
      const requestId = ++listRequestRef.current;
      setLoading(true);
      setError("");
      setFailedPage(null);
      if (nextPage === 1 && replace) {
        setArticles([]);
        setTotal(0);
        setHasMore(false);
        setPage(1);
      }
      try {
        const response =
          targetView === "trash"
            ? await api.listArticleTrash(nextPage, PAGE_SIZE)
            : await api.listArticles(nextPage, PAGE_SIZE);
        if (requestId !== listRequestRef.current) return;
        setArticles((previous) => {
          if (nextPage === 1 && replace) return response.items;
          const known = new Set(previous.map((item) => item.id));
          return [
            ...previous,
            ...response.items.filter((item) => !known.has(item.id)),
          ];
        });
        setTotal(response.total);
        setHasMore(response.has_more);
        setPage(nextPage);
      } catch (loadError) {
        if (requestId === listRequestRef.current) {
          setError(api.getErrorMessage(loadError));
          setFailedPage(nextPage);
        }
      } finally {
        if (requestId === listRequestRef.current) setLoading(false);
      }
    },
    [],
  );

  const loadMonthArticles = useCallback(async (month: string) => {
    if (!isValidMonth(month)) return;
    const requestId = ++listRequestRef.current;
    setLoading(true);
    setError("");
    setFailedPage(null);
    setArticles([]);
    setTotal(0);
    setHasMore(false);
    try {
      const [year, monthNumber] = month.split("-").map(Number);
      const items = await api.getArticlesByMonth(year, monthNumber);
      if (requestId !== listRequestRef.current) return;
      setArticles(items);
      setTotal(items.length);
      setPage(1);
    } catch (loadError) {
      if (requestId === listRequestRef.current)
        setError(api.getErrorMessage(loadError));
    } finally {
      if (requestId === listRequestRef.current) setLoading(false);
    }
  }, []);

  const loadMonthView = useCallback(async (requestedMonth?: string) => {
    const requestId = ++listRequestRef.current;
    setLoading(true);
    setError("");
    setFailedPage(null);
    setArticles([]);
    setTotal(0);
    setHasMore(false);
    try {
      const availableMonths = await api.getArchiveMonths();
      if (requestId !== listRequestRef.current) return;
      setMonths(availableMonths);
      const requestedIsAvailable =
        isValidMonth(requestedMonth) &&
        availableMonths.some((month) => monthKey(month) === requestedMonth);
      const nextMonth = requestedIsAvailable
        ? requestedMonth!
        : availableMonths[0]
          ? monthKey(availableMonths[0])
          : "";
      setSelectedMonth(nextMonth);
      if (!nextMonth) return;
      const [year, month] = nextMonth.split("-").map(Number);
      const items = await api.getArticlesByMonth(year, month);
      if (requestId !== listRequestRef.current) return;
      setArticles(items);
      setTotal(items.length);
      setPage(1);
    } catch (loadError) {
      if (requestId === listRequestRef.current)
        setError(api.getErrorMessage(loadError));
    } finally {
      if (requestId === listRequestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    ++lookup.current;
    setDateLookupLoading(false);
    closeDetail();
    scroll.current?.scrollTo(0, 0);
    if (view === "month") {
      void loadMonthView(initialMonth);
    } else {
      void loadPage(1, view);
    }
  }, [closeDetail, initialMonth, loadMonthView, loadPage, view]);

  const openDetail = useCallback(async (id: string, trigger?: HTMLElement, loaded?: Article) => {
    ++lookup.current;
    setDateLookupLoading(false);
    const activeElement =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    detailTriggerRef.current = trigger || activeElement;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const requestId = ++detailRequestRef.current;
    setSelectedId(id);
    setDetail(null);
    setDetailError("");
    setDetailStatus("loading");
    setMobileDetailOpen(!wide);
    try {
      const article = loaded ?? await api.getArticle(id);
      if (requestId !== detailRequestRef.current) return;
      setDetail(article);
      setDetailStatus("ready");
    } catch (loadError) {
      if (requestId !== detailRequestRef.current) return;
      setDetailError(api.getErrorMessage(loadError));
      setDetailStatus("error");
    }
  }, [wide]);

  const retryDetail = useCallback(() => {
    if (selectedId)
      void openDetail(selectedId, detailTriggerRef.current || undefined);
  }, [openDetail, selectedId]);

  const historyReturnTo = useCallback(() => {
    const search = new URLSearchParams();
    if (view !== "timeline") search.set("historyView", view);
    if (view === "month" && selectedMonth) {
      search.set("historyMonth", selectedMonth);
      if (activeTag) search.set("tag", activeTag);
    }
    const query = search.toString();
    return `/history${query ? `?${query}` : ""}`;
  }, [activeTag, selectedMonth, view]);

  const handleEdit = useCallback(
    (date: string, event?: MouseEvent<HTMLElement>) => {
      event?.stopPropagation();
      onEditDate(date, historyReturnTo());
    },
    [historyReturnTo, onEditDate],
  );

  const refreshCurrentView = useCallback(() => {
    refreshArticles();
    const currentView = viewRef.current;
    if (currentView === "month" && selectedMonthRef.current) {
      void loadMonthArticles(selectedMonthRef.current);
    } else if (currentView === "timeline" || currentView === "trash") {
      void loadPage(1, currentView);
    }
  }, [loadMonthArticles, loadPage, refreshArticles]);

  const handleDelete = useCallback(
    async (
      article: Article | ArticleSummary,
      event?: MouseEvent<HTMLElement>,
    ) => {
      event?.stopPropagation();
      const ok = await confirm({
        title: "移入记录回收站",
        message: `确定要把 ${article.date} 的记录移入回收站吗？正文和空间关系会保留，可随时恢复。`,
        confirmText: "移入回收站",
        danger: true,
      });
      if (!ok) return;
      try {
        await api.deleteArticle(article.id);
        refreshArticles();
        if (selectedId === article.id) closeDetail();
        setArticles((previous) =>
          previous.filter((item) => item.id !== article.id),
        );
        setTotal((current) => Math.max(0, current - 1));
        if (view === "timeline") setHasMore(current => current || page * PAGE_SIZE < Math.max(0, total - 1));
        if (view === "timeline") void loadPage(page, view, false);
        offerArticleUndo(
          { id: article.id, date: article.date },
          refreshCurrentView,
        );
      } catch (deleteError) {
        setError(api.getErrorMessage(deleteError));
      }
    },
    [
      closeDetail,
      confirm,
      loadPage,
      page,
      refreshCurrentView,
      refreshArticles,
      selectedId,
      total,
      view,
    ],
  );

  const handleRestore = useCallback(
    async (article: ArticleSummary) => {
      try {
        await api.restoreArticle(article.id);
        refreshArticles();
        setArticles((previous) =>
          previous.filter((item) => item.id !== article.id),
        );
        setTotal((current) => Math.max(0, current - 1));
        if (viewRef.current === "trash")
          void loadPage(pageRef.current, "trash", false);
        toast.success(`已恢复 ${article.date} 的记录`, { duration: 2600 });
      } catch (restoreError) {
        setError(api.getErrorMessage(restoreError));
      }
    },
    [loadPage, refreshArticles],
  );

  const locateDate = useCallback(
    async (date: string) => {
      const token = ++lookup.current;
      setJumpDate(date);
      setDateLookupLoading(false);
      const loadedArticle = articles.find((article) => article.date === date);
      if (loadedArticle) {
        void openDetail(loadedArticle.id);
        return;
      }
      setDateLookupLoading(true);
      try {
        const article = await api.getTodayArticle(date);
        if (token !== lookup.current) return;
        if (article) {
          void openDetail(article.id, undefined, article);
        } else {
          toast.info(`${date} 还没有记录`, {
            duration: 5000,
            action: { label: "去记录", onClick: () => handleEdit(date) },
          });
        }
      } catch (lookupError) {
        if (token !== lookup.current) return;
        toast.error(`查找 ${date} 失败：${api.getErrorMessage(lookupError)}`, {
          duration: 3600,
        });
      } finally {
        if (token === lookup.current) setDateLookupLoading(false);
      }
    },
    [articles, handleEdit, openDetail],
  );

  const handleViewChange = useCallback(
    (nextView: string) => {
      if (!isHistoryView(nextView)) return;
      closeDetail();
      setView(nextView);
      onViewChange?.(nextView);
    },
    [closeDetail, onViewChange],
  );

  const handleMonthChange = useCallback(
    (month: string) => {
      if (!isValidMonth(month)) return;
      setSelectedMonth(month);
      if (onMonthChange) onMonthChange(month);
      else void loadMonthArticles(month);
    },
    [onMonthChange, loadMonthArticles],
  );

  const retryList = useCallback(() => {
    setError("");
    if (view === "month") {
      void loadMonthView(selectedMonth || initialMonth);
    } else if (failedPage && failedPage > 1) {
      void loadPage(failedPage, view, false);
    } else {
      void loadPage(1, view);
    }
  }, [failedPage, initialMonth, loadMonthView, loadPage, selectedMonth, view]);

  const startToday = useCallback(() => {
    onEditDate(formatDate(new Date()), historyReturnTo());
  }, [historyReturnTo, onEditDate]);

  useEffect(() => {
    setMobileDetailOpen(Boolean(selectedId) && !wide);
    if (!wide) setFocused(false);
  }, [selectedId, wide]);

  const leaveFocus = useCallback(() => {
    setFocused(false);
    requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>(".history-detail-pane .article-detail-body");
      if (panel) panel.scrollTop = focusScrollTop.current;
      focusTrigger.current?.focus({ preventScroll: true });
    });
  }, []);
  useEffect(() => {
    if (!selectedId || !wide) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"], [role="menu"], [role="listbox"]')) return;
      event.preventDefault();
      if (focused) leaveFocus();
      else closeDetail();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [focused, leaveFocus, closeDetail, selectedId, wide]);
  return (
    <div className="ft-page journal-page" data-detail={!!selectedId && wide} data-focused={focused && wide}>
      <header className="jr-top">
        <h1>记录</h1>
        <Link to="/search" search={{ scope: "articles" }} className="jr-search" aria-label="搜索记录">
          <Search size={17} /> 搜索记录
        </Link>
        <Button onClick={startToday} variant="primary"><PenLine size={16} />写今天</Button>
      </header>
      <div className="jr-toolbar">
        <Tabs value={view} onValueChange={handleViewChange}>
          <TabsList aria-label="记录视图">
            <TabsTrigger value="timeline"><List size={16} />时间线</TabsTrigger>
            <TabsTrigger value="month"><CalendarRange size={16} />按月份</TabsTrigger>
            <TabsTrigger value="trash"><Trash2 size={16} />回收站</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="jr-filters">
            {view === "timeline" && <DatePickerPopover value={jumpDate} onChange={locateDate}
              label="定位日期" hideLabel className="jr-date" />}
            {view === "month" && (
              <div className="jr-month">
                {months.length > 0 ? (
                  <Select
                    value={selectedMonth || undefined}
                    onValueChange={handleMonthChange}
                  >
                    <SelectTrigger
                      className="jr-month-picker"
                      aria-label="选择月份"
                    >
                      <CalendarRange size={14} aria-hidden="true" />
                      <SelectValue placeholder="选择月份" />
                    </SelectTrigger>
                    <SelectContent
                      align="end"
                      className="history-select-content"
                    >
                      {months.map((month) => {
                        const key = monthKey(month);
                        return (
                          <SelectItem
                            key={key}
                            value={key}
                            className="history-select-item"
                          >
                            {formatMonth(key)}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="history-select-empty" role="status">
                    {loading ? "加载月份…" : "暂无月份"}
                  </div>
                )}
              </div>
            )}
            {view === "trash" && (
              <span className="ft-caption">{total} 条可恢复记录</span>
            )}
            {dateLookupLoading && (
              <span className="history-lookup-status" role="status">
                正在查找…
              </span>
            )}
        </div>
      </div>
      <div className="jr-layout">
        <section className="jr-list" aria-label="每日记录列表" ref={scroll}>
          {!wide && view === "month" && !!selectedMonth && !loading && (
            <JournalCalendar month={selectedMonth} rows={articles} today={today}
              onChoose={a => void openDetail(a.id)} onWrite={handleEdit} />
          )}
          {view === "month" && !!activeTag && (
            <button className="jr-active" onClick={() => onMonthChange?.(selectedMonth)}>
              #{activeTag} · {groupedArticles.flatMap(g => g.items).length} 条 <X size={14} />
            </button>
          )}
            {error && (
              <div className="history-error-banner mb-5">
                <InlineError
                  message={error}
                  onRetry={retryList}
                  retrying={loading}
                />
              </div>
            )}

            {groupedArticles.map(group => (
              <section key={group.key} className="jr-group">
                <header>
                  <h2>{group.label}</h2>
                  {group.key === groupedArticles[0]?.key && (
                    <span>{view === "timeline" ? `全部 ${total} 条` :
                      view === "month" ? `${group.items.length} 天 · ${group.items.reduce((sum, a) => sum + a.word_count, 0).toLocaleString()} 字` : ""}
                    </span>
                  )}
                </header>
                {group.items.map(article => view === "trash" ?
                  <DeletedRecordCard key={article.id} article={article} onRestore={() => void handleRestore(article)} /> :
                  <HistoryCard key={article.id} article={article} selected={selectedId === article.id}
                    today={today}
                    onOpen={event => void openDetail(article.id, event.currentTarget)}
                    onEdit={event => handleEdit(article.date, event)}
                    onDelete={event => void handleDelete(article, event)} />
                )}
              </section>
            ))}
            {!loading && !error && !!articles.length && !groupedArticles.length && (
              <p className="jr-muted">没有匹配的记录，点击上方标签可清除筛选。</p>
            )}
            {loading && articles.length === 0 && (
              <HistoryListLoading
                label={view === "trash" ? "加载回收站…" : "加载记录…"}
              />
            )}

            {!loading && !error && articles.length === 0 && (
              <HistoryEmptyState view={view} onWrite={startToday} />
            )}

            {hasMore && (
              <button
                type="button"
                onClick={() => void loadPage(page + 1, view)}
                disabled={loading}
                className="history-load-more"
              >
                {loading
                  ? "加载中…"
                  : `加载更多（还剩 ${Math.max(0, total - articles.length)} 条）`}
              </button>
            )}
        </section>
        {wide && !selectedId && view !== "trash" && !!calendarMonth && (
          <aside className="jr-rail">
            {view === "timeline" && monthQuery.isError
              ? <InlineError message={api.getErrorMessage(monthQuery.error)} onRetry={() => void monthQuery.refetch()} />
              : <JournalCalendar month={calendarMonth} today={today} rows={calendarRows}
                  loading={view === "timeline" ? monthQuery.isPending : loading}
                  onChoose={article => void openDetail(article.id)} onWrite={handleEdit}
                  onShift={view === "timeline" ? setBrowseMonth : undefined}
                  onTag={onMonthChange ? tag => onMonthChange(calendarMonth, tag) : undefined} active={activeTag} />}
          </aside>
        )}
        {selectedId && wide && (
          <section className="history-detail-pane jr-detail" aria-label="记录详情">
            {selectedId && detailStatus === "loading" && (
              <DetailLoading key="loading" />
            )}
            {selectedId && detailStatus === "error" && (
              <DetailError
                key="error"
                message={detailError}
                onRetry={retryDetail}
                onClose={closeDetail}
              />
            )}
            {selectedId && detailStatus === "ready" && detail && (
              <div key={detail.id}>
                <ArticleDetail
                  onWikiLink={onWikiLink}
                  article={detail}
                  focused={focused}
                  onToggleFocus={() => {
                    if (focused) { leaveFocus(); return; }
                    focusTrigger.current = document.activeElement as HTMLElement;
                    focusScrollTop.current = document.querySelector<HTMLElement>(".history-detail-pane .article-detail-body")?.scrollTop || 0;
                    setFocused(true);
                  }}
                  mode="panel"
                  onClose={closeDetail}
                  onEdit={(date) => handleEdit(date)}
                  onDelete={(article) => void handleDelete(article)}
                />
              </div>
            )}
          </section>
        )}
      </div>

      <Dialog.Root
        open={mobileDetailOpen && !!selectedId}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        {mobileDetailOpen && selectedId && (
          <Dialog.Portal>
            <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
            <Dialog.Content
              asChild
              onCloseAutoFocus={(event) => {
                if (!detailTriggerRef.current) return;
                event.preventDefault();
                detailTriggerRef.current.focus({preventScroll:true});
              }}
            >
              <div
                className="history-detail-dialog-frame fixed inset-0 z-50 outline-hidden"
                onClick={(event) => {
                  if (event.target === event.currentTarget) closeDetail();
                }}
              >
                <Dialog.Title className="sr-only">
                  {detail?.title || "每日记录详情"}
                </Dialog.Title>
                <Dialog.Description className="sr-only">
                  查看、编辑或将这条每日记录移入回收站。
                </Dialog.Description>
                <div
                  className="history-detail-dialog-surface ui-modal-surface absolute overflow-y-auto"
                >
                  {detailStatus === "loading" && <DetailLoading />}
                  {detailStatus === "error" && (
                    <DetailError
                      message={detailError}
                      onRetry={retryDetail}
                      onClose={closeDetail}
                    />
                  )}
                  {detailStatus === "ready" && detail && (
                    <ArticleDetail
                      onWikiLink={onWikiLink}
                      article={detail}
                      mode="panel"
                      onClose={closeDetail}
                      onEdit={(date) => handleEdit(date)}
                      onDelete={(article) => void handleDelete(article)}
                    />
                  )}
                </div>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </Dialog.Root>
      {dialog}
    </div>
  );
}

function HistoryListLoading({ label }: { label: string }) {
  return (
    <div
      className="history-list-loading"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="history-loading-heading">
        <span>{label}</span>
        <span className="ui-skeleton h-2 w-14 rounded-full" />
      </div>
      {Array.from({ length: 3 }).map((_, index) => (
        <div key={index} className="history-loading-row">
          <span className="ui-skeleton h-3 w-20 rounded-full" />
          <span className="ui-skeleton h-4 w-2/5 rounded-md" />
          <span className="ui-skeleton h-3 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

function HistoryEmptyState({
  view,
  onWrite,
}: {
  view: HistoryView;
  onWrite: () => void;
}) {
  const isTrash = view === "trash";
  const isMonth = view === "month";
  const Icon = isTrash ? Trash2 : SearchX;
  const title = isTrash
    ? "回收站是空的"
    : isMonth
      ? "这个月还没有记录"
      : "还没有每日记录";
  return (
    <div className="history-empty-state">
      <span className="history-empty-mark" aria-hidden="true">
        <Icon size={20} />
      </span>
      <h2>{title}</h2>
      {!isTrash && (
        <button
          type="button"
          onClick={onWrite}
          className="ui-button-primary history-empty-action"
        >
          <PenLine size={14} /> 去记录
        </button>
      )}
    </div>
  );
}

function DetailLoading() {
  return (
    <div
      className="mx-auto flex min-h-[320px] w-full max-w-2xl flex-col gap-4 py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-center gap-3">
        <span className="ui-skeleton h-4 w-24 rounded-full" />
        <span className="ui-skeleton h-9 w-40 rounded-lg" />
      </div>
      <span className="ui-skeleton h-8 w-3/5 rounded-lg" />
      <div className="space-y-3 pt-4">
        <span className="ui-skeleton block h-4 w-full rounded-full" />
        <span className="ui-skeleton block h-4 w-11/12 rounded-full" />
        <span className="ui-skeleton block h-4 w-4/5 rounded-full" />
      </div>
    </div>
  );
}

function DetailError({
  message,
  onRetry,
  onClose,
}: {
  message: string;
  onRetry: () => void;
  onClose: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[320px] w-full max-w-xl flex-col justify-center gap-4">
      <InlineError message={message} onRetry={onRetry} />
      <button
        type="button"
        onClick={onClose}
        className="ui-button-secondary min-h-11 self-start sm:min-h-9"
      >
        关闭详情
      </button>
    </div>
  );
}

function HistoryCard({
  article,
  today,
  selected,
  onOpen,
  onEdit,
  onDelete,
}: {
  article: ArticleSummary;
  selected: boolean;
  today: string;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  onEdit: (event?: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event?: MouseEvent<HTMLButtonElement>) => void;
}) {
  const date = new Date(article.date + "T12:00:00");
  const spaces = article.spaces ?? [];
  const yesterday = new Date(today + "T12:00:00");
  yesterday.setDate(yesterday.getDate() - 1);
  const relative = article.date === today ? "今天" : article.date === formatDate(yesterday) ? "昨天" : "";
  return (
    <article className="jr-entry" data-selected={selected} data-today={article.date === today}>
      <button type="button" onClick={onOpen} aria-label={`打开 ${article.date} ${article.title || "无标题"} 详情`} className="jr-open">
        <time dateTime={article.date}><b>{article.date.slice(-2)}</b>{relative || "周" + "日一二三四五六"[date.getDay()]}</time>
        <span className="jr-copy">
          <strong>{article.title || "无标题"} {article.mood && <span>{article.mood}</span>}</strong>
          <span className="jr-summary">{cleanPreview(article.preview) || "暂无正文摘要"}</span>
          <span className="jr-meta">
            {spaces.slice(0, 2).map(s => <span key={s}><Folder size={13} />{s}</span>)}
            {article.tags.slice(0, 3).map(t => <span key={t}>#{t}</span>)}
            {spaces.length > 2 || article.tags.length > 3
              ? <span>+{Math.max(0, spaces.length - 2) + Math.max(0, article.tags.length - 3)}</span> : null}
            <span>{article.word_count.toLocaleString()} 字</span>
          </span>
        </span>
      </button>
      <CardActions onEdit={onEdit} onDelete={onDelete} date={article.date} />
    </article>
  );
}

function CardActions({
  onEdit,
  onDelete,
  date,
}: {
  onEdit: (event?: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event?: MouseEvent<HTMLButtonElement>) => void;
  date: string;
}) {
  return (
    <div className="history-card-actions flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onEdit}
        className="history-card-action history-card-edit"
        aria-label={`编辑 ${date} 的记录`}
      >
        <PenLine size={13} aria-hidden="true" /> 编辑
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="shell-icon"
            aria-label={`更多操作：${date}`}
          >
            <MoreHorizontal size={17} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onEdit()}><PenLine size={14}/>编辑记录</DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => onDelete()}
            className="text-[var(--ui-danger-text)]"
          >
            <Trash2 size={14} />
            移入回收站
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function DeletedRecordCard({
  article,
  onRestore,
}: {
  article: ArticleSummary;
  onRestore: () => void;
}) {
  return (
    <div
      className="history-trash-card flex min-w-0 items-start justify-between gap-3"
    >
      <div className="min-w-0">
        <div className="history-trash-meta flex flex-wrap items-center gap-2">
          <span className="history-trash-status">
            <Trash2 size={12} aria-hidden="true" /> 已移入回收站
          </span>
          <time className="history-card-date" dateTime={article.date}>
            {formatShortDate(article.date)}
          </time>
        </div>
        <h3 className="history-trash-title break-words">
          {article.title || "(无标题)"}
        </h3>
        <p className="history-trash-preview line-clamp-2 break-words">
          {cleanPreview(article.preview) || "暂无正文摘要"}
        </p>
      </div>
      <button
        type="button"
        onClick={onRestore}
        className="history-restore-button shrink-0"
        aria-label={`恢复 ${article.date} 的记录`}
      >
        <RotateCcw size={13} /> 恢复
      </button>
    </div>
  );
}

function cleanPreview(value: string): string {
  return value
    .replace(/```[\s\S]*?```/g, " 代码片段 ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function groupArticlesByTime(articles: ArticleSummary[]) {
  const groups = new Map<
    string,
    { key: string; label: string; items: ArticleSummary[] }
  >();

  for (const article of [...articles].sort((a, b) =>
    b.date.localeCompare(a.date),
  )) {
    const key = article.date.slice(0, 7);
    const label = formatMonth(key);
    if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    groups.get(key)!.items.push(article);
  }
  return [...groups.values()];
}

function formatDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatShortDate(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${year}.${month}.${day}` : value;
}

function isValidMonth(value?: string): value is string {
  return !!value && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value);
}

function monthKey(month: ArchiveMonth): string {
  return `${month.year}-${String(month.month).padStart(2, "0")}`;
}

function formatMonth(value: string): string {
  if (!isValidMonth(value)) return value;
  const [year, month] = value.split("-").map(Number);
  return `${year} 年 ${month} 月`;
}

function isHistoryView(value: string): value is HistoryView {
  return value === "timeline" || value === "month" || value === "trash";
}

function JournalCalendar({ month, today, rows, onChoose, onWrite, onShift, onTag, active, loading }: {
  month: string;
  today: string;
  rows: ArticleSummary[];
  onChoose: (article: ArticleSummary) => void;
  onWrite: (date: string) => void;
  onShift?: (month: string) => void;
  onTag?: (tag?: string) => void;
  active?: string;
  loading?: boolean;
}) {
  const [year, number] = month.split("-").map(Number);
  const offset = (new Date(year, number - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, number, 0).getDate();
  const index = new Map(rows.map(row => [row.date, row]));
  const tags = new Map<string, number>();
  for (const row of rows) {
    for (const tag of row.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  }
  const shift = (n: number) => onShift?.(formatDate(new Date(year, number - 1 + n, 1)).slice(0, 7));
  return (
    <div className="jr-calendar" aria-label="记录日历" aria-busy={loading}>
      <header>
        <h2>{formatMonth(month)}</h2>
        {onShift && <>
          {month !== today.slice(0, 7) && <button onClick={() => onShift(today.slice(0, 7))}>本月</button>}
          <IconButton variant="ghost" label="上个月" onClick={() => shift(-1)}><ChevronLeft size={16} /></IconButton>
          <IconButton variant="ghost" label="下个月" onClick={() => shift(1)}><ChevronRight size={16} /></IconButton>
        </>}
      </header>
      <div className="jr-days">
        {Array.from("一二三四五六日", day => <span key={day}>{day}</span>)}
        {Array.from({ length: days }, (_, i) => {
          const date = month + "-" + String(i + 1).padStart(2, "0");
          const article = index.get(date);
          return <button key={date} style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
            aria-current={date === today ? "date" : undefined} data-written={!!article}
            title={article?.title || (date > today ? date : "补写记录")}
            disabled={loading || (!article && date > today)}
            aria-label={article ? `阅读 ${date} ${article.title}` : date > today ? date : `补写 ${date}`}
            onClick={() => article ? onChoose(article) : onWrite(date)}>{i + 1}</button>;
        })}
      </div>
      <p>{loading ? "读取中…" : `记录 ${rows.length} 天 · ${rows.reduce((sum, a) => sum + a.word_count, 0).toLocaleString()} 字`}</p>
      {onTag && tags.size > 0 && <section className="jr-topics">
        <h2>当月标签</h2>
        {[...tags].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([tag, count]) =>
          <button key={tag} aria-pressed={tag === active} onClick={() => onTag(tag === active ? undefined : tag)}>
            <span>#</span>{tag}<small>{count}</small>
          </button>)}
      </section>}
    </div>
  );
}
