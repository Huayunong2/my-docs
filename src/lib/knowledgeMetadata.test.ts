import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { changedRelatedIds, declaredRelatedIds, refreshKnowledgeMetadata } from "./knowledgeMetadata";

afterEach(() => vi.restoreAllMocks());

it("keeps incoming links read-only, including when the outgoing set is empty", () => {
  const card = { declared_related_ids: [], related_ids: ["incoming"] };
  expect(declaredRelatedIds(card)).toEqual([]);
  expect(changedRelatedIds(card, [])).toBeUndefined();
  expect(changedRelatedIds(card, ["new"])).toEqual(["new"]);
  expect(changedRelatedIds({ declared_related_ids: ["outgoing"] }, [])).toEqual([]);
  expect(declaredRelatedIds({ related_ids: ["legacy"] })).toEqual(["legacy"]);
});

describe("refreshKnowledgeMetadata", () => {
  it("refreshes mounted labels once and keeps last good values when a refresh fails", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tags = [{ tag: "设计", count: 1 }];
    const read = vi.spyOn(api, "listKnowledgeTags").mockResolvedValue(tags);
    vi.spyOn(api, "listSpaces").mockResolvedValue([]);
    const observer = new QueryObserver(client, {
      queryKey: api.knowledgeQueryKeys.tags, queryFn: () => api.listKnowledgeTags(),
      initialData: [], staleTime: 60_000,
    });
    const stop = observer.subscribe(() => {});
    try {
      await refreshKnowledgeMetadata(client);
      expect(read).toHaveBeenCalledTimes(1);
      read.mockRejectedValue(new Error("offline"));
      await expect(refreshKnowledgeMetadata(client)).rejects.toThrow("offline");
      expect(observer.getCurrentResult()).toMatchObject({ data: tags, isRefetchError: true });
    } finally {
      stop();
      client.clear();
    }
  });

  it("reads fresh tag and space data after a card changes its relationships", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(api.knowledgeQueryKeys.tags, [{ tag: "旧标签", count: 1 }]);
    queryClient.setQueryData(api.knowledgeQueryKeys.projects, [{ name: "旧空间", count: 1, total_count: 1 }]);

    const freshTags = [{ tag: "新标签", count: 2 }];
    const freshSpaces = [{ name: "C++", count: 2, total_count: 2, article_count: 0, kind: "topic" as const, status: "active" as const }];
    vi.spyOn(api, "listKnowledgeTags").mockResolvedValue(freshTags);
    vi.spyOn(api, "listSpaces").mockResolvedValue(freshSpaces);

    const result = await refreshKnowledgeMetadata(queryClient);

    expect(result).toEqual({ tags: freshTags, projects: freshSpaces });
    expect(queryClient.getQueryData(api.knowledgeQueryKeys.tags)).toEqual(freshTags);
    expect(queryClient.getQueryData(api.knowledgeQueryKeys.projects)).toEqual(freshSpaces);
  });
});
