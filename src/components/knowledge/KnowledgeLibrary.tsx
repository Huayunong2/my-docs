import { useMobileLayout } from "../../lib/useMobileLayout";
import ReadingActions from "../workspace/ReadingActions";
import { Button, IconButton } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/reading-surface";
import { getServerUrl } from "../../lib/api";
import { useReadingScroll } from "../../lib/useReadingScroll";
import { useWideLayout } from "../../lib/useWideLayout";
import ResponsiveSplit, { preloadSplit } from "../workspace/ResponsiveSplit";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { WallpaperSurface } from "../workspace/WallpaperSurface";
import {
  ArrowUpRight,
  BookOpen,
  Boxes,
  Check,
  ChevronLeft,
  Layers3,
  ChevronRight,
  Code2,
  FileText,
  Folder,
  FolderCog,
  Hash,
  LayoutGrid,
  List,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
  ListChecks,
} from "lucide-react";
import type {
  KnowledgeCard,
  KnowledgeCardStatus,
  KnowledgeCardSort,
  KnowledgeProject,
  KnowledgeTagCount,
} from "../../lib/api";
import { cardStatusLabels, cardTypeLabels } from "../../lib/cardLabels";
import {
  knowledgeDate,
  knowledgeExcerpt,
  isKnowledgeShortcut,
} from "../../lib/knowledgePresentation";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  Select,
  SelectField,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";

preloadSplit();

export interface LibraryFilter {
  label: string;
  onRemove: () => void;
}
interface Props {
  cards: KnowledgeCard[];
  spaces: KnowledgeProject[];
  tags: KnowledgeTagCount[];
  total: number;
  loading: boolean;
  error: boolean;
  status: "all" | KnowledgeCardStatus;
  project: string;
  tag: string;
  query: string;
  sort: KnowledgeCardSort;
  density: "comfortable" | "compact";
  selectedIds: string[];
  activeId: string | null;
  filters: LibraryFilter[];
  page: number;
  pageCount: number;
  detailVisible: boolean;
  editing: boolean;
  focused: boolean;
  detail: ReactNode;
  batchBar: ReactNode;
  spaceOverview: ReactNode;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: { label: string; onClick: () => void } | null;
  onStatus: (status: "all" | KnowledgeCardStatus) => void;
  onProject: (name: string) => void;
  onTag: (tag: string) => void;
  onQuery: (query: string) => void;
  onSearch: () => void;
  onClearSearch: () => void;
  onFilters: () => void;
  onReset: () => void;
  onSort: (sort: string) => void;
  onDensity: (density: "comfortable" | "compact") => void;
  onSelect: (id: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onInvert: () => void;
  onOpen: (card: KnowledgeCard) => void;
  onCardStatus: (card: KnowledgeCard) => void;
  onDelete: (card: KnowledgeCard) => void;
  onPage: (page: number) => void;
  onNew: () => void;
  onManageSpaces: () => void;
  cardSearch: Record<string, unknown>;
  busy: boolean;
}
const statuses = ["all", "draft", "confirmed", "outdated"] as const;
const sortLabels = {
  updated: "最近更新",
  created: "最近创建",
  usage: "打开最多",
  review: "优先复习",
} as const;

export default function KnowledgeLibrary(p: Props) {
  const wide = useWideLayout();
  const mobile = useMobileLayout();
  const split = wide && p.detailVisible && !p.focused && !p.editing;
  const [managing, setManaging] = useState(false);
  const selecting = managing || p.selectedIds.length > 0;
  const searchRef = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectionButton = useRef<HTMLButtonElement>(null);
  const moveSelectionFocus = useRef(false);
  const changeSelectionMode = (enabled: boolean) => {
    moveSelectionFocus.current = true;
    setManaging(enabled);
  };
  useEffect(() => {
    if (!moveSelectionFocus.current) return;
    moveSelectionFocus.current = false;
    (selecting ? selectAllRef.current : selectionButton.current)?.focus({ preventScroll: true });
  }, [selecting]);
  const browseScope = `knowledge-library:${getServerUrl()}`;
  const scroll = useReadingScroll(
    JSON.stringify([p.page, p.project, p.status, p.tag, p.sort, p.cardSearch.q, p.cardSearch.type, p.cardSearch.usage, p.cardSearch.quality]),
    p.detailVisible ? undefined : browseScope,
    !p.loading,
    mobile && !p.detailVisible,
  );
  const activeId = p.detailVisible ? p.activeId : scroll.selected;
  const open = (card: KnowledgeCard) => {
    scroll.rememberSelection(card.id, browseScope);
    p.onOpen(card);
  };
  const scrollRef = scroll.ref;
  useEffect(() => {
    if (p.detailVisible || p.loading || !scroll.selected || document.activeElement !== document.body) return;
    scrollRef.current?.querySelector<HTMLAnchorElement>(`[data-card-id="${CSS.escape(scroll.selected)}"]`)?.focus({ preventScroll: true });
  }, [p.detailVisible, p.loading, scroll.selected, scrollRef]);
  const [spaceQuery, setSpaceQuery] = useState("");
  const visibleSpaces = useMemo(
    () =>
      p.spaces.filter((space) =>
        space.name
          .toLocaleLowerCase()
          .includes(spaceQuery.trim().toLocaleLowerCase()),
      ),
    [p.spaces, spaceQuery],
  );
  const allSelected =
    p.cards.length > 0 &&
    p.cards.every((card) => p.selectedIds.includes(card.id));
  const someSelected = p.cards.some((card) => p.selectedIds.includes(card.id));
  useEffect(() => {
    if (selectAllRef.current)
      selectAllRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected, selecting]);
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (
        !isKnowledgeShortcut(event) ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        ) ||
        p.detailVisible
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key.toLowerCase() === "n" && !event.shiftKey) {
        event.preventDefault();
        p.onNew();
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [p.detailVisible, p.onNew]);

  const resultTitle = p.project || (p.cardSearch.q ? "搜索结果" : "全部知识");
  const library = (
    <WallpaperSurface as="section" target="knowledge.library" className="kl-library" data-managing={selecting} aria-label="知识浏览">
      <div className="kl-library-top">
        <form
          noValidate
          className="kl-search-line"
          onSubmit={(event) => {
            event.preventDefault();
            if (!composing.current) p.onSearch();
          }}
        >
          <div className="kl-search">
            <Search size={17} />
            <Input
              ref={searchRef}
              type="search"
              value={p.query}
              onChange={(event) => p.onQuery(event.target.value)}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={() => {
                composing.current = false;
              }}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  (event.nativeEvent.isComposing || event.keyCode === 229)
                )
                  event.preventDefault();
              }}
              aria-label="搜索知识条目"
              placeholder={mobile ? "搜索知识条目" : "搜索标题、正文或来源"}
            />
            {p.query ? (
              <IconButton variant="ghost" className="kl-search-clear" onClick={() => {
                p.onClearSearch();
                searchRef.current?.focus();
              }} label="清除搜索">
                <X size={16} />
              </IconButton>
            ) : <kbd>/</kbd>}
            <Button variant="ghost" className="kl-search-submit" type="submit" aria-label="执行搜索">
              <span>搜索</span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </Button>
          </div>
          <Button className="kl-filter-button" onClick={p.onFilters} aria-label="打开搜索与筛选">
            <SlidersHorizontal size={17} />
            <span>筛选</span>
            {p.filters.length > 0 && <b>{p.filters.length}</b>}
          </Button>
        </form>
        <div className="kl-viewbar">
          {mobile || split ? (
            <SelectField aria-label="知识状态" value={p.status} onValueChange={(value) => p.onStatus(value as Props["status"])} className="kl-mobile-status">
              {statuses.map((status) => (
                <SelectItem key={status} value={status}>{status === "all" ? "全部状态" : cardStatusLabels[status]}</SelectItem>
              ))}
            </SelectField>
          ) : (
            <Tabs value={p.status} onValueChange={(value) => p.onStatus(value as Props["status"])} className="kl-status-tabs">
              <TabsList aria-label="知识状态">
                {statuses.map((status) => (
                  <TabsTrigger key={status} value={status}>
                    {status === "all" ? "全部" : cardStatusLabels[status]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          {mobile && (
            <SelectField aria-label="选择空间" value={p.project} onValueChange={p.onProject} className="kl-mobile-space">
              <SelectItem value="">全部空间</SelectItem>
              {p.project && !p.spaces.some((space) => space.name === p.project) && <SelectItem value={p.project}>{p.project}</SelectItem>}
              {p.spaces.map((space) => <SelectItem key={space.name} value={space.name}>{space.name}</SelectItem>)}
            </SelectField>
          )}
          {!split && (
            <ReadingActions label="知识排序与显示" triggerText="视图">
              <div className="kl-display-tools">
                <Select value={p.sort} onValueChange={p.onSort}>
                  <SelectTrigger aria-label="知识条目排序" className="kl-sort">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {Object.entries(sortLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="kl-layout-toggle" role="group" aria-label="知识展示方式">
                  <IconButton variant="ghost" label="卡片视图" aria-pressed={p.density === "comfortable"} onClick={() => p.onDensity("comfortable")}>
                    <LayoutGrid size={17} />
                  </IconButton>
                  <IconButton variant="ghost" label="列表视图" aria-pressed={p.density === "compact"} onClick={() => p.onDensity("compact")}>
                    <List size={18} />
                  </IconButton>
                </div>
              </div>
            </ReadingActions>
          )}
          {split && (
            <SelectField aria-label="知识条目排序" value={p.sort} onValueChange={p.onSort} className="kl-sort">
              {Object.entries(sortLabels).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectField>
          )}
        </div>
        {p.filters.length > 0 && (
          <div className="kl-active-filters" aria-label="已应用的筛选条件">
            {p.filters.map((filter) => (
              <button key={filter.label} onClick={filter.onRemove}>
                {filter.label}
                <X size={12} />
              </button>
            ))}
            <button className="kl-clear-filters" onClick={p.onReset}>
              清除全部
            </button>
          </div>
        )}
        <div className="kl-collection-heading">
          <div>
            <h2 title={resultTitle}>{resultTitle}</h2>
            <span className="kl-result-count" aria-live="polite">
              {p.loading ? "读取中…" : p.error ? p.cards.length > 0 && `上次读取 · ${p.total} 项` : `${p.total} 项`}
            </span>
          </div>
          {p.cards.length > 0 && !selecting && (
            <Button ref={selectionButton} variant="ghost" className="kl-start-selection" onClick={() => changeSelectionMode(true)}>
              <ListChecks size={17} />
              选择
            </Button>
          )}
        </div>
        {selecting && (
          <div className="kl-selection-line">
            <label>
              <Checkbox
                ref={selectAllRef}
                checked={allSelected}
                disabled={!p.cards.length}
                onChange={p.onSelectAll}
                aria-label="选择当前页全部知识条目"
              />
              选择本页
            </label>
            {p.selectedIds.length > 0 && <Button variant="ghost" onClick={p.onInvert}>反选</Button>}
            <Button variant="ghost" className="kl-end-selection" onClick={() => {
              p.onClearSelection();
              changeSelectionMode(false);
            }}>结束选择</Button>
          </div>
        )}
        {p.batchBar}
      </div>
      <div
        ref={scroll.attach} onScroll={scroll.onScroll}
        className="kl-library-scroll"
        aria-busy={p.loading}
      >
        {p.spaceOverview}
        {p.loading && p.cards.length === 0 ? (
          <div
            className="kl-collection"
            data-layout={split ? "compact" : p.density}
            aria-label="正在加载知识条目"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="kl-card kl-skeleton">
                <div className="ui-skeleton" />
                <div className="ui-skeleton" />
                <div className="ui-skeleton" />
              </div>
            ))}
          </div>
        ) : p.cards.length === 0 ? (
          <div className="kl-empty">
            <div className="kl-empty-symbol">
              <BookOpen size={32} strokeWidth={1.4} />
            </div>
            <h3>{p.error ? "暂时无法读取知识库" : p.emptyTitle}</h3>
            <p>
              {p.error
                ? "请检查页面上方的连接提示并重试，已有内容不会丢失。"
                : p.emptyDescription}
            </p>
            {!p.error && p.emptyAction && (
              <button
                className="ui-button-primary"
                onClick={p.emptyAction.onClick}
              >
                {p.emptyAction.label}
                <ArrowUpRight size={15} />
              </button>
            )}
          </div>
        ) : (
          <div
            className="kl-collection"
            data-layout={split ? "compact" : p.density}
            data-loading={p.loading}
          >
            {p.cards.map((card) => (
              <article
                className="kl-card"
                key={card.id}
                data-selected={p.selectedIds.includes(card.id)}
                data-active={activeId === card.id}
              >
                <label className="kl-card-check">
                  <Checkbox
                    type="checkbox"
                    checked={p.selectedIds.includes(card.id)}
                    onChange={() => p.onSelect(card.id)}
                    aria-label={`${p.selectedIds.includes(card.id) ? "取消选择" : "选择"}：${card.title}`}
                  />
                </label>
                <Link
                  to="/knowledge/$cardId"
                  params={{ cardId: card.id }}
                  search={{ ...p.cardSearch, view: "detail" } as never}
                  className="kl-card-link"
                  data-card-id={card.id}
                  onClick={(event) => {
                    if (
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey ||
                      event.defaultPrevented
                    )
                      return;
                    event.preventDefault();
                    open(card);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp")
                      return;
                    event.preventDefault();
                    const links = Array.from(
                      scrollRef.current?.querySelectorAll<HTMLAnchorElement>(
                        ".kl-card-link",
                      ) || [],
                    );
                    const index = links.indexOf(event.currentTarget);
                    links[
                      index + (event.key === "ArrowDown" ? 1 : -1)
                    ]?.focus();
                  }}
                  aria-label={`阅读：${card.title}`}
                  aria-current={p.detailVisible && activeId === card.id ? "page" : undefined}
                >
                  <div className="kl-card-top">
                    <span className="kl-type" data-type={card.card_type}>
                      <span className="kl-entry-icon" aria-hidden="true">
                        {card.card_type === "snippet" ? <Code2 size={17} /> : <FileText size={17} />}
                      </span>
                      {cardTypeLabels[card.card_type]}
                    </span>
                    <span className="kl-status" data-status={card.status}>
                      <i aria-hidden="true" />
                      {cardStatusLabels[card.status]}
                    </span>
                  </div>
                  <h3>{card.title}</h3>
                  <p className="kl-card-preview">
                    {knowledgeExcerpt(card.content) || "暂无正文"}
                  </p>
                  <div className="kl-card-meta">
                    <span className="kl-card-space" title={card.projects?.join("、")}>
                      <Folder size={13} aria-hidden="true" />
                      <span>{card.projects?.[0] || "未归入空间"}</span>
                      {card.projects && card.projects.length > 1 && <small>+{card.projects.length - 1}</small>}
                    </span>
                    {card.tags.length > 0 && (
                      <div className="kl-card-tags" title={card.tags.join("、")}>
                        <span>#{card.tags[0]}</span>
                        {card.tags.length > 1 && <small>+{card.tags.length - 1}</small>}
                      </div>
                    )}
                    <time dateTime={card.updated_at} title={`更新于 ${knowledgeDate(card.updated_at)}`}>
                      {knowledgeDate(card.updated_at)}
                    </time>
                  </div>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <IconButton
                      className="kl-card-menu"
                      variant="ghost"
                      label={`知识条目操作：${card.title}`}
                      disabled={p.busy}
                    >
                      <MoreHorizontal size={18} />
                    </IconButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>知识条目</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => open(card)}>
                      <BookOpen size={14} />
                      打开阅读
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { setManaging(true); p.onSelect(card.id); }}>批量选择</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => p.onCardStatus(card)}>
                      <Check size={14} />
                      {card.status === "draft"
                        ? "确认沉淀"
                        : card.status === "outdated"
                          ? "恢复为已确认"
                          : "标记为过时"}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => p.onDelete(card)}
                      className="text-[var(--ui-danger-text)]"
                    >
                      <Trash2 size={14} />
                      移入回收站
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </article>
            ))}
          </div>
        )}
      </div>
      {p.total>0&&p.pageCount>1&&<footer className="kl-pagination">
        <span>{`第 ${p.page} / ${p.pageCount} 页`}</span>
        <div>
          <button
            className="kl-icon"
            aria-label="上一页"
            disabled={p.page <= 1 || p.loading}
            onClick={() => p.onPage(p.page - 1)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="kl-icon"
            aria-label="下一页"
            disabled={p.page >= p.pageCount || p.loading}
            onClick={() => p.onPage(p.page + 1)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </footer>}
    </WallpaperSurface>
  );

  return (
    <div
      className="kl-workspace"
      data-detail={p.detailVisible}
      data-focused={p.focused}
      data-split={split}
    >
      <aside className="kl-nav" aria-label="知识导航">
        <Button
          variant="ghost"
          className="kl-nav-item kl-nav-home"
          data-active={!p.project && p.status === "all" && p.filters.length === 0}
          onClick={p.onReset}
        >
          <Layers3 size={18} />
          <span>全部知识</span>
        </Button>
        <div className="kl-nav-section kl-nav-spaces">
          <div className="kl-section-line">
            <span className="kl-eyebrow">
              空间
            </span>
            <button
              className="kl-icon"
              onClick={p.onManageSpaces}
              aria-label="管理空间"
              title="管理空间"
            >
              <FolderCog size={15} />
            </button>
          </div>
          {p.spaces.length > 6 && (
            <label className="kl-space-search">
              <Search size={13} />
              <Input
                aria-label="查找空间"
                placeholder="查找空间"
                value={spaceQuery}
                onChange={(event) => setSpaceQuery(event.target.value)}
              />
            </label>
          )}
          <div className="kl-space-list">
            {visibleSpaces.map((space) => (
              <button
                key={space.name}
                className="kl-nav-item"
                data-active={p.project === space.name}
                onClick={() =>
                  p.onProject(p.project === space.name ? "" : space.name)
                }
                title={space.description || space.name}
              >
                {space.kind === "project" ? (
                  <Boxes size={16} />
                ) : (
                  <Folder size={16} />
                )}
                <span>{space.name}</span>
                <small>{space.count}</small>
              </button>
            ))}
            {p.spaces.length === 0 && (
              <button className="kl-nav-empty" onClick={p.onManageSpaces}>
                创建主题或项目空间
                <ArrowUpRight size={14} />
              </button>
            )}
            {p.spaces.length > 0 && visibleSpaces.length === 0 && (
              <p className="kl-muted-note">没有匹配的空间</p>
            )}
          </div>
        </div>
        {p.tags.length > 0 && (
          <div className="kl-nav-section">
            <div className="kl-section-line">
              <span className="kl-eyebrow">常用标签</span>
              <button className="kl-text-button" onClick={p.onFilters}>
                全部
              </button>
            </div>
            <div className="kl-nav-tags">
              {p.tags.slice(0, 8).map(({ tag }) => (
                <button
                  key={tag}
                  data-active={p.tag === tag}
                  onClick={() => p.onTag(p.tag === tag ? "" : tag)}
                >
                  <Hash size={12} />
                  <span>{tag}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="kl-nav-footer">
          <Link
            to="/knowledge/trash"
            search={{} as never}
            className="kl-nav-item"
          >
            <Trash2 size={16} />
            <span>知识回收站</span>
            <ChevronRight size={14} />
          </Link>
        </div>
      </aside>
      {split ? <ResponsiveSplit workspace="knowledge" first={library} second={p.detail}/> : <>{library}{p.detailVisible && p.detail}</>}

    </div>
  );
}
