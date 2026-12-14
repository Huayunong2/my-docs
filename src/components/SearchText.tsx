import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import DeferredMarkdown from "./workspace/DeferredMarkdown";
import { IconButton } from "./ui/button";

type TextHit = { node: Node; start: number; end: number };

function rangeFor(hit: TextHit) {
  const range = new Range();
  range.setStart(hit.node, hit.start);
  range.setEnd(hit.node, hit.end);
  return range;
}

// DOM ranges are live and participate in every layout and edit. For frequent words
// keep just the offsets, materializing marks near the reader's viewport.
function watchHighlights(pane: HTMLElement | null, hits: TextHit[], marks: Highlight) {
  if (!pane || hits.length <= 500 || !globalThis.IntersectionObserver) {
    for (const hit of hits) marks.add(rangeFor(hit));
    return;
  }
  const groups = new Map<Element, { hits: TextHit[]; ranges: Range[] }>();
  for (const hit of hits) {
    const el = hit.node.parentElement!;
    let group = groups.get(el);
    if (!group) {
      group = { hits: [], ranges: [] };
      groups.set(el, group);
    }
    group.hits.push(hit);
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const group = groups.get(entry.target)!;
      if (entry.isIntersecting) {
        if (group.ranges.length) continue;
        group.ranges = group.hits.map(rangeFor);
        for (const range of group.ranges) marks.add(range);
      } else {
        for (const range of group.ranges) marks.delete(range);
        group.ranges = [];
      }
    }
  }, { root: pane, rootMargin: "480px 0px" });
  for (const el of groups.keys()) observer.observe(el);
  return observer;
}

// DOM ranges keep Markdown links, code blocks and their copy actions intact.
export default function SearchText({ content, query, onSearch, modal = false, onReady }: {
  content: string; query: string; onSearch?: (term: string) => void; modal?: boolean; onReady?: (ready: true) => void;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => { if (ready) onReady?.(true); }, [ready, onReady]);
  const root = useRef<HTMLDivElement>(null);
  const [hits, setHits] = useState<TextHit[]>([]);
  const [index, setIndex] = useState(0);
  const name = modal ? "article-hit" : "preview-hit";
  useEffect(() => {
    if (!ready || !root.current || !query || !globalThis.CSS?.highlights || !globalThis.Highlight) {
      setHits([]);
      return;
    }
    const nodes = document.createTreeWalker(root.current, NodeFilter.SHOW_TEXT);
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const matches: TextHit[] = [];
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      if (node.parentElement?.closest("button, svg, [aria-hidden=true]")) continue;
      for (const hit of (node.textContent ?? "").matchAll(pattern)) {
        matches.push({ node, start: hit.index, end: hit.index + hit[0].length });
      }
    }
    const marks = new Highlight();
    const pane = root.current.closest<HTMLElement>(".find-reading, .article-detail-body");
    const observer = watchHighlights(pane, matches, marks);
    CSS.highlights.set(name, marks);
    setHits(matches);
    setIndex(0);
    return () => { observer?.disconnect(); CSS.highlights.delete(name); };
  }, [ready, content, query, name]);
  useEffect(() => {
    const hit = hits[index];
    if (!hit?.node.isConnected) return;
    const active = rangeFor(hit);
    const selected = new Highlight(active);
    selected.priority = 1;
    CSS.highlights.set(name + "-current", selected);
    const pane = root.current?.closest<HTMLElement>(".find-reading, .article-detail-body");
    if (pane) {
      const y = active.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (y < 55 || y > pane.clientHeight - 40) pane.scrollTop += y - pane.clientHeight / 3;
    }
    return () => { CSS.highlights.delete(name + "-current"); };
  }, [index, name, hits]);
  return <>
    {!!hits.length && <div className="find-matches">
      正文匹配 {index + 1} / {hits.length}
      {hits.length > 1 && <>
        <IconButton label="上一处匹配" variant="ghost" onClick={() => setIndex((index + hits.length - 1) % hits.length)}><ChevronUp size={16} /></IconButton>
        <IconButton label="下一处匹配" variant="ghost" onClick={() => setIndex((index + 1) % hits.length)}><ChevronDown size={16} /></IconButton>
      </>}
    </div>}
    <div ref={root}><DeferredMarkdown onReady={setReady} content={content} onWikiLink={onSearch} /></div>
  </>;
}
