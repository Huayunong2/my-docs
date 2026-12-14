import { useDeferredValue, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Folder, RefreshCw, RotateCcw, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import * as api from "../lib/api";
import { cardStatusLabels, cardTypeLabels } from "../lib/cardLabels";
import { knowledgeExcerpt } from "../lib/knowledgePresentation";
import DeferredMarkdown from "./workspace/DeferredMarkdown";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/reading-surface";
import { Button, IconButton } from "./ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { EmptyState, InlineError, LoadingState } from "./ui/Feedback";
import "./knowledge/trash.css";

const pageSize = 30;
const deletedAtFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

function formatDeletedAt(value: string) {
  if (!value) return "删除时间未知";
  const date = new Date(value.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return value;
  return deletedAtFormat.format(date);
}

export default function KnowledgeTrashPage() {
  const client = useQueryClient();
  const queryKey = ["knowledgeTrash", api.getServerUrl()];
  const list = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.listDeletedKnowledgeCards({ signal }),
    retry: false,
    gcTime: 0,
  });
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [preview, setPreview] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const tools = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const term = useDeferredValue(query.trim().toLowerCase());
  const searching = term !== query.trim().toLowerCase();

  const results = useMemo(() => {
    const terms = term.split(/\s+/).filter(Boolean);
    return (list.data ?? []).filter(card => {
      if (status !== "all" && card.status !== status) return false;
      if (!terms.length) return true;
      const labels = [card.title, ...(card.projects ?? []), ...card.tags.map(tag => "#" + tag)].join("\n").toLowerCase();
      let body;
      for (const word of terms) {
        if (labels.includes(word)) continue;
        body ??= card.content.toLowerCase();
        if (!body.includes(word)) return false;
      }
      return true;
    });
  }, [list.data, term, status]);
  const lastPage = Math.max(0, Math.ceil(results.length / pageSize) - 1);
  const current = Math.min(page, lastPage);
  const cards = useMemo(() => results.slice(current * pageSize, (current + 1) * pageSize)
    .map(card => ({
      ...card,
      excerpt: knowledgeExcerpt(card.content.slice(0, 2048), 130),
      deletedAtLabel: formatDeletedAt(card.updated_at),
    })), [results, current]);
  // Only restore checked cards that are still visible after a refresh.
  const checked = cards.filter(card => selected.includes(card.id)).map(card => card.id);
  const all = checked.length === cards.length;
  function changePage(index?: number) {
    if (index !== undefined) {
      tools.current?.scrollIntoView({ block: "start" });
      tools.current?.focus({ preventScroll: true });
    }
    setPage(index ?? 0);
    setSelected([]);
    setPreview("");
  }
  const restore = useMutation({
    mutationFn: api.restoreKnowledgeCards,
    onSuccess: async ({ updated }, ids) => {
      await client.cancelQueries({ queryKey });
      if (updated === ids.length) {
        client.setQueryData<api.KnowledgeCard[]>(queryKey, data => data?.filter(card => !ids.includes(card.id)));
        setSelected(previous => previous.filter(id => !ids.includes(id)));
        toast.success(`已恢复 ${updated} 条知识`);
      } else {
        toast.info(`已恢复 ${updated} 条，正在核对回收站`);
        await client.invalidateQueries({ queryKey });
      }
      for (const key of [api.knowledgeQueryKeys.cardsRoot, api.knowledgeQueryKeys.labelsRoot,
        api.knowledgeQueryKeys.tags, api.knowledgeQueryKeys.projects, api.reviewQueryKeys.due, ["knowledgeSearch"]]) {
        void client.invalidateQueries({ queryKey: key });
      }
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        (tools.current ?? heading.current)?.focus({ preventScroll: true });
      });
    },
    onError: error => toast.error(api.getErrorMessage(error)),
  });
  const busy = restore.isPending || searching;
  const filtered = !!query.trim() || status !== "all";
  const clearQuery = () => {
    setQuery("");
    changePage();
    input.current?.focus({ preventScroll: true });
  };

  return (
    <div className="page-surface page-surface-knowledge-trash kt">
      <header>
        <Button asChild variant="ghost"><Link to="/knowledge"><ArrowLeft size={16}/>返回知识</Link></Button>
        <IconButton variant="ghost" label="刷新回收站" disabled={list.isFetching || busy} onClick={() => void list.refetch()}>
          <RefreshCw size={16} className={list.isFetching ? "animate-spin" : ""}/>
        </IconButton>
      </header>
      <h1 ref={heading} tabIndex={-1}>回收站 {list.data && <span>{list.data.length}</span>}</h1>
      <p>恢复后，正文、标签、所属空间和复习进度都会保留。</p>
      {list.isError && <InlineError message={api.getErrorMessage(list.error)} onRetry={() => void list.refetch()} retrying={list.isFetching}/>}
      {list.isPending ? <LoadingState label="正在读取回收站…" /> : !list.data?.length ? (
        !list.isError && <EmptyState icon={Trash2} title="回收站是空的" description="删除的知识会出现在这里。"/>
      ) : (
        <>
          <div className="kt-tools" ref={tools} tabIndex={-1} role="group" aria-label="回收站筛选">
            <div className="kt-search">
              <Search size={17} />
              <Input ref={input} aria-label="搜索回收站" placeholder="标题、正文、标签或空间" value={query}
                onKeyDown={event => { if (!event.nativeEvent.isComposing && event.key === "Escape") clearQuery(); }}
                onChange={event => { setQuery(event.target.value); changePage(); }}/>
              {query && <IconButton variant="ghost" label="清空搜索" onClick={clearQuery}><X size={16}/></IconButton>}
            </div>
            <Select value={status} onValueChange={value => { setStatus(value); changePage(); }}>
              <SelectTrigger aria-label="删除前状态"><SelectValue/></SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">全部状态</SelectItem>
                {Object.entries(cardStatusLabels).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
            {filtered && <Button variant="ghost" onClick={() => { setStatus("all"); clearQuery(); }}>重置</Button>}
          </div>
          {!cards.length ? <EmptyState icon={Search} title="没有找到匹配的知识" description="试试其他关键词，或重置筛选。"/> : (
            <section aria-label="已删除的知识" aria-busy={busy}>
              <div className="kt-batch">
                <label><Checkbox aria-label="全选当前页" checked={all} disabled={busy}
                  ref={node => { if (node) node.indeterminate = !all && checked.length > 0; }}
                  onChange={() => setSelected(all ? [] : cards.map(card => card.id))}/>
                  {checked.length ? `本页已选 ${checked.length} 条` : lastPage ? "全选本页" : `全选 · ${results.length} 条`}
                </label>
                {checked.length ? <Button variant="primary" disabled={busy} loading={restore.isPending} onClick={() => restore.mutate(checked)}>
                  <RotateCcw size={15}/>恢复所选
                </Button> : <span role="status">{filtered || lastPage ? `共 ${results.length} 条` : "最近删除在前"}</span>}
              </div>
              {cards.map(card => {
                const expanded = preview === card.id;
                const title = card.title || "未命名知识";
                return (
                  <article key={card.id} data-checked={checked.includes(card.id)}>
                    <label><Checkbox aria-label={`选择${title}`} checked={checked.includes(card.id)} disabled={busy}
                      onChange={() => setSelected(ids => ids.includes(card.id) ? ids.filter(id => id !== card.id) : [...ids, card.id])}/></label>
                    <button className="kt-title" aria-expanded={expanded} onClick={() => setPreview(expanded ? "" : card.id)}>
                      {title}<ChevronDown size={16}/>
                    </button>
                    <Button variant="ghost" aria-label={`恢复${title}`} disabled={busy}
                      onClick={() => restore.mutate([card.id])}><RotateCcw size={15}/>恢复</Button>
                    <div className="kt-content">
                      <div className="kt-meta">
                        <span>{cardTypeLabels[card.card_type]} · {cardStatusLabels[card.status]}</span>
                        <time dateTime={card.updated_at}>删除于 {card.deletedAtLabel}</time>
                      </div>
                      {expanded ? <div className="kt-preview" role="region" aria-label={`预览${title}`} tabIndex={0}><DeferredMarkdown content={card.content}/></div>
                        : <p>{card.excerpt}</p>}
                      <div className="kt-labels">
                        {card.projects?.map(name => <span key={name}><Folder size={14}/>{name}</span>)}
                        {card.tags.map(tag => <span key={"#" + tag}>#{tag}</span>)}
                      </div>
                    </div>
                  </article>
                );
              })}
              {lastPage > 0 && <footer>
                <Button disabled={!current} onClick={() => changePage(current - 1)}>上一页</Button>
                <span>{current + 1} / {lastPage + 1} · 共 {results.length} 条</span>
                <Button disabled={current === lastPage} onClick={() => changePage(current + 1)}>下一页</Button>
              </footer>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
