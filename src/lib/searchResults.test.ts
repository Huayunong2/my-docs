import { expect, it } from "vitest";
import { addTerm, excerptNear, recentTerms, searchHits } from "./searchResults";
import type { ArticleSummary, KnowledgeCard, Review } from "./api";

it("ranks exact titles and partial titles ahead of newer body hits across scopes", () => {
  const article = { id: "1", title: "实验", date: "2026-12-12" } as ArticleSummary;
  const card = { id: "1", title: "C++", updated_at: "2025-12-10" } as KnowledgeCard;
  const review = { id: "1", title: "C++ 周报", period_end: "2026-12-05" } as Review;
  expect(searchHits([article], [card], [review], "c++").map(hit => hit.key)).toEqual(["c-1", "r-1", "a-1"]);
  expect(searchHits([article], [card], [review], "正文").map(hit => hit.key)).toEqual(["a-1", "r-1", "c-1"]);
});

it("locates literal matches beyond the beginning of long text", () => {
  const context = excerptNear("前文".repeat(400) + "参阅 std::vector<int> 和 C++", "std::vector<int>");
  expect(context).toContain("参阅 std::vector<int> 和 C++");
  expect(context.length).toBeLessThan(100);
});

it("keeps up to eight distinct recent searches and tolerates invalid storage", () => {
  expect(recentTerms("{invalid")).toEqual([]);
  expect(recentTerms('[1,"ok",null]')).toEqual(["ok"]);
  expect(addTerm(["abc", "cpp"], " CPP ")).toEqual(["CPP", "abc"]);
  expect(addTerm(Array.from({length: 8}, (_, i) => String(i)), "next")).toHaveLength(8);
});
