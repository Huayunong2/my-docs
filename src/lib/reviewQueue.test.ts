import { describe, expect, it } from "vitest";
import type { ReviewCard } from "./api";
import { afterGrade, startWith } from "./reviewQueue";

const stats = { due: 5, due_reviews: 4, new_cards: 1, total_confirmed: 8, reviewed_today: 2 };
const today = "2026-12-12";
const fresh = { id: "a", next_review_at: "", last_reviewed_at: "" } as ReviewCard;
const old = { id: "b", next_review_at: today, last_reviewed_at: "2026-12-01" } as ReviewCard;
const retry = { ...fresh, next_review_at: today, last_reviewed_at: today };

describe("review queue", () => {
  it("only promotes the selected question", () => {
    const list = [fresh, old, { ...old, id: "c" }];
    expect(startWith(list, list[2])).toEqual([list[2], fresh, old]);
    expect(startWith(list, fresh)).toBe(list);
  });
  it("moves a missed new question to the end as due and counts it once today", () => {
    const next = afterGrade([fresh, old], stats, "again", retry);
    expect(next.cards).toEqual([old, retry]);
    expect(next.stats).toEqual({ ...stats, reviewed_today: 3, new_cards: 0, due_reviews: 5 });
    const repeated = afterGrade([retry], next.stats, "again", retry);
    expect(repeated.cards).toEqual([retry]);
    expect(repeated.stats).toEqual(next.stats);
    const done = afterGrade([retry], next.stats, "good", { ...retry, next_review_at: "2026-12-16" });
    expect(done.cards).toEqual([]);
    expect(done.stats).toEqual({ ...next.stats, due: 4, due_reviews: 4 });
  });
  it("distinguishes completing a batch from finishing all outstanding questions", () => {
    const next = afterGrade([old], stats, "easy", { ...old, last_reviewed_at: today });
    expect(next.cards).toEqual([]);
    expect(next.stats).toEqual({ ...stats, due: 4, due_reviews: 3, reviewed_today: 3 });
  });
});
