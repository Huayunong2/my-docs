import { useCallback, useEffect, useRef, type UIEvent } from "react";

type BrowsePosition = { resetKey: string; top: number; selected: string | null };
// UI navigation state only: one last browsing context per server, never record content.
const browsePositions = new Map<string, BrowsePosition>();

/** Preserve a responsive viewport; optional scope also survives a route remount. */
export function useReadingScroll(resetKey: string, scope?: string, ready = true, scrollInShell = false) {
  const saved = scope ? browsePositions.get(scope) : undefined;
  const ref = useRef<HTMLDivElement | null>(null);
  const position = useRef(saved?.resetKey === resetKey ? saved.top : 0);
  const previous = useRef({ resetKey, scope });
  if (previous.current.resetKey !== resetKey || previous.current.scope !== scope) {
    previous.current = { resetKey, scope };
    position.current = saved?.resetKey === resetKey ? saved.top : 0;
  }

  const viewport = useCallback(() => {
    return scrollInShell ? ref.current?.closest<HTMLElement>("#main-content") : ref.current;
  }, [scrollInShell]);
  const attach = useCallback((node: HTMLDivElement | null) => {
    ref.current = node;
    if (!node || !ready) return;
    const target = viewport();
    if (target) target.scrollTop = position.current;
  }, [ready, viewport]);

  const record = useCallback((top: number) => {
    if (!ready) return;
    position.current = top;
    if (scope) {
      const existing = browsePositions.get(scope);
      browsePositions.set(scope, { resetKey, top, selected: existing?.resetKey === resetKey ? existing.selected : null });
    }
  }, [resetKey, scope, ready]);
  const onScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    if (!scrollInShell) record(event.currentTarget.scrollTop);
  }, [record, scrollInShell]);

  useEffect(() => {
    const target = viewport();
    if (!target || !ready) return;
    target.scrollTop = position.current;
    if (!scrollInShell) return;
    const saveScroll = () => record(target.scrollTop);
    target.addEventListener("scroll", saveScroll, { passive: true });
    return () => target.removeEventListener("scroll", saveScroll);
  }, [viewport, resetKey, scope, ready, record, scrollInShell]);

  const rememberSelection = useCallback((id: string, targetScope = scope) => {
    if (!targetScope) return;
    const existing = browsePositions.get(targetScope);
    const top = scope ? viewport()?.scrollTop ?? position.current : existing?.resetKey === resetKey ? existing.top : 0;
    browsePositions.set(targetScope, { resetKey, top, selected: id });
  }, [resetKey, scope, viewport]);
  return { ref, attach, onScroll, rememberSelection, selected: saved?.resetKey === resetKey ? saved.selected : null };
}
