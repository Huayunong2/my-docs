import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import { ChevronLeft, ChevronRight, Link2, Plus, X } from "lucide-react";
import { Button, IconButton } from "../ui/button";
import { knowledgeDate, knowledgeExcerpt } from "../../lib/knowledgePresentation";
import * as api from "../../lib/api";
import "./organize.css";

export const maxDeclaredRelations = 64;
const pageSize = 8;

export function useRelatedKnowledgeLabels(ids: string[], enabled = true) {
  return useQuery({
    queryKey: api.knowledgeQueryKeys.labels(ids),
    queryFn: async ({ signal }) => {
      const batches = [];
      for (let start = 0; start < ids.length; start += maxDeclaredRelations) {
        batches.push(api.getKnowledgeCardLabels(ids.slice(start, start + maxDeclaredRelations), { signal }));
      }
      return (await Promise.all(batches)).flat();
    },
    enabled: enabled && ids.length > 0,
    staleTime: 30_000,
  });
}

type Props = {
  ids: string[];
  incomingIds?: string[];
  onChange: (ids: string[]) => void;
  onOpenIncoming?: (card: api.KnowledgeCardLabel) => void;
  exclude?: string;
  disabled?: boolean;
  hideHeading?: boolean;
};

export default function RelatedKnowledgeField({
  ids, incomingIds = [], onChange, onOpenIncoming, exclude, disabled, hideHeading,
}: Props) {
  const headingId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const text = query.trim();
  const selected = [...new Set([...ids, ...incomingIds])];
  const atLimit = ids.length >= maxDeclaredRelations;
  const labels = useRelatedKnowledgeLabels(selected);
  const results = useQuery({
    queryKey: api.knowledgeQueryKeys.cards({ q: search, sort: "updated", page: String(page), pageSize: String(pageSize) }),
    queryFn: ({ signal }) => api.queryKnowledgeCards({ q: search, sort: "updated", summary: true, page, page_size: pageSize }, { signal }),
    enabled: !!text && text === search && !atLimit,
    staleTime: 30_000,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text), 220);
    return () => window.clearTimeout(timer);
  }, [text]);

  const updateQuery = (value: string) => {
    setQuery(value);
    setPage(1);
  };
  const candidates = results.data?.cards.filter((card) => card.id !== exclude && !selected.includes(card.id)) ?? [];
  const titleFor = (id: string) => labels.data?.find((label) => label.id === id)?.title
    ?? results.data?.cards.find((card) => card.id === id)?.title;
  const searching = text !== search || results.isPending;
  const showResults = !!text && !atLimit;

  return (
    <section className="kr-field" aria-labelledby={hideHeading ? undefined : headingId} aria-label={hideHeading ? "管理关联知识" : undefined}>
      {!hideHeading && <h3 id={headingId}><Link2 size={16} aria-hidden="true" />关联知识{selected.length > 0 && <small>{selected.length} 条</small>}</h3>}
      {selected.length > 0 && (
        <ul className="kr-selected">
          {selected.map((id) => {
            const title = titleFor(id);
            const incoming = !ids.includes(id);
            return (
              <li key={id}>
                <div>
                  <span>{title || (labels.isPending ? "正在读取标题…" : labels.isError ? "标题暂时不可用" : "暂不可访问的条目")}</span>
                  {incoming && <small>由对方添加，在对方条目中移除</small>}
                </div>
                {incoming ? (
                  title && onOpenIncoming && <Button variant="ghost" disabled={disabled} aria-label={`查看添加关联的条目：${title}`} onClick={() => onOpenIncoming({ id, title })}>查看</Button>
                ) : (
                  <IconButton variant="ghost" disabled={disabled} label={`移除关联：${title || "暂不可访问的条目"}`} onClick={() => {
                    onChange(ids.filter((value) => value !== id));
                    if (!atLimit) input.current?.focus({ preventScroll: true });
                  }}><X size={16} /></IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {labels.isError && selected.length > 0 && (
        <div className="kr-feedback" role="alert">暂时无法读取关联标题。<Button variant="ghost" onClick={() => void labels.refetch()}>重试读取</Button></div>
      )}

      {atLimit ? <p role="status">本条最多可添加 {maxDeclaredRelations} 个关联，请先移除一条。</p> : (
        <Command className="kr-search" shouldFilter={false} label="搜索并添加关联知识">
          <Command.Input
            ref={input}
            value={query}
            disabled={disabled}
            onValueChange={updateQuery}
            onKeyDownCapture={(event) => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.stopPropagation();
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                updateQuery("");
              }
            }}
            className="ui-field kr-search-input"
            placeholder="搜索标题、正文或来源"
            aria-label="搜索并添加关联知识"
          />
          {showResults && <Command.List className="kr-results" aria-busy={searching}>
            {searching ? (
              <div className="kr-feedback" role="status">正在搜索关联知识…</div>
            ) : results.isError ? (
              <div className="kr-feedback" role="alert">搜索暂时失败。<Button variant="ghost" onClick={() => void results.refetch()}>重试搜索</Button></div>
            ) : candidates.length === 0 ? (
              <div className="kr-feedback" role="status">{results.data?.total ? "这一页没有可添加的条目。" : "没有找到匹配的知识条目。"}</div>
            ) : (
              candidates.map((card) => (
                <Command.Item key={card.id} value={card.id} disabled={disabled} className="ui-command-item kr-option" onSelect={() => {
                  onChange([...ids, card.id]);
                  input.current?.focus({ preventScroll: true });
                }}>
                  <span>
                    <strong>{card.title}</strong>
                    <small>{card.projects?.[0] || "未归入空间"} · {knowledgeDate(card.updated_at)}</small>
                    {card.content && <span className="kr-excerpt">{knowledgeExcerpt(card.content)}</span>}
                  </span>
                  <Plus size={17} aria-hidden="true" />
                </Command.Item>
              ))
            )}
          </Command.List>}
          {showResults && !searching && !results.isError && (page > 1 || results.data?.has_more) && (
            <div className="kr-pagination">
              <IconButton variant="ghost" label="关联搜索上一页" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></IconButton>
              <span>第 {page} 页</span>
              <IconButton variant="ghost" label="关联搜索下一页" disabled={!results.data?.has_more} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></IconButton>
            </div>
          )}
        </Command>
      )}
    </section>
  );
}
