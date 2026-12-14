// Two disposable loopback instances. No existing API, files or credentials are used.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve, join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const binary = resolve("server/target/debug/daily-summary" + (process.platform === "win32" ? ".exe" : ""));
await mkdir(".tmp", { recursive: true });
const root = await mkdtemp(resolve(".tmp/agents-"));
const processes = [];
async function instance() {
  const portProbe = createServer().listen(0, "127.0.0.1");
  await once(portProbe, "listening");
  const address = "127.0.0.1:" + portProbe.address().port;
  await new Promise((resolve) => portProbe.close(resolve));
  const url = "http://" + address + "/api";
  const home = await mkdtemp(join(root, "host-"));
  const owner = randomBytes(32).toString("hex");
  const localTest = randomBytes(32).toString("hex");
  const child = spawn(binary, [], {
    cwd: home,
    stdio: "ignore",
    env: {
      PATH: process.env.PATH,
      HOME: home,
      TMPDIR: home,
      XDG_DATA_HOME: home,
      APPDATA: home,
      DAILY_SUMMARY_BIND: address,
      DAILY_SUMMARY_TOKEN: owner,
      DAILY_SUMMARY_LOCAL_AI_ACCESS: "1",
      DAILY_SUMMARY_LOCAL_AI_TOKEN: localTest,
      DAILY_SUMMARY_ALLOWED_ORIGINS: "https://daily.example",
    },
  });
  processes.push(child);
  for (let n = 0; n < 120; n++) {
    if (child.exitCode !== null) throw Error("fixture exited");
    if (
      await fetch(url + "/health", { headers: { Authorization: "Bearer " + owner } }).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await delay(50);
  }
  async function api(path, body, token = owner, expected = 200, method = body ? "POST" : "GET", extra = {}) {
    const response = await fetch(url + path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...extra,
      },
      body: body && JSON.stringify(body),
    });
    assert.equal(response.status, expected, method + " " + path + " status " + response.status);
    if (expected !== 200) return;
    return response.json();
  }
  const rpc = (token, method, params = {}) =>
    api("/mcp", { jsonrpc: "2.0", id: randomUUID(), method, params }, token);
  const call = async (token, name, args = {}, failure) => {
    const reply = await rpc(token, "tools/call", { name, arguments: args });
    assert.ok(reply.result, name + " returned a protocol error");
    const result = reply.result.structuredContent;
    if (failure) assert.equal(result?.code, failure, name);
    else assert.ok(!reply.result.isError, name + " failed: " + result?.code);
    return result;
  };
  const issue = (permissions) => api("/agent/connections", { name: "测试工作区", permissions });
  return { url, api, rpc, call, issue, owner, localTest };
}

try {
  const a = await instance();
  const unauth = await fetch(a.url + "/mcp", { method: "POST", body: "{}" });
  assert.equal(unauth.status, 401);
  await a.api("/agent/connections", null, a.localTest, 403);
  await a.api("/mcp", {}, a.localTest, 401);
  const read = await a.issue(["read"]);
  const grant = { name: "快捷接入", permissions: ["read"] };
  await a.api("/agent/pairings", grant, "", 401);
  await a.api("/agent/pairings", grant, a.localTest, 403);
  await a.api("/agent/pairings", grant, read.token, 401);
  const pending = await a.api("/agent/pairings", grant);
  const pairPath = "/mcp/pair/" + pending.id;
  assert(pending.code?.startsWith("dspair_") && !pending.token);
  const dashboard = await a.api("/agent/connections");
  assert(dashboard.pairing_supported && !JSON.stringify(dashboard).includes(pending.code));
  assert(!("pairing_ttl_seconds" in dashboard) && !("expires_at" in pending));
  assert.equal(dashboard.clients.find((c) => c.id === pending.id).pairing_pending, true);
  await a.api("/mcp", {}, pending.code, 401);
  await a.api("/articles", null, pending.code, 401);
  await a.api(pairPath, {}, a.owner, 401);
  await a.api(pairPath, {}, read.token, 401);
  await a.api(pairPath, {}, pending.code, 403, "POST", { Origin: "https://invalid.example" });
  await a.api("/mcp/pair/" + read.id, {}, pending.code, 401);
  const renewed = await a.api("/agent/pairings/" + pending.id, {});
  await a.api(pairPath, {}, pending.code, 401);
  const redeem = () =>
    fetch(a.url + pairPath, {
      method: "POST",
      headers: { Authorization: "Bearer " + renewed.code },
      redirect: "error",
    });
  const attempts = await Promise.all([redeem(), redeem()]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 401]);
  const response = attempts.find((r) => r.ok);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const paired = await response.json();
  assert(
    paired.token?.startsWith("dsmcp_") && paired.id === pending.id && paired.instance === dashboard.instance,
  );
  await a.api("/agent/pairings/" + pending.id, {}, undefined, 409);
  await a.api(pairPath, {}, renewed.code, 401);
  assert.deepEqual((await a.call(paired.token, "get_workspace_info")).permissions, ["read"]);
  const updated = await a.api("/agent/connections");
  assert(!JSON.stringify(updated).includes(paired.token));
  assert.equal(updated.clients.find((c) => c.id === pending.id).pairing_pending, false);
  await a.api("/agent/connections/" + pending.id, null, undefined, 204, "DELETE");
  await a.api("/mcp", {}, paired.token, 401);
  const cancelled = await a.api("/agent/pairings", grant);
  await a.api("/agent/connections/" + cancelled.id, null, undefined, 204, "DELETE");
  await a.api("/mcp/pair/" + cancelled.id, {}, cancelled.code, 401);
  console.log("PASS one-time pairing, concurrent redemption, scopes, renewal and cancellation");
  const workspace = await a.call(read.token, "get_workspace_info");
  assert.equal(workspace.instance, (await a.api("/agent/connections")).instance);
  assert.deepEqual(workspace.permissions, ["read"]);
  const init = await a.rpc(read.token, "initialize", {
    protocolVersion: "2025-06-18",
    clientInfo: { name: "test", version: "1" },
    capabilities: {},
  });
  assert.ok(init.result?.capabilities?.tools);
  await a.api("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, read.token, 202);
  await a.api("/mcp", {}, "", 401);
  await a.api("/mcp", {}, undefined, 401);
  await a.api("/mcp", {}, read.token, 403, "POST", { Origin: "https://invalid.example" });
  await a.api("/articles", null, read.token, 401);
  const listed = await a.rpc(read.token, "tools/list");
  assert(listed.result.tools.some((t) => t.name === "get_record"));
  assert(!listed.result.tools.some((t) => t.name === "write_record"));
  await a.call(read.token, "write_record", {}, "forbidden");
  assert(!JSON.stringify(await a.api("/agent/connections")).includes(read.token));
  await a.api("/agent/connections/" + read.id, null, undefined, 204, "DELETE");
  await a.api("/mcp", {}, read.token, 401);
  console.log("PASS MCP handshake, isolated scopes, origin and revocation");
  const writer = await a.issue(["read", "write", "review"]);
  const writeOnly = await a.issue(["write"]);
  await a.call(writeOnly.token, "get_record", { date: "2026-01-01" }, "forbidden");
  await a.call(writeOnly.token, "prepare_export", {}, "forbidden");
  const tool = (name, params, failure) => a.call(writer.token, name, params, failure);
  const date = "2026-12-14";
  const row = {
    request_id: randomUUID(),
    date,
    title: "周一",
    content: "来自测试",
    spaces: ["工程"],
    tags: ["记录"],
  };
  const saved = await tool("write_record", row);
  assert.deepEqual(await tool("write_record", row), saved);
  await tool("write_record", { ...row, content: "a" }, "request_id_conflict");
  const original = await a.api("/articles/today?date=" + date);
  assert.equal(original.revision, saved.revision);
  assert.equal(original.content, row.content);
  await a.api("/articles/today?date=" + date + "&known=" + original.revision, null, undefined, 204);
  await a.api("/articles", { ...row, mood: "", expected_revision: "absent" }, undefined, 409);
  await tool("write_record", { ...row, request_id: randomUUID(), mode: "create" }, "conflict");
  const change = { request_id: randomUUID(), date, content: "笔记" };
  await tool("write_record", change);
  const latest = await tool("get_record", { date });
  assert.equal(latest.content, row.content + "\n\n笔记");
  await a.api(
    "/articles/" + original.id,
    { ...row, mood: "", expected_revision: original.revision },
    undefined,
    409,
    "PUT",
  );
  const overwrite = {
    ...change,
    mode: "replace",
    request_id: randomUUID(),
    expected_revision: latest.revision,
  };
  await tool("write_record", overwrite, "forbidden");
  await a.api(
    "/agent/connections/" + writer.id,
    { name: "编辑", permissions: ["read", "write", "replace", "review"] },
    undefined,
    200,
    "PUT",
  );
  await tool("write_record", { ...overwrite, expected_revision: saved.revision }, "conflict");
  const replaced = await tool("write_record", overwrite);
  const versions = await a.api("/agent/versions");
  const preview = await a.api("/agent/versions/" + versions[0].id);
  assert.equal(preview.original.content, latest.content);
  await a.api("/agent/versions/" + versions[0].id, { expected_revision: latest.revision }, undefined, 409);
  await a.api("/agent/versions/" + versions[0].id, { expected_revision: replaced.revision });
  assert.equal((await tool("get_record", { id: saved.id })).content, latest.content);
  assert.equal((await tool("list_records", { space: "工程", tag: "记录", from: date })).items.length, 1);
  const period = { kind: "weekly", date };
  const context = await tool("get_period_context", period);
  assert.deepEqual(context.source_article_ids, [saved.id]);
  const review = {
    ...period,
    request_id: randomUUID(),
    title: "周回顾",
    content: "测试总结",
    source_article_ids: [saved.id],
  };
  await tool("write_review", { ...review, source_article_ids: ["missing"] }, "invalid_source");
  const draft = await tool("write_review", review);
  assert.deepEqual(await tool("write_review", review), draft);
  assert.equal((await tool("get_review", { id: draft.id })).status, "draft");
  const next = await tool("write_review", { ...review, status: "confirmed", request_id: randomUUID() });
  assert.equal(next.version, 2);
  const month = await tool("get_period_context", { kind: "monthly", date });
  assert.deepEqual(month.source_review_ids, [next.id]);
  assert.equal((await tool("list_reviews", {})).total, 2);
  for (const name of ["get_statistics", "search_all", "list_spaces", "search_knowledge"])
    await tool(name, name === "search_all" ? { query: "测试" } : {});
  console.log("PASS records, conflicts, restore, reviews, knowledge and statistics");
  if (process.env.AGENT_UI_ORIGIN) await browserCheck(a, tool, date, draft.url);
  const b = await instance();
  const card = await a.api("/knowledge-cards", {
    title: "测试知识",
    content: "来自测试",
    card_type: "concept",
    status: "confirmed",
    projects: ["工程"],
    source_article_id: saved.id,
    source_date: date,
    source_excerpt: "来自测试",
  });
  const questions = await a.api("/knowledge-cards/" + card.id + "/review-items");
  assert(questions.length > 0);
  await a.api("/review/" + questions[0].id + "/grade", { grade: "good" });
  assert.equal((await tool("get_knowledge", { id: card.id })).id, card.id);
  assert.equal((await tool("search_knowledge", { space: "工程" })).total, 1);
  const source = await a.issue(["export"]);
  const dest = await b.issue(["import"]);
  const prep = () => b.call(dest.token, "prepare_import");
  const status = (transfer_id) => b.call(dest.token, "get_transfer_status", { transfer_id });
  const commit = (s, replace = false, failure) =>
    b.call(
      dest.token,
      "commit_import",
      {
        transfer_id: s.transfer_id,
        sha256: s.sha256,
        target_instance: s.target_instance,
        target_revision: s.target_revision,
        replace,
      },
      failure,
    );
  await a.api("/day-exemptions/2026-12-15", { reason: "休息" }, undefined, 200, "PUT");
  await a.api("/review/settings", { new_cards_per_day: 8, session_limit: 18 }, undefined, 200, "PUT");
  const monthly = await tool("write_review", {
    kind: "monthly",
    date,
    title: "月回顾",
    content: "测试",
    request_id: randomUUID(),
    source_review_ids: [next.id],
  });
  assert.deepEqual((await tool("get_review", { id: monthly.id })).source_review_ids, [next.id]);
  const beforeTransfer = await tool("get_record", { date });
  const exp = await a.call(source.token, "prepare_export");
  const imp = await prep();
  await a.api("/mcp/transfers/" + exp.transfer_id, null, writer.token, 403);
  const upload = (id, data) =>
    fetch(b.url + "/mcp/transfers/" + id, {
      method: "PUT",
      headers: { Authorization: "Bearer " + dest.token },
      body: data,
    });
  const broken = await prep();
  assert.equal((await upload(broken.transfer_id, "oops")).status, 400);
  assert.equal((await status(broken.transfer_id)).error, "invalid_package");
  const download = async () =>
    Buffer.from(
      await (
        await fetch(a.url + "/mcp/transfers/" + exp.transfer_id, {
          headers: { Authorization: "Bearer " + source.token },
        })
      ).arrayBuffer(),
    );
  const bytes = await download();
  async function relay(id, ...args) {
    // IPv4-mapped addresses exercise the remote HTTP policy without leaving loopback.
    const http = (base) => base.replace("127.0.0.1", "[::ffff:127.0.0.1]") + "/mcp";
    const proc = spawn(
      process.execPath,
      ["scripts/agent-transfer.mjs", "--to", "new", "--import", id, ...args],
      {
        env: {
          PATH: process.env.PATH,
          DAILY_SUMMARY_MCP_OLD_URL: http(a.url),
          DAILY_SUMMARY_MCP_NEW_URL: http(b.url),
          DAILY_SUMMARY_MCP_OLD_TOKEN: source.token,
          DAILY_SUMMARY_MCP_NEW_TOKEN: dest.token,
        },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let warnings = "";
    proc.stderr.on("data", (chunk) => (warnings += chunk));
    assert.equal((await once(proc, "close"))[0], 0);
    assert(warnings.includes("HTTP") && warnings.includes("明文") && !warnings.includes("dsmcp_"));
  }
  await relay(imp.transfer_id, "--from", "old", "--export", exp.transfer_id);
  const ready = await status(imp.transfer_id);
  assert.equal(ready.sha256, exp.sha256);
  assert.equal(ready.target_empty, true);
  assert.equal(ready.source.review_log, 1);
  assert.equal(ready.source.day_exemptions, 1);
  await commit({ ...ready, sha256: "bad" }, false, "preflight_mismatch");
  await commit({ ...ready, target_instance: "bad" }, false, "preflight_mismatch");
  const result = await commit(ready);
  assert.equal(result.state, "committed");
  assert.deepEqual(await commit(ready), result);
  assert.deepEqual((await b.api("/articles/today?date=" + date)).content, beforeTransfer.content);
  assert.equal((await b.api("/review/settings")).new_cards_per_day, 8);
  assert.equal((await b.api("/knowledge-cards/" + card.id + "/review-items"))[0].review_count, 1);
  assert.equal((await b.api("/day-exemptions?from=2026-12-15&to=2026-12-15"))[0].reason, "休息");
  assert.equal((await b.api("/agent/versions")).length, 1);
  assert.equal((await b.api("/agent/connections")).clients.length, 1);
  await b.api("/mcp", {}, source.token, 401);
  const second = await prep();
  await writeFile(join(root, "fixture.zip"), bytes);
  await relay(second.transfer_id, "--file", join(root, "fixture.zip"));
  const replace = await status(second.transfer_id);
  await commit(replace, false, "target_not_empty");
  await b.api("/articles", { date: "2026-12-01", title: "n", content: "t", mood: "" });
  await commit(replace, true, "target_changed");
  const third = await prep();
  assert.equal((await upload(third.transfer_id, bytes)).status, 200);
  assert.equal((await commit(await status(third.transfer_id), true)).state, "committed");
  assert.equal(await b.api("/articles/today?date=2026-12-01"), null);
  console.log(
    "PASS ZIP transfer, isolated credentials, nonempty target, change detection and explicit replacement",
  );
  await b.api("/backups/" + result.report.snapshotName + "/restore", {});
  await b.api("/mcp", {}, dest.token, 401);
  assert.equal((await b.api("/agent/connections")).clients.length, 0);
  assert.equal(await b.api("/articles/today?date=" + date), null);
  console.log("PASS snapshot rollback does not revive previous credentials");
} finally {
  for (const p of processes)
    if (p.exitCode === null && p.pid) {
      p.kill();
      await once(p, "exit");
    }
  await rm(root, { recursive: true, force: true });
}
async function browserCheck(a, tool, date, reviewPath) {
  const { chromium } = await import(process.env.KNOWLEDGE_PLAYWRIGHT_MODULE || "playwright-core");
  const origin = new URL(process.env.AGENT_UI_ORIGIN).origin;
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const browser = await chromium.launch({
    executablePath: process.env.KNOWLEDGE_CHROME_PATH || "/usr/bin/google-chrome",
    headless: true,
  });
  try {
    const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 360, height: 700 } });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", () => errors.push("unhandled error"));
    await page.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (!u.pathname.startsWith("/api/")) return route.continue();
      const response = await route.fetch({
        url: a.url + u.pathname.slice(4) + u.search,
        headers: { ...route.request().headers(), Authorization: "Bearer " + a.owner },
        maxRedirects: 0,
      });
      await route.fulfill({ response });
    });
    const btn = (name) => page.getByRole("button", { name, exact: true });
    await page.addInitScript(() => {
      // Never send a test credential to the system clipboard.
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value) => {
            window.testClipboard = value;
          },
        },
      });
      localStorage.setItem("accentTheme", "emerald");
    });
    await page.goto(origin + "/settings?tab=connect");
    await page.locator("#settings-agent > summary").click();
    await btn("新建授权").click();
    const modal = page.getByRole("dialog");
    const checkBounds = async () => {
      for (const colorScheme of ["dark", "light"]) {
        await page.emulateMedia({ colorScheme });
        for (const [width, height] of [
          [320, 540],
          [320, 568],
          [390, 844],
          [768, 650],
          [1024, 768],
          [1280, 800],
          [1440, 900],
          [360, 700],
        ]) {
          await page.setViewportSize({ width, height });
          await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
          );
          const rect = await modal.boundingBox();
          assert(
            rect &&
              rect.x >= 0 &&
              rect.y >= 0 &&
              rect.x + rect.width <= width + 1 &&
              rect.y + rect.height <= height + 1,
          );
          assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        }
      }
    };
    await checkBounds();
    await modal.getByLabel("客户端名称").fill("浏览器接入");
    const replace = modal.getByRole("checkbox", { name: /替换记录/ });
    assert(await replace.isDisabled());
    await modal.getByRole("checkbox", { name: /写入记录/ }).check();
    assert(await replace.isEnabled());
    await btn("创建并显示令牌").click();
    await btn("复制令牌").waitFor();
    assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert(
      !(await page.evaluate(() =>
        [JSON.stringify(localStorage), JSON.stringify(sessionStorage)].some((v) => v.includes("dsmcp_")),
      )),
    );
    await btn("已保存，关闭").click();
    await btn("管理授权 浏览器接入").click();
    await btn("重置令牌").click();
    await btn("确认重置令牌").click();
    await btn("已保存，关闭").click();
    await btn("管理授权 浏览器接入").click();
    await btn("撤销授权").click();
    await btn("确认撤销授权").click();
    await modal.waitFor({ state: "hidden" });
    await btn("新建授权").click();
    assert(await modal.getByRole("checkbox", { name: /读取资料/ }).isChecked());
    assert.equal(await modal.getByRole("checkbox", { checked: true }).count(), 1);
    await modal.getByLabel("客户端名称").fill("快捷授权");
    await btn("日报与回顾").press("Space");
    assert.equal(await modal.getByRole("checkbox", { checked: true }).count(), 3);
    await btn("生成并复制提示词").click();
    await btn("再次复制提示词").waitFor();
    const text = await page.evaluate(() => window.testClipboard);
    assert(text.includes("get_workspace_info") && !text.includes("dsmcp_") && !text.includes(a.owner));
    const invitation = JSON.parse(text.split("\n")[1]);
    assert.equal(invitation.url, origin + "/api/mcp");
    assert(!("expires_at" in invitation));
    await modal.getByText(/不设期限/).waitFor();
    assert.equal(invitation.pair, invitation.url + "/pair/" + invitation.id);
    assert(text.includes("codex mcp add ds_" + invitation.id.slice(0, 8)));
    const hasSecrets = () =>
      page.evaluate(() =>
        [JSON.stringify(localStorage), JSON.stringify(sessionStorage)].some((v) => /dsmcp_|dspair_/.test(v)),
      );
    assert(!(await hasSecrets()));
    await btn("查看提示词").click();
    await checkBounds();
    assert((await modal.getByLabel("接入提示词").inputValue()) === text);
    const credentials = await fetch(a.url + new URL(invitation.pair).pathname.slice(4), {
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer " + invitation.code },
    }).then((r) => r.json());
    assert.equal(credentials.instance, invitation.instance);
    assert.equal(credentials.id, invitation.id);
    const verified = await a.call(credentials.token, "get_workspace_info");
    assert.deepEqual(verified.permissions, ["read", "write", "review"]);
    await modal.getByText("已连接", { exact: true }).waitFor();
    await checkBounds();
    assert.equal(await modal.getByLabel("接入提示词").count(), 0);
    await btn("复制用 Git 写今日记录提示词").click();
    const task = await page.evaluate(() => window.testClipboard);
    assert(task.includes("write_record") && !task.includes("dspair_") && !task.includes("dsmcp_"));
    await page.keyboard.press("Escape");
    await modal.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.textContent?.includes("新建授权"));
    await btn("新建授权").click();
    await modal.getByLabel("客户端名称").fill("迁移助手");
    await btn("迁入到这里").click();
    assert.equal(await modal.getByRole("checkbox", { checked: true }).count(), 1);
    assert(await modal.getByRole("checkbox", { name: /导入迁移包/ }).isChecked());
    await page.evaluate(
      () =>
        (navigator.clipboard.writeText = async () => {
          throw Error("unavailable");
        }),
    );
    await btn("生成并复制提示词").click();
    const fallback = modal.getByLabel("接入提示词");
    await fallback.waitFor();
    const old = JSON.parse((await fallback.inputValue()).split("\n")[1]);
    await page.keyboard.press("Escape");
    await btn("管理授权 迁移助手").click();
    await page.evaluate(() => {
      // Simulate an HTTP page where only synchronous copy is available.
      Object.defineProperty(navigator, "clipboard", { value: undefined });
      document.execCommand = (cmd) => {
        const selected = document.activeElement;
        if (
          cmd !== "copy" ||
          !(selected instanceof HTMLTextAreaElement) ||
          !selected.closest('[role="dialog"]')
        )
          return false;
        window.testClipboard = selected.value.slice(selected.selectionStart, selected.selectionEnd);
        return true;
      };
    });
    await btn("重新生成并复制").click();
    await btn("再次复制提示词").waitFor();
    const replacement = JSON.parse((await page.evaluate(() => window.testClipboard)).split("\n")[1]);
    assert(replacement.id === old.id && replacement.code !== old.code);
    await a.api("/mcp/pair/" + old.id, {}, old.code, 401);
    await btn("撤销授权").click();
    await btn("确认撤销授权").click();
    await modal.waitFor({ state: "hidden" });
    await a.api("/mcp/pair/" + old.id, {}, replacement.code, 401);
    assert(!(await hasSecrets()));
    console.log(
      "PASS prompt copy, real pairing, permissions, task examples, clipboard fallback and keyboard focus",
    );
    await page.goto(origin + "/settings?tab=export");
    await page.getByText("Agent 迁移任务", { exact: true }).click();
    await page.getByText("暂无迁移任务", { exact: true }).waitFor();
    await page.goto(origin + "/history?historyView=trash");
    await btn("对比与恢复").first().click();
    await btn("恢复此版本").waitFor();
    assert(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.keyboard.press("Escape");
    await page.goto(origin + reviewPath);
    await modal.getByText("测试总结", { exact: true }).first().waitFor();
    await page.keyboard.press("Escape");
    await page.waitForURL((url) => !url.searchParams.has("reviewId"));
    await page.setViewportSize({ width: 1350, height: 850 });
    await page.goto(origin + "/today?date=" + date);
    await page.getByLabel("今日记录标题", { exact: true }).fill("本地编辑");
    await tool("write_record", { date, request_id: randomUUID(), content: "来自浏览器联调" });
    await btn("核对记录").click();
    assert((await modal.getByRole("textbox").inputValue()).includes("来自浏览器联调"));
    await btn("保存合并结果").click();
    await page.getByText("已同步", { exact: true }).first().waitFor();
    const current = await tool("get_record", { date });
    assert.equal(current.title, "本地编辑");
    assert(current.content.includes("来自浏览器联调"));
    assert(!errors.length);
    console.log(
      "PASS responsive access, rotation, revocation, version preview, review deep link, concurrent edit merge",
    );
  } finally {
    await browser.close();
  }
}
