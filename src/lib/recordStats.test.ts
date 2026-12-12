import { expect, it } from "vitest";
import { recordStats } from "./recordStats";

function day(n: number, words?: number, exempt = false) {
  const date = `2026-12-0${n}`;
  return {
    date, has_article: words !== undefined, word_count: words ?? 0,
    id: null, title: "", mood: "",
    exemption: exempt ? { date, reason: "休息", note: "" } : null,
  };
}

it("keeps planned days separate from missed days and stops the trend at today", () => {
  const { counts, trend, peak } = recordStats([
    day(1, 300), day(2), day(3, 0), day(4, 520), day(5, undefined, true), day(6),
  ], "2026-12-04");
  expect(counts).toEqual({ written: 3, exempt: 1, missed: 1, future: 1 });
  expect(trend.map(d => d.total)).toEqual([300, 300, 300, 820]);
  expect(peak?.date).toBe("2026-12-04");
});

it("shows no invented data in an upcoming month", () => {
  const result = recordStats([day(1), day(2)], "2026-11-30");
  expect(result.trend).toEqual([]);
  expect(result.peak).toBeUndefined();
  expect(result.counts.future).toBe(2);
});

it("counts an article once even if a date status exists and includes all past dates", () => {
  const result = recordStats([day(1, 10, true), day(2, undefined, true), day(3)], "2027-01-02");
  expect(result.trend.map(d => d.total)).toEqual([10, 10, 10]);
  expect(result.counts).toEqual({ written: 1, exempt: 1, missed: 1, future: 0 });
});
