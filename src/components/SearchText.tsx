import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import MarkdownContent from "./MarkdownContent";
import { IconButton } from "./ui/button";

// DOM ranges keep Markdown links, code blocks and their copy actions intact.
export default function SearchText({ content, query, onSearch, modal = false }: {
  content: string; query: string; onSearch?: (term: string) => void; modal?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [index, setIndex] = useState(0);
  const name = modal ? "article-hit" : "preview-hit";
  useEffect(() => {
    if (!root.current || !query || !globalThis.CSS?.highlights || !globalThis.Highlight) return;
    const nodes = document.createTreeWalker(root.current, NodeFilter.SHOW_TEXT);
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const matches: Range[] = [];
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      if (node.parentElement?.closest("button, svg, [aria-hidden=true]")) continue;
      for (const hit of (node.textContent ?? "").matchAll(pattern)) {
        const range = new Range();
        range.setStart(node, hit.index);
        range.setEnd(node, hit.index + hit[0].length);
        matches.push(range);
      }
    }
    const marks = new Highlight();
    for (const match of matches) marks.add(match);
    CSS.highlights.set(name, marks);
    setRanges(matches);
    setIndex(0);
    return () => { CSS.highlights.delete(name); };
  }, [content, query, name]);
  useEffect(() => {
    const active = ranges[index];
    if (!active || !active.startContainer.isConnected) return;
    const selected = new Highlight(active);
    selected.priority = 1;
    CSS.highlights.set(name + "-current", selected);
    const pane = root.current?.closest<HTMLElement>(".find-reading, .article-detail-body");
    if (pane) {
      const y = active.getBoundingClientRect().top - pane.getBoundingClientRect().top;
      if (y < 55 || y > pane.clientHeight - 40) pane.scrollTop += y - pane.clientHeight / 3;
    }
    return () => { CSS.highlights.delete(name + "-current"); };
  }, [index, name, ranges]);
  return <>
    {!!ranges.length && <div className="find-matches">
      正文匹配 {index + 1} / {ranges.length}
      {ranges.length > 1 && <>
        <IconButton label="上一处匹配" variant="ghost" onClick={() => setIndex((index + ranges.length - 1) % ranges.length)}><ChevronUp size={16} /></IconButton>
        <IconButton label="下一处匹配" variant="ghost" onClick={() => setIndex((index + 1) % ranges.length)}><ChevronDown size={16} /></IconButton>
      </>}
    </div>}
    <div ref={root}><MarkdownContent content={content} onWikiLink={onSearch} /></div>
  </>;
}
