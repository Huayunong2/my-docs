import { queryOptions, type QueryClient } from "@tanstack/react-query";
import * as api from "./api";

// The badge and review settings need the same counters, not two copies of a question.
export function dueStatsQuery() {
  return queryOptions({
    queryKey: [...api.reviewQueryKeys.due, api.getServerUrl()] as const,
    queryFn: async ({ signal }) => (await api.getDueReviewCards(1, { signal })).stats,
    staleTime: 60_000,
  });
}

export function reviewDocumentQuery(id: string) {
  return queryOptions({
    queryKey: ["sourceDocument", "review", id, api.getServerUrl()],
    queryFn: ({ signal }) => api.getReview(id, { signal }),
    staleTime: 30_000,
    gcTime: 60_000,
  });
}

// New versions are inserted into the active period by StatsPage. Only edits
// to existing versions need to refresh the saved document and that period.
export function invalidateReviewQueries(client: QueryClient,
  changed?: Pick<api.Review, "id" | "kind" | "period_start" | "period_end">,
) {
  const keys = [["reviewLibrary"], ["unifiedSearch", "reviews"]];
  if (changed) {
    keys.push(["sourceDocument", "review", changed.id]);
    keys.push(["reviewVersions", changed.kind, changed.period_start, changed.period_end]);
  }
  return Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey })));
}
