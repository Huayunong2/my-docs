import type { ArticleSummary, KnowledgeCard, Review } from "./api";
import { knowledgeExcerpt, knowledgeMatch } from "./knowledgePresentation";

export type SearchScope = "all" | "articles" | "cards" | "reviews";
export type SearchHit = { title: string; key: string; date: string } & (
  | { kind: "articles"; item: ArticleSummary }
  | { kind: "cards"; item: KnowledgeCard }
  | { kind: "reviews"; item: Review }
);

export function searchHits(articles: ArticleSummary[], cards: KnowledgeCard[], reviews: Review[], query: string) {
  const hits: SearchHit[] = [
    ...articles.map(item => ({ kind: "articles" as const, item, key: "a-" + item.id, title: item.title, date: item.date })),
    ...cards.map(item => ({ kind: "cards" as const, item, key: "c-" + item.id, title: item.title, date: item.updated_at })),
    ...reviews.map(item => ({ kind: "reviews" as const, item, key: "r-" + item.id, title: item.title, date: item.period_end })),
  ];
  const term = query.trim().toLowerCase();
  const score = ({ title }: SearchHit) => {
    const name = title.trim().toLowerCase();
    return name === term ? 2 : name.includes(term) ? 1 : 0;
  };
  // Rank only the returned candidates. Other pages remain in server order.
  return hits.sort((a, b) => score(b) - score(a) || b.date.slice(0, 10).localeCompare(a.date.slice(0, 10)));
}

export function excerptNear(text: string, query: string) {
  const found = knowledgeMatch(text, query);
  const context = found && found.before.length > 32
    ? "…" + Array.from(found.before.slice(-64)).slice(-24).join("") + found.hit + found.after.slice(0, 240)
    : text;
  return knowledgeExcerpt(context, 160);
}

export function recentTerms(raw: string | null) {
  try {
    const values: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(values) ? values.filter((v): v is string => typeof v === "string" && !!v.trim()).slice(0, 8) : [];
  } catch {
    return [];
  }
}

export function addTerm(terms: string[], query: string) {
  const q = query.trim();
  return q ? [q, ...terms.filter(t => t.toLowerCase() !== q.toLowerCase())].slice(0, 8) : terms;
}
