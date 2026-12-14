import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { getArticle, getServerUrl } from "./api";

export function articleDetailQuery(id: string | null) {
  return queryOptions({
    queryKey: ["sourceDocument", "article", getServerUrl(), id],
    queryFn: ({ signal }) => getArticle(id!, { signal }),
    enabled: !!id,
    staleTime: 15_000,
    gcTime: 60_000,
  });
}

// Daily edits affect the month view, recent entries, full-text hits and open previews.
export function invalidateArticleQueries(client: QueryClient, change?: { removedId: string }) {
  const keys = [
    ["journalList"], ["journalMonth"], ["archiveMonths"],
    ["searchStart"],
    ["knowledgeSearch", "articles"], ["articleTagSuggestions"],
    ["recordStats"],
  ];
  if (change) {
    client.removeQueries({ queryKey: articleDetailQuery(change.removedId).queryKey, exact: true });
  } else {
    keys.push(["sourceDocument", "article"]);
  }
  return Promise.all(keys.map(queryKey => client.invalidateQueries({ queryKey })));
}
