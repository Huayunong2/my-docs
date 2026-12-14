import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { articleDetailQuery, invalidateArticleQueries } from "./articleQueries";
import { knowledgeQueryKeys } from "./api";

afterEach(() => vi.unstubAllGlobals());

it("refreshes daily record views after edits, deletion or undo without discarding unrelated results", async () => {
  const client = new QueryClient();
  const affected = [
    ["journalList", "local", "timeline"],
    ["journalList", "local", "trash"],
    ["archiveMonths", "local"],
    ["journalMonth", "local", "2026-12"],
    ["searchStart", "local"],
    knowledgeQueryKeys.search("articles", "复习"),
    ["articleTagSuggestions", "local"],
    ["recordStats", "month", "2026-12-01"],
    ["recordStats", "week", "2026-12-16"],
    ["sourceDocument", "article", "local", "record"],
  ];
  const unrelated = [knowledgeQueryKeys.search("cards", "复习"), ["unifiedSearch", "reviews"]];
  for (const key of [...affected, ...unrelated]) client.setQueryData(key, ["cached"]);
  await invalidateArticleQueries(client);
  for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of unrelated) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

it("refreshes card search and recent knowledge when the knowledge library changes", async () => {
  const client = new QueryClient();
  const cards = [knowledgeQueryKeys.search("cards", "范例"), knowledgeQueryKeys.search("cards", "", 1, 5)];
  const records = knowledgeQueryKeys.search("articles", "范例");
  for (const key of [...cards, records]) client.setQueryData(key, []);
  await client.invalidateQueries({ queryKey: knowledgeQueryKeys.cardsRoot });
  for (const key of cards) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(records)?.isInvalidated).toBe(false);
  client.clear();
});

it("forgets only the deleted document and keeps the next open record fresh", async () => {
  vi.stubGlobal("window", {});
  const client = new QueryClient();
  const first = articleDetailQuery("removed").queryKey;
  const other = articleDetailQuery("reading").queryKey;
  const record = { date: "2026-12-10", title: "", content: "", mood: "", tags: [], word_count: 0, created_at: "", updated_at: "" };
  client.setQueryData(first, { ...record, id: "removed" });
  client.setQueryData(other, { ...record, id: "reading" });
  client.setQueryData(["journalList"], []);
  await invalidateArticleQueries(client, { removedId: "removed" });
  expect(client.getQueryData(first)).toBeUndefined();
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  expect(client.getQueryState(["journalList"])?.isInvalidated).toBe(true);
  client.clear();
});
