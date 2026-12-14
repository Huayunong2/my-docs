import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown, ArrowUp, ArrowUpRight, BookMarked, BookOpenText, ChevronLeft, ChevronRight,
  Clock3, CornerDownLeft, FileText, History, Layers3, LoaderCircle, PenLine, Search, SearchX, X,
} from "lucide-react";
import * as api from "../lib/api";
import { articleDetailQuery, invalidateArticleQueries } from "../lib/articleQueries";
import { offerArticleUndo } from "../lib/articleUndo";
import { cardStatusLabels, cardTypeLabels } from "../lib/cardLabels";
import { knowledgePreview, knowledgeDate } from "../lib/knowledgePresentation";
import { addTerm, excerptNear, recentTerms, searchHits, type SearchHit, type SearchScope } from "../lib/searchResults";
import { readSessionStorage, writeSessionStorage, removeSessionStorage } from "../lib/storage";
import { useWideLayout } from "../lib/useWideLayout";
import ArticleDetail from "./ArticleDetail";
import SearchText from "./SearchText";
import { ReviewViewerModal } from "./reviews/ReviewShared";
import { InlineError, LoadingState, useConfirmDialog } from "./ui/Feedback";
import { Button, IconButton } from "./ui/button";
import { Input } from "./ui/reading-surface";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import "./search.css";

const scopes = {
  all: { label: "全部", Icon: Layers3 },
  articles: { label: "记录", Icon: FileText },
  cards: { label: "知识", Icon: BookMarked },
  reviews: { label: "复盘", Icon: BookOpenText },
};
const scopeKeys = Object.keys(scopes) as SearchScope[];
const staleTime = 30_000;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function queryTerms(query: string): string[] {
  const raw = query.trim();
  if (!raw) return [];
  return Array.from(new Set([raw, ...raw.split(/\s+/)]))
    .map((term) => term.trim())
    .filter((term) => term.length > 0)
    .sort((a, b) => b.length - a.length)
    .slice(0, 12);
}

function HighlightText({ text, pattern }: { text: string; pattern: RegExp | null }) {
  if (!pattern || !text) return <>{text}</>;
  return <>{text.split(pattern).map((part, index) => index % 2
    ? <mark key={index} className="ui-mark px-0.5">{part}</mark>
    : part)}</>;
}

const ResultSummary = memo(function ResultSummary({ hit, query, pattern }: {
  hit: SearchHit; query: string; pattern: RegExp | null;
}) {
  const { Icon, label } = scopes[hit.kind];
  const blurb = hit.kind === "cards" ? knowledgePreview(hit.item, query)
    : excerptNear(hit.kind === "articles" ? hit.item.preview : hit.item.content, query);
  const extra = hit.kind === "articles" ? hit.item.spaces?.[0] : hit.kind === "cards"
    ? [cardTypeLabels[hit.item.card_type], cardStatusLabels[hit.item.status]].join(" · ")
    : `${hit.item.kind === "weekly" ? "周复盘" : "月复盘"} · v${hit.item.version}`;
  return <>
    <span className="find-meta">
      <span><Icon size={14} />{label}</span>
      {extra && <span className="find-context" title={extra}>{extra}</span>}
      <time dateTime={hit.date}>{knowledgeDate(hit.date)}</time>
    </span>
    <strong><HighlightText text={hit.title || "无标题"} pattern={pattern} /></strong>
    {blurb && <span className="find-summary"><HighlightText text={blurb} pattern={pattern} /></span>}
    {hit.kind !== "reviews" && !!hit.item.tags.length && <span className="find-row-tags">
      {hit.item.tags.slice(0, 3).map(t => <span key={t}>#{t}</span>)}
    </span>}
  </>;
});

type Props = {
  onEditDate: (date: string) => void;
  onOpenKnowledgeCard: (cardId: string) => void;
  initialQuery?: string;
  initialScope?: SearchScope;
  initialPage?: number;
  initialTag?: string;
  onChange: (query: string, scope: SearchScope, page: number, tag?: string, replace?: boolean) => void;
};

function cardPageOptions(q: string, page: number) {
  return {
    queryKey: api.knowledgeQueryKeys.search("cards", q, page),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.queryKnowledgeCards({ q, page, page_size: 24, sort: "updated" }, { signal }),
    staleTime,
  };
}

export default function SearchPage({
  initialQuery = "", initialScope: scope = "all", initialPage = 1, initialTag = "",
  onChange, onOpenKnowledgeCard, onEditDate,
}: Props) {
  const q = initialQuery.trim();
  const page = scope === "all" || scope === "articles" ? 1 : initialPage;
  const tag = scope === "articles" ? initialTag : "";
  const wide = useWideLayout();
  const client = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const server = api.getServerUrl();
  const historyKey = "search-terms:" + server;
  const [recent, setRecent] = useState(() => recentTerms(readSessionStorage(historyKey)));
  const [input, setInput] = useState(q);
  const [composing, setComposing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [detail, setDetail] = useState<api.Article | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [review, setReview] = useState<api.Review | null>(null);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState("");
  const request = useRef(0);
  const [selection, setSelection] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  const locationKey = JSON.stringify([server, q, scope, page, tag]);
  const positionKey = "search-return";

  const saveTerms = (values: string[]) => {
    setRecent(values);
    if (!values.length) removeSessionStorage(positionKey);
    if (values.length) writeSessionStorage(historyKey, JSON.stringify(values));
    else removeSessionStorage(historyKey);
  };
  const remember = (term: string) => saveTerms(addTerm(recent, term));
  const change = useCallback((text: string, nextScope = scope, nextPage = 1, nextTag = "", replace = false) => {
    setInput(text);
    setKeyboard(false);
    onChange(text.trim(), nextScope, nextPage, nextTag, replace);
  }, [onChange, scope]);
  const searchAll = useCallback((term: string) => change(term, "all"), [change]);
  useEffect(() => { setInput(q); }, [q]);
  useEffect(() => {
    if (composing || input.trim() === q) return;
    const timer = setTimeout(() => onChange(input.trim(), scope, 1, "", true), 280);
    return () => clearTimeout(timer);
  }, [composing, input, onChange, q, scope]);
  useEffect(() => {
    if (!initialQuery && window.matchMedia("(min-width: 768px)").matches) inputRef.current?.focus();
  }, [initialQuery]);
  const previousLocation = useRef(locationKey);
  useEffect(() => {
    // Only reset when switching results. A remount may already have restored a reading position.
    if (previousLocation.current !== locationKey) {
      previousLocation.current = locationKey;
      setSelection("");
      setKeyboard(false);
      setError("");
      setOpening("");
      list.current?.scrollTo(0, 0);
    }
    return () => { request.current++; };
  }, [locationKey]);

  const articles = useQuery({
    queryKey: api.knowledgeQueryKeys.search("articles", q),
    queryFn: ({ signal }) => api.searchArticles(q, { signal }),
    enabled: !!q && (scope === "all" || scope === "articles"),
    staleTime,
  });
  const cards = useQuery({ ...cardPageOptions(q, page), enabled: !!q && (scope === "all" || scope === "cards") });
  const reviews = useQuery({
    queryKey: ["unifiedSearch", "reviews", q, page],
    queryFn: ({ signal }) => api.queryReviews({ q, page, page_size: 24 }, { signal }),
    enabled: !!q && (scope === "all" || scope === "reviews"),
    staleTime,
  });
  const nextPageIntent = () => {
    if (scope === "cards" && q && cards.data?.has_more) {
      void client.prefetchQuery(cardPageOptions(q, page + 1));
    }
  };

  const sources = { articles, cards, reviews };
  const visible = (Object.keys(sources) as (keyof typeof sources)[]).filter(k => scope === "all" || scope === k);
  const busy = !!q && visible.some(k => sources[k].isFetching);
  const failures = visible.filter(k => sources[k].isError);
  const tags = useMemo(() => [...new Set(articles.data?.flatMap(a => a.tags))], [articles.data]);
  const pattern = useMemo(() => {
    const terms = queryTerms(q);
    return terms.length ? new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "giu") : null;
  }, [q]);
  const hits = useMemo(() => searchHits(
    scope === "all" || scope === "articles" ? (articles.data ?? []).filter(a => !tag || a.tags.includes(tag)) : [],
    scope === "all" || scope === "cards" ? cards.data?.cards ?? [] : [],
    scope === "all" || scope === "reviews" ? reviews.data?.reviews ?? [] : [], q,
  ), [articles.data, cards.data, reviews.data, scope, q, tag]);
  const index = Math.max(0, hits.findIndex(h => h.key === selection));
  const selected = hits[index];
  const counts = {
    articles: articles.data?.length,
    cards: cards.data?.total,
    reviews: reviews.data?.total,
    all: undefined,
  };
  const hasMore = scope === "cards" ? cards.data?.has_more : scope === "reviews" && reviews.data?.has_more;
  const paginated = scope === "cards" || scope === "reviews";
  const rememberPosition = (key: string) => {
    writeSessionStorage(positionKey, JSON.stringify({
      locationKey, key, top: list.current?.scrollTop ?? 0,
      mainTop: document.getElementById("main-content")?.scrollTop ?? 0,
    }));
  };
  useEffect(() => {
    if (busy || !hits.length) return;
    const raw = readSessionStorage(positionKey);
    if (!raw) return;
    removeSessionStorage(positionKey);
    try {
      const saved = JSON.parse(raw);
      if (saved?.locationKey !== locationKey || !hits.some(h => h.key === saved.key)) return;
      setSelection(saved.key);
      const main = document.getElementById("main-content");
      if (main) main.scrollTop = Number(saved.mainTop) || 0;
      if (list.current) {
        list.current.scrollTop = Number(saved.top) || 0;
        const row = hits.findIndex(hit => hit.key === saved.key);
        list.current.querySelectorAll<HTMLElement>(".find-main")[row]?.focus({ preventScroll: true });
      }
    } catch { /* An expired navigation snapshot is optional. */ }
  }, [busy, hits, locationKey]);

  const open = async (hit: SearchHit, trigger: HTMLElement) => {
    remember(q);
    setSelection(hit.key);
    opener.current = trigger;
    setError("");
    const token = ++request.current;
    setOpening("");
    if (hit.kind === "cards") {
      rememberPosition(hit.key);
      onOpenKnowledgeCard(hit.item.id);
    } else if (hit.kind === "reviews") setReview(hit.item);
    else {
      setOpening(hit.key);
      try {
        const article = await client.fetchQuery(articleDetailQuery(hit.item.id));
        if (request.current === token) setDetail(article);
      } catch (e) {
        if (request.current === token) setError(api.getErrorMessage(e));
      } finally {
        if (request.current === token) setOpening("");
      }
    }
  };
  const edit = (date: string, key: string) => {
    remember(q);
    rememberPosition(key);
    onEditDate(date);
  };
  const remove = async (article: api.Article) => {
    if (deletingId) return;
    if (!await confirm({
      title: "移入记录回收站",
      message: `确定要把 ${article.date} 的记录移入回收站吗？正文和空间关系会保留，可随时恢复。`,
      confirmText: "移入回收站", danger: true,
    })) return;
    const refresh = async () => {
      await invalidateArticleQueries(client);
    };
    setDeletingId(article.id);
    try {
      await api.deleteArticle(article.id);
      setDetail(current => current?.id === article.id ? null : current);
      offerArticleUndo(article, refresh);
      await invalidateArticleQueries(client, { removedId: article.id });
    } catch (e) { setError(api.getErrorMessage(e)); }
    finally { setDeletingId(null); }
  };

  const step = (delta: number) => {
    if (!hits.length) return;
    const next = Math.max(0, Math.min(hits.length - 1, index + delta));
    setSelection(hits[next].key);
    setKeyboard(true);
    list.current?.querySelectorAll<HTMLElement>(".find-row")[next]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="ft-page find-page">
      <header className="find-top">
        <h1>搜索</h1>
        <form noValidate role="search" className="find-form" onSubmit={e => {
          e.preventDefault();
          if (composing) return;
          remember(input);
          change(input);
        }}>
          <Search size={20} />
          <Input type="search" enterKeyHint="search" autoComplete="off" ref={inputRef} value={input}
            aria-label="搜索记录、知识或复盘" placeholder={scope === "all" ? "搜索记录、知识和复盘" : "搜索" + scopes[scope].label}
            onChange={e => { setInput(e.target.value); setKeyboard(false); }}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={e => { setInput(e.currentTarget.value); setComposing(false); }}
            onKeyDown={e => {
              if (composing || e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Escape") { e.preventDefault(); change(""); }
              if (!selected || input.trim() !== q) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                step(e.key === "ArrowDown" ? (keyboard || wide ? 1 : 0) : -1);
              } else if (e.key === "Enter" && keyboard) {
                e.preventDefault();
                void open(selected, e.currentTarget);
              }
            }} />
          {busy && <LoaderCircle size={16} className="animate-spin" />}
          {!!input && <IconButton variant="ghost" label="清除搜索" onClick={() => { change(""); inputRef.current?.focus(); }}><X size={16} /></IconButton>}
          <Button type="submit" variant="primary">搜索</Button>
        </form>
        <span className="find-tips"><ArrowUp /><ArrowDown /> 选择 <CornerDownLeft /> 打开</span>
      </header>
      <Tabs value={scope} onValueChange={v => change(input, v as SearchScope)}>
        <TabsList className="find-tabs" aria-label="搜索范围">
          {scopeKeys.map(k => {
            const { Icon, label } = scopes[k];
            return <TabsTrigger key={k} value={k} aria-controls="search-results">
              <Icon size={16} />{label}
              {q && counts[k] !== undefined && <small>{counts[k]}{k === "articles" && counts[k] === 50 ? "+" : ""}</small>}
            </TabsTrigger>;
          })}
        </TabsList>
      </Tabs>
      {q && scope === "articles" && (!!tags.length || tag) && (
        <div className="find-tags">
          <button aria-pressed={!tag} onClick={() => change(q)}>全部标签</button>
          {[...new Set([...(tag ? [tag] : []), ...tags])].map(t =>
            <button key={t} aria-pressed={tag === t} onClick={() => change(q, scope, 1, t === tag ? "" : t)}>#{t}</button>)}
        </div>
      )}
      {error && <div className="ui-alert-bad" role="alert">{error}<IconButton label="关闭操作错误" variant="ghost" onClick={() => setError("")}><X /></IconButton></div>}
      {q && failures.map(k => <InlineError key={k} message={`${scopes[k].label}搜索失败，${api.getErrorMessage(sources[k].error)}`} onRetry={() => void sources[k].refetch()} />)}
      {!q ? <SearchStart recent={recent} scope={scope} remove={saveTerms} run={term => { remember(term); change(term); }}
        onOpen={(hit, trigger) => void open(hit, trigger)} />
      : <div className="find-workspace">
        <div className="find-list" id="search-results" role="tabpanel" aria-label="搜索结果" ref={list} aria-busy={busy}>
          {busy && !hits.length ? <LoadingState label="正在查找…" rows={4} /> :
            !hits.length && !failures.length ? <div className="find-empty">
              <SearchX size={30} /><h2>没有找到匹配的内容</h2>
              {tag ? <Button onClick={() => change(q)}>清除标签筛选</Button> :
                scope !== "all" ? <Button onClick={() => change(q, "all")}>搜索全部范围</Button> : <p>试试更短的关键词，或检查拼写。</p>}
            </div> : null}
          {hits.length > 0 && <div className="find-caption" role="status">
            {scope === "all" ? "综合结果" : scopes[scope].label} · {hits.length} 项
            {paginated && !!counts[scope] && counts[scope] > hits.length && `（共 ${counts[scope]} 项）`}
            <span>{scope === "all" ? "标题匹配优先" : ""}</span>
            {keyboard && selected && <span className="sr-only">已选第 {index + 1} 项，{selected.title || "无标题"}</span>}
          </div>}
          {hits.map(hit => {
            const body = <ResultSummary hit={hit} query={q} pattern={pattern} />;
            const activate = (target: HTMLElement) => {
              if (wide) { setSelection(hit.key); setKeyboard(false); }
              else void open(hit, target);
            };
            return <article className="find-row" key={hit.key} data-kind={hit.kind}
              data-selected={(wide || keyboard) && selected.key === hit.key}
              aria-current={(wide || keyboard) && selected.key === hit.key ? true : undefined}>
              {hit.kind === "cards" ? <Link className="find-main" preload={wide ? false : "intent"} data-card-id={hit.item.id} to="/knowledge/$cardId" params={{ cardId: hit.item.id }}
                search={{ view: "detail", returnTo: window.location.pathname + window.location.search }}
                onClick={e => { if (!(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) { e.preventDefault(); activate(e.currentTarget); } }}>
                {body}</Link> : <button type="button" className="find-main" onClick={e => activate(e.currentTarget)}>{body}</button>}
              <div className="find-actions">
                {hit.kind === "articles" && <IconButton variant="ghost" label={`编辑 ${hit.date} 的记录`} onClick={() => edit(hit.date, hit.key)}><PenLine size={15} /></IconButton>}
                {wide && <IconButton variant="ghost" label={`打开原文 ${hit.title}`} onClick={e => void open(hit, e.currentTarget)}><ArrowUpRight size={17} /></IconButton>}
                {opening === hit.key && <LoaderCircle className="animate-spin" size={16} />}
              </div>
            </article>;
          })}
          {visible.includes("articles") && counts.articles === 50 && <p className="find-note">记录仅显示最近匹配的 50 条</p>}
          {scope === "all" && <div className="find-more">
            {cards.data?.has_more && <Button onClick={() => change(q, "cards")}>查看全部知识（{cards.data.total}）</Button>}
            {reviews.data?.has_more && <Button onClick={() => change(q, "reviews")}>查看全部复盘（{reviews.data.total}）</Button>}
          </div>}
          {paginated && (page > 1 || hasMore) && <footer className="find-pager">
            <Button disabled={busy || page < 2} onClick={() => change(q, scope, page - 1)}><ChevronLeft size={15} />上一页</Button>
            <span>第 {page} / {Math.max(page, Math.ceil((counts[scope] || 0) / 24))} 页</span>
            <Button disabled={busy || !hasMore} onPointerEnter={nextPageIntent} onFocus={nextPageIntent} onClick={() => change(q, scope, page + 1)}>下一页<ChevronRight size={15} /></Button>
          </footer>}
        </div>
        {wide && selected && <Preview key={selected.key} hit={selected} query={q} onOpen={el => void open(selected, el)}
          onSearch={searchAll} />}
      </div>}
      {detail && <ArticleDetail article={detail} deletingId={deletingId} onClose={() => setDetail(null)} onEdit={date => edit(date, "a-" + detail.id)}
        onWikiLink={term => { setDetail(null); change(term, "all"); }} onDelete={remove} returnFocusRef={opener} searchQuery={q} />}
      {review && <ReviewViewerModal review={review} title={review.title} content={review.content} saving={false} readOnly
        onTitleChange={() => {}} onContentChange={() => {}} onSave={() => false} onConfirm={() => false} onDelete={() => false}
        onClose={() => setReview(null)} onRestoreFocus={() => opener.current?.focus({preventScroll: true})} />}
      {dialog}
    </div>
  );
}

function Preview({ hit, query, onOpen, onSearch }: {
  hit: SearchHit; query: string; onOpen: (element: HTMLElement) => void; onSearch: (term: string) => void;
}) {
  const article = useQuery(articleDetailQuery(hit.kind === "articles" ? hit.item.id : null));
  const body = hit.kind === "articles" ? article.data?.content : hit.item.content;
  const { Icon, label } = scopes[hit.kind];
  return <aside className="find-preview" aria-label="原文预览">
    <header>
      <span><Icon size={16} />{label}预览</span>
      <Button size="small" onClick={e => onOpen(e.currentTarget)}>打开原文 <ArrowUpRight size={16} /></Button>
    </header>
    {body !== undefined ? <div className="find-reading">
      <h2>{hit.title || "无标题"}</h2>
      <div className="find-byline">
        {hit.kind === "reviews" ? `${hit.item.period_start} 至 ${hit.item.period_end}` : knowledgeDate(hit.date)}
        {hit.kind === "articles" && <span>{hit.item.word_count} 字 {hit.item.mood}</span>}
        {hit.kind !== "reviews" && hit.item.tags.map(t => <span key={t}>#{t}</span>)}
      </div>
      <SearchText content={body} query={query} onSearch={onSearch} />
    </div> : article.isError ? <InlineError message={api.getErrorMessage(article.error)} onRetry={() => void article.refetch()} />
      : <LoadingState label="正在读取原文…" rows={4} />}
  </aside>;
}

function SearchStart({ recent, remove, run, scope, onOpen }: {
  recent: string[]; remove: (values: string[]) => void; run: (term: string) => void;
  scope: SearchScope; onOpen: (hit: SearchHit, trigger: HTMLElement) => void;
}) {
  const kind = scope === "all" ? "articles" : scope;
  const { label, Icon } = scopes[kind];
  const target = kind === "articles" ? "/history" : kind === "cards" ? "/knowledge" : "/reviews";
  const latest = useQuery({
    queryKey: kind === "cards" ? [...api.knowledgeQueryKeys.search("cards", "", 1, 5), "recent"]
      : kind === "reviews" ? ["unifiedSearch", "reviews", "recent", api.getServerUrl()]
      : ["searchStart", api.getServerUrl()],
    queryFn: async ({ signal }) => {
      if (kind === "cards") {
        const result = await api.queryKnowledgeCards({ page: 1, page_size: 5, sort: "updated" }, { signal });
        return searchHits([], result.cards, [], "");
      }
      if (kind === "reviews") {
        const result = await api.queryReviews({ page: 1, page_size: 5 }, { signal });
        return searchHits([], [], result.reviews, "");
      }
      const result = await api.listArticles(1, 5, { signal });
      return searchHits(result.items, [], [], "");
    },
    staleTime,
  });
  return <div className="find-start" id="search-results" role="tabpanel" aria-label="最近搜索与内容">
    {!!recent.length && <section>
      <header><h2><History size={17} />最近搜索</h2><button onClick={() => remove([])}>清空</button></header>
      <div className="find-recent">{recent.map(term => <div key={term}>
        <button onClick={() => run(term)}>{term}</button>
        <button aria-label={"移除搜索 " + term} onClick={() => remove(recent.filter(t => t !== term))}><X size={14} /></button>
      </div>)}</div>
    </section>}
    <section>
      <header><h2><Clock3 size={17} />最近{label}</h2><Link to={target} search={{}}>查看全部 <ChevronRight size={14} /></Link></header>
      {latest.isError ? <InlineError message={api.getErrorMessage(latest.error)} onRetry={() => void latest.refetch()} /> :
        latest.isPending ? <LoadingState label={`正在读取${label}…`} rows={3} /> :
        latest.data.length ? latest.data.map(hit =>
          <button key={hit.key} className="find-latest" onClick={e => onOpen(hit, e.currentTarget)}>
            <Icon size={16} /><span>{hit.title || "无标题"}</span><time dateTime={hit.date}>{hit.date.slice(0, 10)}</time>
          </button>) : <p>暂无{label}，可以切换范围查找其他内容。</p>}
    </section>
  </div>;
}
