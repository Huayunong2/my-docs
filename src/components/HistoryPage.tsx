import { VersionList } from "./RecordVersions";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWideLayout } from "../lib/useWideLayout";
import { loadMarkdown } from "./workspace/DeferredMarkdown";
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
import { useMobileLayout } from "../lib/useMobileLayout";
import { useReadingScroll } from "../lib/useReadingScroll";
import { articleDetailQuery, invalidateArticleQueries } from "../lib/articleQueries";
import { offerArticleUndo } from "../lib/articleUndo";
import ArticleDetail from "./ArticleDetail";
import { InlineError, useConfirmDialog } from "./ui/Feedback";
import DatePickerPopover from "./ui/date-picker";
import {
  Select,
  SelectContent,
  SelectField,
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

export default function HistoryPage({
  onEditDate,
  initialView = "timeline",
  initialMonth,
  onViewChange,
  onMonthChange,
  activeTag = "",
  onWikiLink,
}: HistoryPageProps) {
  const view = initialView;
  const [changingId, setChangingId] = useState<string | null>(null);
  const [jumpDate, setJumpDate] = useState(() => formatDate(new Date()));
  const [dateLookupLoading, setDateLookupLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const openRecord = useRef(selectedId);
  useLayoutEffect(() => { openRecord.current = selectedId; }, [selectedId]);
  const [focused, setFocused] = useState(false);
  const focusTrigger = useRef<HTMLElement | null>(null);
  const focusScrollTop = useRef(0);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const wide = useWideLayout();
  const client = useQueryClient();
  const mobile = useMobileLayout();
  const lookup = useRef<AbortController | null>(null);
  const today = formatDate(new Date());
  const server = api.getServerUrl();
  const versions = useQuery({
    queryKey: ["articleVersions", api.getServerUrl()],
    queryFn: ({signal}) => api.listArticleVersions({signal}),
    enabled: view === "trash", retry: false,
  });
  const showVersions = view === "trash" && !!versions.data?.length;
  const list = useInfiniteQuery({
    queryKey: ["journalList", server, view],
    queryFn: ({ pageParam, signal }) => view === "trash"
      ? api.listArticleTrash(pageParam, PAGE_SIZE, { signal })
      : api.listArticles(pageParam, PAGE_SIZE, { signal }),
    enabled: view !== "month",
    initialPageParam: 1,
    getNextPageParam: (last, _pages, page) => last.has_more ? page + 1 : undefined,
    staleTime: 30_000,
  });
  const timeline = useMemo(() => {
    const rows = new Map<string, ArticleSummary>();
    // A record may move across the page boundary when another client saves.
    for (const page of list.data?.pages ?? []) {
      for (const article of page.items) rows.set(article.id, article);
    }
    return [...rows.values()];
  }, [list.data]);
  const archive = useQuery({
    queryKey: ["archiveMonths", server],
    queryFn: ({signal}) => api.getArchiveMonths({signal}),
    enabled: view === "month",
    staleTime: 30_000,
  });
  const months = archive.data ?? [];
  const selectedMonth = isValidMonth(initialMonth) && (!archive.data || months.some(m => monthKey(m) === initialMonth))
    ? initialMonth : months.length ? monthKey(months[0]) : "";
  const [browseMonth, setBrowseMonth] = useState("");
  const calendarMonth = view === "month" ? selectedMonth
    : browseMonth || timeline[0]?.date.slice(0, 7) || (list.isSuccess ? today.slice(0, 7) : "");
  const monthQuery = useQuery({
    queryKey: ["journalMonth", server, calendarMonth],
    queryFn: ({ signal }) => api.getArticlesByMonth(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5)), { signal }),
    enabled: !!calendarMonth && (view === "month" || (wide && view === "timeline" && !selectedId)),
    staleTime: 30_000,
  });
  const calendarRows = monthQuery.data ?? [];
  const articles = view === "month" ? calendarRows : timeline;
  const total = view === "month" ? articles.length : list.data?.pages.at(-1)?.total ?? 0;
  const loading = view === "month" ? archive.isPending || (!!selectedMonth && monthQuery.isPending) : list.isPending;
  const failed = view === "month" ? archive.error || (selectedMonth && monthQuery.error) : list.error;
  const error = failed ? api.getErrorMessage(failed) : "";
  const hasMore = view !== "month" && list.hasNextPage;
  const scroll = useReadingScroll(
    view === "month" ? [view, selectedMonth, activeTag].join(":") : view,
    "journal:" + server, !loading, mobile,
  );
  const { rememberSelection, selected, ref: listRef } = scroll;
  useEffect(() => {
    if (!selected || loading || document.activeElement !== document.body) return;
    listRef.current?.querySelector<HTMLButtonElement>(`[data-article-id="${CSS.escape(selected)}"]`)?.focus({ preventScroll: true });
  }, [selected, loading, listRef]);

  const detailQuery = useQuery(articleDetailQuery(selectedId));
  const detail = detailQuery.data;
  const detailStatus = detailQuery.isPending ? "loading" : detailQuery.isError ? "error" : "ready";
  const detailError = detailQuery.isError ? api.getErrorMessage(detailQuery.error) : "";
  const retryDetail = () => void detailQuery.refetch();
  const mobileDetailOpen = !!selectedId && !wide;
  const groupedArticles = useMemo(() => groupArticlesByTime(
    view === "month" && activeTag ? articles.filter(a => a.tags.includes(activeTag)) : articles,
  ), [articles, view, activeTag]);
  const refreshArticles = useCallback(() => {
    void invalidateArticleQueries(client);
  }, [client]);

  const closeDetail = useCallback(() => {
    setFocused(false);
    setSelectedId(null);
    if (wide && detailTriggerRef.current?.isConnected) {
      detailTriggerRef.current.focus({ preventScroll: true });
    }
  }, [wide]);

  useEffect(() => {
    setDateLookupLoading(false);
    setSelectedId(null);
    setFocused(false);
    return () => lookup.current?.abort();
  }, [view, initialMonth, activeTag]);

  const openDetail = (id: string, trigger?: HTMLElement, loaded?: Article) => {
    lookup.current?.abort();
    void loadMarkdown().catch(() => { /* The reader falls back to plain text. */ });
    setDateLookupLoading(false);
    detailTriggerRef.current = trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    if (loaded) client.setQueryData(articleDetailQuery(id).queryKey, loaded);
    rememberSelection(id);
    setSelectedId(id);
  };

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

  const handleEdit = (date: string, event?: MouseEvent<HTMLElement>) => {
    event?.stopPropagation();
    const row = articles.find(article => article.date === date);
    if (row) rememberSelection(row.id);
    onEditDate(date, historyReturnTo());
  };

  const handleDelete = async (article: Article | ArticleSummary, event?: MouseEvent<HTMLElement>) => {
    event?.stopPropagation();
    if (changingId) return;
    const confirmed = await confirm({
      title: "移入记录回收站",
      message: `确定要把 ${article.date} 的记录移入回收站吗？正文和空间关系会保留，可随时恢复。`,
      confirmText: "移入回收站",
      danger: true,
    });
    if (!confirmed) return;
    setChangingId(article.id);
    try {
      await api.deleteArticle(article.id);
      if (openRecord.current === article.id) closeDetail();
      offerArticleUndo({ id: article.id, date: article.date }, refreshArticles);
      await invalidateArticleQueries(client, { removedId: article.id });
    } catch (deleteError) {
      toast.error(api.getErrorMessage(deleteError));
    } finally {
      setChangingId(null);
    }
  };

  const handleRestore = async (article: ArticleSummary) => {
    if (changingId) return;
    setChangingId(article.id);
    try {
      await api.restoreArticle(article.id);
      toast.success(`已恢复 ${article.date} 的记录`, { duration: 2600 });
      await invalidateArticleQueries(client);
    } catch (restoreError) {
      toast.error(api.getErrorMessage(restoreError));
    } finally {
      setChangingId(null);
    }
  };

  const locateDate = async (date: string) => {
    lookup.current?.abort();
    setJumpDate(date);
    const loadedArticle = articles.find(article => article.date === date);
    if (loadedArticle) {
      openDetail(loadedArticle.id);
      return;
    }
    const controller = new AbortController();
    lookup.current = controller;
    setDateLookupLoading(true);
    try {
      const article = await api.getTodayArticle(date, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (article) openDetail(article.id, undefined, article);
      else {
        toast.info(`${date} 还没有记录`, {
          duration: 5000,
          action: { label: "去记录", onClick: () => handleEdit(date) },
        });
      }
    } catch (lookupError) {
      if (!controller.signal.aborted) toast.error(`查找 ${date} 失败：${api.getErrorMessage(lookupError)}`, { duration: 3600 });
    } finally {
      if (!controller.signal.aborted) setDateLookupLoading(false);
    }
  };

  const handleViewChange = (nextView: string) => {
    if (isHistoryView(nextView)) onViewChange?.(nextView);
  };

  const handleMonthChange = (month: string) => {
    if (isValidMonth(month)) onMonthChange?.(month);
  };

  const retryList = () => {
    if (view === "month") {
      if (archive.isError) void archive.refetch();
      if (selectedMonth && monthQuery.isError) void monthQuery.refetch();
    } else if (list.isFetchNextPageError) void list.fetchNextPage();
    else void list.refetch();
  };

  const startToday = useCallback(() => {
    onEditDate(formatDate(new Date()), historyReturnTo());
  }, [historyReturnTo, onEditDate]);

  useEffect(() => {
    if (!wide) setFocused(false);
  }, [wide]);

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
            <TabsTrigger value="timeline" aria-controls="journal-results"><List size={16} />时间线</TabsTrigger>
            <TabsTrigger value="month" aria-controls="journal-results"><CalendarRange size={16} />按月份</TabsTrigger>
            <TabsTrigger value="trash" aria-controls="journal-results"><Trash2 size={16} />回收站</TabsTrigger>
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
        <section className="jr-list" id="journal-results" role="tabpanel" aria-label="每日记录列表" ref={scroll.attach} onScroll={scroll.onScroll} aria-busy={loading}>
          {!wide && view === "month" && !!selectedMonth && !loading && !monthQuery.isError && (
            <JournalCalendar month={selectedMonth} rows={articles} today={today}
              compact active={activeTag}
              onTag={tag => onMonthChange?.(selectedMonth, tag)}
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
                  retrying={view === "month" ? archive.isFetching || monthQuery.isFetching : list.isFetching}
                />
              </div>
            )}

            {showVersions && <VersionList items={versions.data!}/>}
            {view === "trash" && versions.isError && !(versions.error instanceof api.ApiError && versions.error.status === 404) &&
              <InlineError message="无法读取历史版本" onRetry={()=>void versions.refetch()}/>}
            {groupedArticles.map(group => (
              <section key={group.key} className="jr-group">
                <header>
                  <h2>{group.label}</h2>
                  {group.key === groupedArticles[0]?.key && (
                    <span>{view === "timeline" ? `全部 ${total} 条` :
                      view === "month" ? `${group.items.length} 天 · ${group.items.reduce((sum, a) => sum + a.word_count, 0).toLocaleString()} 字` : ""}
                    </span>
                  )}
                  {view === "timeline" && (
                    <button type="button" className="jr-show-month"
                      aria-label={`按月份查看 ${group.label}`} onClick={() => handleMonthChange(group.key)}>
                      查看整月<ChevronRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </header>
                {group.items.map(article => view === "trash" ?
                  <DeletedRecordCard key={article.id} article={article} disabled={!!changingId} restoring={changingId === article.id} onRestore={() => void handleRestore(article)} /> :
                  <HistoryCard key={article.id} article={article} selected={(selectedId || selected) === article.id}
                    deletingId={changingId}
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

            {!loading && !error && !showVersions && articles.length === 0 && (
              <HistoryEmptyState view={view} onWrite={startToday} />
            )}

            {hasMore && !list.isFetchNextPageError && (
              <button
                type="button"
                onClick={() => void list.fetchNextPage()}
                disabled={list.isFetching}
                className="history-load-more"
              >
                {list.isFetchingNextPage
                  ? "加载中…"
                  : total > articles.length ? `加载更多（还剩 ${total - articles.length} 条）` : "加载更多"}
              </button>
            )}
        </section>
        {wide && !selectedId && view !== "trash" && !!calendarMonth && !(view === "month" && monthQuery.isError) && (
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
                  deletingId={changingId}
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
                      deletingId={changingId}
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
  deletingId,
  today,
  selected,
  onOpen,
  onEdit,
  onDelete,
}: {
  article: ArticleSummary;
  deletingId: string | null;
  selected: boolean;
  today: string;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  onEdit: (event?: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event?: MouseEvent<HTMLButtonElement>) => void;
}) {
  const date = new Date(article.date + "T12:00:00");
  const preview = useMemo(() => cleanPreview(article.preview), [article.preview]);
  const spaces = article.spaces ?? [];
  const yesterday = new Date(today + "T12:00:00");
  yesterday.setDate(yesterday.getDate() - 1);
  const relative = article.date === today ? "今天" : article.date === formatDate(yesterday) ? "昨天" : "";
  return (
    <article className="jr-entry" aria-busy={deletingId === article.id} data-selected={selected} data-today={article.date === today}>
      <button type="button" onClick={onOpen} disabled={deletingId === article.id} data-article-id={article.id} aria-label={`打开 ${article.date} ${article.title || "无标题"} 详情`} className="jr-open">
        <time dateTime={article.date}><b>{article.date.slice(-2)}</b>{relative || "周" + "日一二三四五六"[date.getDay()]}</time>
        <span className="jr-copy">
          <strong>{article.title || "无标题"} {article.mood && <span>{article.mood}</span>}</strong>
          <span className="jr-summary">{preview || "暂无正文摘要"}</span>
          <span className="jr-meta">
            {spaces.slice(0, 2).map(s => <span key={s}><Folder size={13} />{s}</span>)}
            {article.tags.slice(0, 3).map(t => <span key={t}>#{t}</span>)}
            {spaces.length > 2 || article.tags.length > 3
              ? <span>+{Math.max(0, spaces.length - 2) + Math.max(0, article.tags.length - 3)}</span> : null}
            <span>{article.word_count.toLocaleString()} 字</span>
          </span>
        </span>
      </button>
      {deletingId === article.id ? <span role="status" className="text-xs text-[var(--ui-text-muted)]">正在移入…</span>
        : <CardActions onEdit={onEdit} onDelete={onDelete} deleteDisabled={!!deletingId} date={article.date} />}
    </article>
  );
}

function CardActions({
  onEdit,
  onDelete,
  deleteDisabled,
  date,
}: {
  onEdit: (event?: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (event?: MouseEvent<HTMLButtonElement>) => void;
  date: string;
  deleteDisabled: boolean;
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
            disabled={deleteDisabled}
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
  onRestore, disabled, restoring,
}: {
  article: ArticleSummary;
  disabled: boolean;
  restoring: boolean;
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
        disabled={disabled} aria-busy={restoring}
        className="history-restore-button shrink-0"
        aria-label={`恢复 ${article.date} 的记录`}
      >
        <RotateCcw size={13} /> {restoring ? "恢复中…" : "恢复"}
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

function JournalCalendar({ month, today, rows, onChoose, onWrite, onShift, onTag, active, loading, compact }: {
  month: string;
  today: string;
  rows: ArticleSummary[];
  onChoose: (article: ArticleSummary) => void;
  onWrite: (date: string) => void;
  onShift?: (month: string) => void;
  onTag?: (tag?: string) => void;
  active?: string;
  loading?: boolean;
  compact?: boolean;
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
  const orderedTags = [...tags].sort((a, b) => b[1] - a[1]);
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
      {onTag && tags.size > 0 && !compact && <section className="jr-topics">
        <h2>当月标签</h2>
        {orderedTags.slice(0, 7).map(([tag, count]) =>
          <button key={tag} aria-pressed={tag === active} onClick={() => onTag(tag === active ? undefined : tag)}>
            <span>#</span>{tag}<small>{count}</small>
          </button>)}
      </section>}
      {onTag && tags.size > 0 && (compact || tags.size > 7) && (
        <SelectField aria-label="按当月标签筛选" className="jr-tag-filter"
          value={active && tags.has(active) ? active : ""} onValueChange={tag => onTag(tag || undefined)}>
          <SelectItem value="">全部标签（{tags.size}）</SelectItem>
          {orderedTags.map(([tag, count]) => <SelectItem key={tag} value={tag}>#{tag} · {count} 天</SelectItem>)}
        </SelectField>
      )}
    </div>
  );
}
