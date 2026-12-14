import type { QueryClient } from "@tanstack/react-query";
import * as api from "./api";

type Relations = Pick<api.KnowledgeCard, "related_ids" | "declared_related_ids">;

export function declaredRelatedIds(card: Relations): string[] {
  return card.declared_related_ids ?? card.related_ids ?? [];
}

export function changedRelatedIds(card: Relations, ids: string[]) {
  const original = declaredRelatedIds(card);
  return original.length === ids.length && original.every((id, index) => id === ids[index]) ? undefined : ids;
}

export async function refreshKnowledgeMetadata(queryClient: QueryClient) {
  // A read started before the save may still contain the old relationships.
  // fetchQuery below forces one fresh read for mounted and hidden views alike.
  await Promise.all([
    queryClient.cancelQueries({ queryKey: api.knowledgeQueryKeys.tags }),
    queryClient.cancelQueries({ queryKey: api.knowledgeQueryKeys.projects }),
  ]);

  const [tags, projects] = await Promise.all([
    queryClient.fetchQuery({
      queryKey: api.knowledgeQueryKeys.tags,
      queryFn: ({ signal }) => api.listKnowledgeTags({ signal }),
      staleTime: 0,
    }),
    queryClient.fetchQuery({
      queryKey: api.knowledgeQueryKeys.projects,
      queryFn: ({ signal }) => api.listSpaces({ signal }),
      staleTime: 0,
    }),
  ]);

  return { tags, projects };
}
