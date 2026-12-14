import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { invalidateReviewQueries } from "./reviewQueries";

it("keeps search, the library, sources and the changed period in sync", async () => {
  const client = new QueryClient();
  const changed = { id: "v2", kind: "weekly" as const, period_start: "2026-12-07", period_end: "2026-12-13" };
  const affected = [
    ["unifiedSearch", "reviews", "正文"], ["reviewLibrary", "local"],
    ["sourceDocument", "review", "v2", "local"],
    ["reviewVersions", "weekly", "2026-12-07", "2026-12-13"],
  ];
  const others = [
    ["reviewVersions", "monthly", "2026-12-01", "2026-12-31"],
    ["sourceDocument", "review", "v1", "local"], ["recordStats", "week"],
  ];
  for (const key of [...affected, ...others]) client.setQueryData(key, []);
  await invalidateReviewQueries(client, changed);
  for (const key of affected) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of others) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});
