import { queryOptions } from "@tanstack/react-query";
import * as api from "./api";

export interface StatsSnapshotSelection {
  year: number;
  month: number;
  monthFrom: string;
  monthTo: string;
  weekDate: string;
  weekFrom: string;
  weekTo: string;
}

// Each tab observes only its own data. Changing the selected week leaves
// the current month and its versions intact.
export function statsQueries(s: StatsSnapshotSelection) {
  const versions = (kind: api.ReviewKind, start: string, end: string) => queryOptions({
    queryKey: ["reviewVersions", kind, start, end],
    queryFn: ({ signal }) => api.listReviews(kind, start, end, { signal }),
  });
  return {
    records: queryOptions({
      queryKey: ["recordStats", "month", s.monthFrom],
      queryFn: async ({ signal }) => {
        const [overview, days] = await Promise.all([
          api.getStatsOverview(s.monthFrom, s.monthTo, { signal }),
          api.getMonthStats(s.year, s.month, { signal }),
        ]);
        return { overview, days };
      },
    }),
    week: queryOptions({
      queryKey: ["recordStats", "week", s.weekDate],
      queryFn: ({ signal }) => api.getWeekReview(s.weekDate, { signal }),
    }),
    weekly: versions("weekly", s.weekFrom, s.weekTo),
    monthly: versions("monthly", s.monthFrom, s.monthTo),
  };
}
