import { useMobileLayout } from "../../lib/useMobileLayout";
import { Popover, PopoverTrigger, PopoverContent } from "../ui/popover";
import ReadingActions from "../workspace/ReadingActions";
import { Button, IconButton } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/reading-surface";
import { SpaceIcon } from "./SpaceIcon";
import { getServerUrl } from "../../lib/api";
import { useReadingScroll } from "../../lib/useReadingScroll";
import ResponsiveSplit from "../workspace/ResponsiveSplit";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronLeft,
  ArrowRight, BookOpenCheck, ChevronDown, Lightbulb, Route, Scale, Compass, Quote, BriefcaseBusiness,
  ChevronRight,
  Code2,
  FileText,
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
  KnowledgeCardQuality,
  KnowledgeCardStatus,
  KnowledgeSummary,
  KnowledgeCardLabel,
  KnowledgeCardSort,
  KnowledgeProject,
  KnowledgeTagCount,
} from "../../lib/api";
import { cardStatusLabels, cardTypeLabels } from "../../lib/cardLabels";
import {
  knowledgeDate,
  knowledgePreview,
  knowledgeMatch,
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


export interface LibraryFilter {
  label: string;
  onRemove: () => void;
}
interface Props {
  actions: ReactNode;
  counts: KnowledgeSummary | null;
  qualityOptions: Array<[KnowledgeCardQuality, string, string]>;
  onQuality: (quality: KnowledgeCardQuality | "") => void;
  spacesReady: boolean;
  lastRead?: KnowledgeCardLabel;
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
  onOpen: (card: KnowledgeCardLabel | KnowledgeCard) => void;
  onCardStatus: (card: KnowledgeCard) => void;
  onDelete: (card: KnowledgeCard) => void;
  wide: boolean;
  split: boolean;
  onPageIntent: (page: number) => void;
  onPage: (page: number) => void;
  onNew: () => void;
  onManageSpaces: (trigger: RefObject<HTMLButtonElement | null>) => void;
  cardSearch: Record<string, unknown>;
  busy: boolean;
}
const typeIcons = {
  concept: Lightbulb, method: Route, case: BriefcaseBusiness, principle: Compass,
  decision: Scale, snippet: Code2, quote: Quote, fact: FileText,
};

function TypeIcon({ type }: { type: KnowledgeCard["card_type"] }) {
  const Icon = typeIcons[type] ?? FileText;
  return <Icon size={17} />;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const match = knowledgeMatch(text, query);
  return match ? <>{match.before}<mark>{match.hit}</mark>{match.after}</> : text;
}

const statuses = ["all", "draft", "confirmed", "outdated"] as const;
const sortLabels = {
  updated: "最近更新",
  created: "最近创建",
  usage: "打开最多",
  review: "优先复习",
} as const;

export default function KnowledgeLibrary(p: Props) {
  const { wide, split } = p;
  const mobile = useMobileLayout();
  const [managing, setManaging] = useState(false);
  const selecting = managing || p.selectedIds.length > 0;
  const spaceTrigger = useRef<HTMLButtonElement>(null);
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
  const [showAllSpaces, setShowAllSpaces] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const [spaceQuery, setSpaceQuery] = useState("");
  const visibleSpaces = useMemo(() => {
    const word = spaceQuery.trim().toLocaleLowerCase();
    return word ? p.spaces.filter(space => space.name.toLocaleLowerCase().includes(word)) : p.spaces;
  }, [p.spaces, spaceQuery]);
  const largestSpace = useMemo(() => p.spaces.reduce((max, item) => Math.max(max, item.count), 1), [p.spaces]);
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
        event.isComposing || event.defaultPrevented ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        ) ||
        p.detailVisible
      )
        return;
      const shortcut = isKnowledgeShortcut(event);
      const checkbox = event.target instanceof HTMLInputElement && event.target.type === "checkbox";
      if (event.key === "Escape" && selecting && (shortcut || checkbox)) {
        event.preventDefault();
        p.onClearSelection();
        changeSelectionMode(false);
      }
      if (!shortcut) return;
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
  }, [p.detailVisible, p.onNew, selecting, p.onClearSelection]);

  const resultTitle = p.cardSearch.q ? "搜索结果" : p.project ||
    (p.status === "all" ? "全部知识" : cardStatusLabels[p.status] + "知识");
  const search = typeof p.cardSearch.q === "string" ? p.cardSearch.q : "";
  const previews = useMemo(() => p.cards.map(card => knowledgePreview(card, search)), [p.cards, search]);
  const scoped = Boolean(search || p.tag || p.cardSearch.type || p.cardSearch.usage || p.cardSearch.quality);
  const header = (
    <header className="kl-page-header">
      {!split && <h1 className="kl-page-title">
        {wide ? "知识库" : (
            <Popover open={finderOpen} onOpenChange={open => { setFinderOpen(open); setSpaceQuery(""); }}>
              <PopoverTrigger ref={spaceTrigger} className="kl-browse-spaces" aria-label="切换知识空间">
                <span>{p.project || "知识库"}</span><ChevronDown size={18}/>
              </PopoverTrigger>
              <PopoverContent align="end" className="kl-finder" aria-label="选择知识空间">
                <label className="kl-space-search">
                  <Search size={15}/>
                  <Input aria-label="查找空间" placeholder="查找空间" value={spaceQuery}
                    onChange={event => setSpaceQuery(event.target.value)}/>
                </label>
                <Button variant="ghost" onClick={() => { p.onProject(""); setFinderOpen(false); }}>全部空间</Button>
                {visibleSpaces.map(space => (
                  <Button key={space.name} variant="ghost" aria-pressed={space.name === p.project}
                    onClick={() => { p.onProject(space.name); setFinderOpen(false); }}>
                    <SpaceIcon {...space}/><span className="truncate">{space.name}</span>
                    <small className="ml-auto">{space.count}</small>
                  </Button>
                ))}
                {!visibleSpaces.length && <p className="kl-muted-note px-2">没有匹配的空间</p>}
                <Button variant="ghost" onClick={() => { setFinderOpen(false); p.onManageSpaces(spaceTrigger); }}>
                  <FolderCog size={16}/>管理空间
                </Button>
              </PopoverContent>
            </Popover>
        )}
      </h1>}
      <form
        noValidate
        className="kl-search-line"
        onSubmit={(event) => {
          event.preventDefault();
          if (!composing.current) p.onSearch();
        }}
      >
        <div className="kl-search">
          <button className="kl-search-submit" type="submit" aria-label="执行搜索"><Search size={18}/></button>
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
            placeholder={mobile || split ? "搜索知识" : "搜索标题、正文、标签或来源"}
          />
          {p.query ? (
            <IconButton variant="ghost" className="kl-search-clear" onClick={() => {
              p.onClearSearch();
              searchRef.current?.focus();
            }} label="清除搜索">
              <X size={16} />
            </IconButton>
          ) : <kbd>/</kbd>}
        </div>
        <Button className="kl-filter-button" onClick={p.onFilters} aria-label="打开搜索与筛选">
          <SlidersHorizontal size={17} />
          <span>筛选</span>
          {p.filters.length > 0 && <b>{p.filters.length}</b>}
        </Button>
      </form>
      {!split && p.actions}
    </header>
  );

  const lastRead = p.lastRead;
  const resume = lastRead && (wide || (!p.filters.length && p.status === "all" && p.page === 1)) && (
    <button className="kl-resume" onClick={() => p.onOpen(lastRead)}>
      <span><BookOpenCheck size={16}/>继续阅读</span>
      <strong>{lastRead.title}</strong>
      <ArrowRight size={18}/>
    </button>
  );

  const groups = p.qualityOptions.filter(([value]) => (p.counts?.[value] ?? 0) > 0 || p.cardSearch.quality === value);
  const rail = !p.detailVisible && wide && (
    <aside className="kl-index" aria-label="知识导航">
      {resume}
      <section>
        <div className="kl-index-title">
          <h2>知识空间</h2>
          <Button ref={spaceTrigger} size="icon" variant="ghost" aria-label="管理空间" title="管理空间"
            onClick={() => p.onManageSpaces(spaceTrigger)}><FolderCog size={17}/></Button>
        </div>
        {p.spaces.length > 6 && (
          <label className="kl-space-search">
            <Search size={15}/>
            <Input aria-label="查找空间" placeholder="查找空间" value={spaceQuery}
              onChange={event => setSpaceQuery(event.target.value)}/>
          </label>
        )}
        <div className="kl-folders">
          {visibleSpaces.slice(0, showAllSpaces || spaceQuery ? undefined : 6).map(space => (
            <button key={space.name} className="kl-folder" aria-pressed={p.project === space.name}
              title={space.description || space.name}
              onClick={() => p.onProject(p.project === space.name ? "" : space.name)}>
              <span className="kl-space-icon"><SpaceIcon {...space} size={17}/></span>
              <span className="truncate">{space.name}</span>
              <span className="kl-space-meter" aria-hidden="true">
                <span style={{ width: (space.count / largestSpace) * 100 + "%" }}/>
              </span>
              <small>{space.count}</small>
            </button>
          ))}
        </div>
        {!spaceQuery && visibleSpaces.length > 6 && (
          <Button variant="ghost" aria-expanded={showAllSpaces} onClick={() => setShowAllSpaces(v => !v)}>
            {showAllSpaces ? "收起" : `全部 ${p.spaces.length} 个空间`} <ChevronDown size={15}/>
          </Button>
        )}
        {p.spacesReady && !p.spaces.length && <Button onClick={() => p.onManageSpaces(spaceTrigger)}>创建知识空间</Button>}
        {p.spaces.length > 0 && !visibleSpaces.length && <p className="kl-muted-note">没有匹配的空间</p>}
      </section>
      {p.tags.length > 0 && <section>
        <div className="kl-index-title">
          <h2>常用标签</h2>
          <button onClick={p.onFilters}>全部 <ChevronRight size={14}/></button>
        </div>
        <div className="kl-index-tags">
          {p.tags.slice(0, 10).map(({tag, count}) => (
            <button key={tag} title={tag + " · " + count + " 项"} aria-pressed={p.tag === tag} onClick={() => p.onTag(p.tag === tag ? "" : tag)}>
              <Hash size={12}/><span className="truncate">{tag}</span>
            </button>
          ))}
        </div>
      </section>}
      {p.counts && groups.length > 0 && (
        <section className="kl-quality">
          <div className="kl-index-title"><h2>整理知识</h2><small>{p.project ? "当前空间" : "全库"}</small></div>
          {groups.map(([value, label, hint]) => (
            <Button key={value} variant="ghost" className="kl-quality-row"
              aria-pressed={p.cardSearch.quality === value} title={hint}
              onClick={() => p.onQuality(p.cardSearch.quality === value ? "" : value)}>
              <span>{label}</span><strong>{p.counts?.[value]}</strong><ChevronRight size={15}/>
            </Button>
          ))}
        </section>
      )}
    </aside>
  );

  const selectButton = p.cards.length > 0 && !selecting && (
    <Button ref={selectionButton} variant="ghost" className="kl-start-selection" aria-label="批量选择"
      title="批量选择" onClick={() => changeSelectionMode(true)}>
      <ListChecks size={18} />
      {!mobile && <span>批量选择</span>}
    </Button>
  );

  const library = (!p.detailVisible || split) && (
    <section className="kl-library" data-managing={selecting} aria-label="知识浏览">
      <div className="kl-library-top">
        {split && header}
        {!split && !wide && !selecting && resume}
        <div className="kl-viewbar">
          {split ? (
            <SelectField aria-label="知识状态" value={p.status} onValueChange={(value) => p.onStatus(value as Props["status"])} className="kl-mobile-status">
              {statuses.map((status) => (
                <SelectItem key={status} value={status}>{status === "all" ? "全部状态" : cardStatusLabels[status]}</SelectItem>
              ))}
            </SelectField>
          ) : (
            <Tabs value={p.status} onValueChange={(value) => p.onStatus(value as Props["status"])} className="kl-status-tabs">
              <TabsList aria-label="知识状态">
                {statuses.map((status) => (
                  <TabsTrigger key={status} value={status} aria-controls="knowledge-results">
                    {status === "all" ? "全部" : cardStatusLabels[status]}
                    {p.counts && !p.loading && !p.error && !scoped && (!mobile || status === "draft") && (
                      <small aria-hidden="true">{status === "all" ? p.counts.total : p.counts[status]}</small>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          )}
          {!split && selectButton}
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
        <div className="kl-collection-heading"
          data-quiet={!split && !p.filters.length && !p.error && p.sort === "updated"}>
          <div>
            <h2 title={resultTitle}>{resultTitle}</h2>
            <span className="kl-result-count" aria-live="polite">
              {p.loading ? "读取中…" : p.error ? p.cards.length > 0 && `上次读取 · ${p.total} 项` : `${p.total} 项`}
            </span>
          </div>
          {!selecting && !p.filters.length && ((split && p.status !== "all") || p.sort !== "updated") && (
            <Button variant="ghost" className="ml-auto" onClick={p.onReset}>重置</Button>
          )}
          {split && selectButton}
        </div>
      </div>
      {selecting && (
        <div className="kl-selection">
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
          {p.batchBar}
        </div>
      )}
      <div
        ref={scroll.attach} onScroll={scroll.onScroll}
        className="kl-library-scroll"
        id="knowledge-results"
        role="tabpanel"
        aria-label="知识条目列表"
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
            {p.cards.map((card, index) => (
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
                    if (selecting) p.onSelect(card.id);
                    else open(card);
                  }}
                  onKeyDown={(event) => {
                    if (selecting && event.key === " ") {
                      event.preventDefault();
                      p.onSelect(card.id);
                      return;
                    }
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
                  role={selecting ? "button" : undefined}
                  aria-pressed={selecting ? p.selectedIds.includes(card.id) : undefined}
                  aria-label={`${selecting ? "切换选择" : "阅读"}：${card.title}`}
                  aria-current={p.detailVisible && activeId === card.id ? "page" : undefined}
                >
                  <div className="kl-card-top">
                    <span className="kl-type" title={cardTypeLabels[card.card_type]} data-type={card.card_type}>
                      <span className="kl-entry-icon" aria-hidden="true">
                        <TypeIcon type={card.card_type} />
                      </span>
                      <span>{cardTypeLabels[card.card_type]}</span>
                    </span>
                    <span className="kl-status" data-status={card.status}>
                      <i aria-hidden="true" />
                      {cardStatusLabels[card.status]}
                    </span>
                  </div>
                  <h3><Highlight text={card.title} query={search}/></h3>
                  <p className="kl-card-preview">
                    <Highlight text={previews[index] || "暂无正文"} query={search}/>
                  </p>
                  <div className="kl-card-meta">
                    <span className="kl-card-space" title={card.projects?.join("、")}>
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
                {!selecting && <DropdownMenu>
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
                </DropdownMenu>}
              </article>
            ))}
          </div>
        )}
      </div>
      {p.total>0&&p.pageCount>1&&<footer className="kl-pagination">
        <span aria-live="polite">{`第 ${p.page} / ${p.pageCount} 页`}</span>
        <div>
          <Button variant="ghost" size="small"
            aria-label="上一页"
            disabled={p.page <= 1 || p.loading}
            onPointerEnter={() => p.onPageIntent(p.page - 1)}
            onFocus={() => p.onPageIntent(p.page - 1)}
            onClick={() => p.onPage(p.page - 1)}
          >
            <ChevronLeft size={17} />{!split && !mobile && "上一页"}
          </Button>
          <Button variant="ghost" size="small"
            aria-label="下一页"
            disabled={p.page >= p.pageCount || p.loading}
            onPointerEnter={() => p.onPageIntent(p.page + 1)}
            onFocus={() => p.onPageIntent(p.page + 1)}
            onClick={() => p.onPage(p.page + 1)}
          >
            {!split && !mobile && "下一页"}<ChevronRight size={17} />
          </Button>
        </div>
      </footer>}
    </section>
  );

  return (
    <div
      className="kl-workspace"
      data-detail={p.detailVisible}
      data-focused={p.focused}
      data-split={split} data-rail={wide && !p.detailVisible}
    >
      {!p.detailVisible && header}
      {rail}
      {split ? <ResponsiveSplit workspace="knowledge" first={library} second={p.detail}/> : p.detailVisible ? p.detail : library}

    </div>
  );
}
