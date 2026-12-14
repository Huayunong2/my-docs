import { describe, expect, it } from "vitest";
import { connectionPrompt, taskPrompts, isMcpUrl } from "./agentOnboarding";

const id = "10000000-0000-4000-8000-000000000001";
const instance = "f".repeat(32);
const invite = { id, code: "dspair_" + "a".repeat(64), created_at: "2000-01-01 00:00:00" };

describe("Agent 快捷接入", () => {
  it("生成可直接执行的专属指令，保留代理路径，附只读验证步骤", () => {
    const url = "http://192.0.2.1:8080/docs/api/mcp";
    const prompt = connectionPrompt(url, instance, invite);
    expect(prompt).toContain(url + "/pair/" + id);
    expect(prompt.split(invite.code)).toHaveLength(2);
    expect(prompt).toContain("codex mcp add ds_10000000");
    expect(prompt).toContain("DAILY_SUMMARY_MCP_DS_10000000_TOKEN");
    expect(prompt).toContain("get_workspace_info");
    expect(prompt).toContain(instance);
    expect(prompt).toContain("明文");
    expect(prompt).not.toContain("dsmcp_");
    expect(prompt).not.toContain("write_record");
    expect(prompt).not.toMatch(/expires_at|过期时间|分钟内/);
  });
  it("不将含有其他凭据、查询参数或脚本的地址写入提示词", () => {
    for (const url of [
      "http://u:p@private/api/mcp",
      "https://example.org/api/mcp?q=1",
      "ftp://host/api/mcp",
      "https://host/api/mcp#123",
      "https://host/$exec/api/mcp",
      "invalid",
    ]) {
      expect(isMcpUrl(url)).toBe(false);
      expect(() => connectionPrompt(url, instance, invite)).toThrow();
    }
    expect(isMcpUrl("https://example.org/api/mcp")).toBe(true);
    expect(isMcpUrl("http://[::1]:8080/api/mcp")).toBe(true);
  });
  it("按权限推荐任务，避免在示例中携带接入码或指示自动覆盖", () => {
    const tasks = taskPrompts(id, ["read", "write", "review", "import"])
      .map((t) => t.text)
      .join(" ");
    expect(tasks).toContain("ds_10000000");
    expect(tasks).toContain("write_record");
    expect(tasks).toContain("周回顾");
    expect(tasks).toContain("月回顾");
    expect(tasks).toContain("预检");
    expect(tasks).not.toMatch(/dspair_|dsmcp_|replace=true/);
    expect(
      taskPrompts(id, ["read"])
        .map((t) => t.text)
        .join(""),
    ).not.toMatch(/write_record|write_review|迁移/);
    expect(
      taskPrompts(id, ["write"])
        .map((t) => t.text)
        .join(""),
    ).not.toContain("get_record");
  });
});
