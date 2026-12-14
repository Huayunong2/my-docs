import { useMobileLayout } from "../../lib/useMobileLayout";
import { Button } from "../ui/button";
import { lazy, Suspense, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import ReusePanel from "./ReusePanel";
import AdditionalSources from "./AdditionalSources";
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  Info,
  Copy,
  ExternalLink,
  FileText,
  Folder,
  Link2,
  PencilLine,
} from "lucide-react";
import type { KnowledgeCard, KnowledgeCardLabel } from "../../lib/api";
import { cardStatusLabels, cardTypeLabels } from "../../lib/cardLabels";
import { knowledgeDate } from "../../lib/knowledgePresentation";
import { copyText } from "../../lib/clipboard";
import { toast } from "sonner";
import MarkdownOutline from "../MarkdownOutline";
import DeferredMarkdown from "../workspace/DeferredMarkdown";

const CandidateOrganizer = lazy(() => import("./CandidateOrganizer"));

interface Props {
  outlineHost: RefObject<HTMLDivElement | null>;
  card: KnowledgeCard;
  related: KnowledgeCardLabel[];
  relatedLoading: boolean;
  relatedError: boolean;
  onRetryRelated: () => void;
  onManageRelations: () => void;
  sourceLabel: string;
  sourceState: string;
  sourceAvailable: boolean;
  sourceLoading: boolean;
  onSource: () => void;
  onEdit: () => void;
  onUpdated:(card:KnowledgeCard)=>void;
  onOpen: (card: KnowledgeCardLabel) => void;
  onWikiLink?: (title: string) => void;
}

export default function KnowledgeReader(p: Props) {
  const mobile = useMobileLayout();
  const [bodyReady, setBodyReady] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const relationSection = useRef<HTMLElement>(null);
  const showRelations = p.related.length > 0 || p.relatedLoading || p.relatedError;
  const [organizing,setOrganizing]=useState(false);
  const [candidate,setCandidate]=useState(p.card);
  const copy = async () => {
    try {
      await copyText(`# ${p.card.title}\n\n${p.card.content}`);
      toast.success("已复制 Markdown");
    } catch {
      toast.error("复制失败，请在正文中选择文字后复制");
    }
  };
  const entryInfo = <>
      <div className="kl-reading-byline">
        <span>更新于 {knowledgeDate(p.card.updated_at)}</span>
        {p.card.usage_count ? (
          <span>已打开 {p.card.usage_count} 次</span>
        ) : null}
      </div>
      {(p.card.projects?.length || p.card.tags.length) > 0 && (
        <div className="kl-reading-taxonomy">
          {p.card.projects?.map((name) => (
            <span key={name}>
              <Folder size={13} />
              {name}
            </span>
          ))}
          {p.card.tags.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      )}
  </>;
  return (
    <article className="kl-reading" aria-labelledby="knowledge-reading-title">
      <header className="kl-reading-header">
        <div className="kl-reader-meta">
          <span className="kl-type">
            <FileText size={15} />
            {cardTypeLabels[p.card.card_type]}
          </span>
          <span className="kl-status" data-status={p.card.status}>
            <i />
            {cardStatusLabels[p.card.status]}
          </span>
          <Button variant="ghost" className="kl-relation-shortcut" onClick={() => {
            if (!showRelations) { p.onManageRelations(); return; }
            relationSection.current?.scrollIntoView({ block: "start" });
            relationSection.current?.focus({ preventScroll: true });
          }}>
            <Link2 size={16} aria-hidden="true" />
            {showRelations ? `关联知识${p.related.length ? ` · ${p.related.length}` : ""}` : "添加关联"}
          </Button>
          {bodyReady && p.outlineHost.current &&
            createPortal(<MarkdownOutline surface={body} content={p.card.content}/>, p.outlineHost.current)}
        </div>
        <h1 id="knowledge-reading-title" tabIndex={-1}>
          {p.card.title}
        </h1>
        {!mobile && entryInfo}
      </header>
      <div ref={body} className="kl-reading-content">
        <DeferredMarkdown onReady={setBodyReady} content={p.card.content} onWikiLink={p.onWikiLink} />
      </div>
      <div className="kl-reading-resources">
        {showRelations && (
          <section className="kl-reading-related" ref={relationSection} aria-labelledby="knowledge-related-title" tabIndex={-1}>
            <div className="kl-related-heading">
              <h3 id="knowledge-related-title"><Link2 size={16} aria-hidden="true" />关联知识</h3>
              <Button variant="ghost" onClick={p.onManageRelations}>管理关联</Button>
            </div>
            {p.relatedLoading && <p className="kl-muted-note" role="status">正在读取关联知识…</p>}
            {p.relatedError && (
              <div className="kr-feedback" role="alert">暂时无法读取关联知识。<Button variant="ghost" onClick={p.onRetryRelated}>重试读取</Button></div>
            )}
            {p.related.length > 0 && (
              <ul className="kl-related-list">
                {p.related.map((card) => (
                  <li key={card.id}>
                    <Button variant="ghost" data-related-card={card.id} onClick={() => p.onOpen(card)}>
                      <span>{card.title}</span>
                      <ArrowUpRight size={16} aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {mobile && (
          <details className="kl-entry-info">
            <summary><Info size={16} />条目信息<ChevronDown size={15} className="kl-disclosure-icon" /></summary>
            {entryInfo}
          </details>
        )}
        <div className="kl-reading-actions">
          <Button onClick={copy}>
            <Copy size={15} />
            复制 Markdown
          </Button>
          {mobile && <Button variant="ghost" onClick={p.onEdit}>
            <PencilLine size={15} />
            编辑内容
          </Button>}
        </div>
        {(p.card.status==="draft"||p.card.status==="outdated"||!p.card.source_excerpt||!p.card.tags.length||!p.card.projects?.length||p.card.content.trim().length<24)&&<details className="ko-organize-existing" open={organizing} onToggle={e=>setOrganizing(e.currentTarget.open)}><summary>整理与完善知识</summary>{organizing&&<Suspense fallback={<p role="status">正在打开整理工具…</p>}><CandidateOrganizer key={p.card.updated_at} existing={p.card} candidate={candidate} onChange={patch=>setCandidate(c=>({...c,...patch}))} onUpdated={p.onUpdated} onProcessed={()=>setOrganizing(false)}/></Suspense>}</details>}
        <ReusePanel key={`reuse:${p.card.id}`} cardId={p.card.id}/>
        <details className="kl-reader-source" onToggle={event => setShowSources(event.currentTarget.open)}>
          <summary>
            <BookOpen size={16} />
            <span>来源与依据</span>
            <small>{p.sourceState}</small>
            <ChevronDown size={15} className="kl-disclosure-icon" />
          </summary>
          <div>
            <p>{p.sourceLabel}</p>
            {p.card.source_excerpt ? (
              <blockquote>{p.card.source_excerpt}</blockquote>
            ) : (
              <p className="kl-muted-note">
                尚未附上来源片段。来源可选，可在编辑时补充。
              </p>
            )}
            {p.sourceAvailable && (
              <button
                className="ui-button-secondary"
                onClick={p.onSource}
                disabled={p.sourceLoading}
              >
                <ExternalLink size={14} />
                {p.sourceLoading ? "读取中…" : "打开来源原文"}
              </button>
            )}
          </div>
          {showSources && <AdditionalSources card={p.card} />}
        </details>
      </div>
    </article>
  );
}
