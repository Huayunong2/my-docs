import { memo, useEffect, useLayoutEffect, useState, type ComponentProps } from "react";
import type MarkdownContent from "../MarkdownContent";

type Renderer = typeof MarkdownContent;
type Props = ComponentProps<Renderer> & { onReady?: (ready: true) => void };

let renderer: Renderer | undefined;
let pending: Promise<Renderer> | undefined;

export function loadMarkdown() {
  return pending ??= import("../MarkdownContent")
    .then(module => renderer = module.default)
    .catch(error => {
      pending = undefined;
      throw error;
    });
}

/** Keep the document shell and its focus target available during a cold load. */
function DeferredMarkdown({ onReady, ...props }: Props) {
  const [Renderer, setRenderer] = useState(() => renderer);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Renderer) return;
    let current = true;
    void loadMarkdown().then(
      component => { if (current) setRenderer(() => component); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [Renderer]);
  useLayoutEffect(() => {
    if (Renderer) onReady?.(true);
  }, [Renderer, onReady]);
  if (Renderer) return <Renderer {...props} />;
  if (failed) return (
    <div className="ui-plain-reading">
      <p role="status">排版资源暂不可用，以下显示原文。</p>
      <div className="whitespace-pre-wrap wrap-anywhere">{props.content}</div>
    </div>
  );
  return <div className="ui-loading" role="status">正在打开正文…</div>;
}

export default memo(DeferredMarkdown);
