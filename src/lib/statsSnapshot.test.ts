import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { statsQueries } from "./statsSnapshot";

const selection = {
  year: 2026, month: 7, monthFrom: "2026-07-01", monthTo: "2026-07-31",
  weekDate: "2026-06-18", weekFrom: "2026-06-15", weekTo: "2026-06-21",
};
afterEach(() => vi.restoreAllMocks());

describe("statsQueries", () => {
  it("uses the selected week as the single anchor for weekly stats and reviews", async () => {
    const port = {
      getWeekReview: vi.spyOn(api, "getWeekReview").mockResolvedValue({} as api.WeekReview),
      listReviews: vi.spyOn(api, "listReviews").mockResolvedValue([]),
      getStatsOverview: vi.spyOn(api, "getStatsOverview"),
    };
    const client = new QueryClient();
    const { week, weekly } = statsQueries(selection);
    await Promise.all([client.fetchQuery(week), client.fetchQuery(weekly)]);
    expect(port.getWeekReview).toHaveBeenCalledWith("2026-06-18", { signal: expect.any(AbortSignal) });
    expect(port.listReviews).toHaveBeenCalledWith("weekly", "2026-06-15", "2026-06-21", { signal: expect.any(AbortSignal) });
    expect(port.getStatsOverview).not.toHaveBeenCalled();
    client.clear();
  });

  it("loads just the month for the records view and cancels both reads on a period change", async () => {
    const overview = vi.spyOn(api, "getStatsOverview").mockImplementation(() => new Promise(() => {}));
    const days = vi.spyOn(api, "getMonthStats").mockImplementation(() => new Promise(() => {}));
    const week = vi.spyOn(api, "getWeekReview");
    const versions = vi.spyOn(api, "listReviews");
    const client = new QueryClient();
    const { records } = statsQueries(selection);
    const loading = client.prefetchQuery(records);
    expect(overview).toHaveBeenCalledWith("2026-07-01", "2026-07-31", { signal: expect.any(AbortSignal) });
    expect(days).toHaveBeenCalledWith(2026, 7, { signal: expect.any(AbortSignal) });
    expect(week).not.toHaveBeenCalled();
    expect(versions).not.toHaveBeenCalled();
    await client.cancelQueries({ queryKey: records.queryKey });
    await loading;
    expect(overview.mock.calls[0][2]?.signal?.aborted).toBe(true);
    expect(days.mock.calls[0][2]?.signal?.aborted).toBe(true);
    client.clear();
  });
});
