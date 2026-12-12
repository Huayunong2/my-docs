/** Display helpers only. Stored knowledge and counts remain server-owned. */
export function knowledgeExcerpt(markdown: string, limit = 180): string {
  const plain = markdown
    .replace(/```[^\n]*\n([\s\S]*?)```/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Strip known HTML markup, not C++ templates or comparison operators.
    .replace(
      /<\/?(?:p|br|div|span|strong|em|a|img|blockquote|h[1-6]|ul|ol|li|pre|code)(?:\s[^>]*)?\s*\/?>/gi,
      " ",
    )
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/[*`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const characters = Array.from(plain);
  const length = Math.max(0, Math.floor(limit));
  return characters.length > length
    ? `${characters.slice(0, length).join("")}…`
    : plain;
}

export function knowledgeDate(value?: string): string {
  if (!value) return "未记录";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : "未记录";
}

export function isKnowledgeShortcut(
  event: Pick<
    KeyboardEvent,
    "target" | "isComposing" | "ctrlKey" | "metaKey" | "altKey"
  >,
): boolean {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey)
    return false;
  const target = event.target;
  if (typeof Element === "undefined" || !(target instanceof Element))
    return true;
  return !target.closest(
    'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="combobox"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], .cm-editor',
  );
}

/** Locate a literal match in the server's short preview, retaining a little context. */
export function knowledgeMatch(text: string, query: string) {
  const term = query.trim();
  if (!term) return null;
  // Treat C++ names, brackets and other punctuation literally.
  const match = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu").exec(text);
  if (!match) return null;
  return { before: text.slice(0, match.index), hit: match[0], after: text.slice(match.index + match[0].length) };
}

export function knowledgePreview(card: { content: string; source_excerpt: string; tags: string[] }, query: string) {
  if (!query.trim()) return knowledgeExcerpt(card.content);
  const body = knowledgeExcerpt(card.content, card.content.length);
  for (const [label, text] of [
    ["", body],
    ["标签 · ", card.tags.join("、")],
    ["来源 · ", knowledgeExcerpt(card.source_excerpt, card.source_excerpt.length)],
  ]) {
    const match = knowledgeMatch(text, query);
    if (!match) continue;
    const context = Array.from(match.before);
    const start = context.length > 17 ? "…" + context.slice(-17).join("") : match.before;
    return label + start + match.hit + Array.from(match.after).slice(0, 150).join("");
  }
  return knowledgeExcerpt(card.content);
}
