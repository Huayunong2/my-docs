import type { AgentInvitation, AgentPermission } from "./api";

export function agentKeys(id: string) {
  const alias = "ds_" + id.slice(0, 8);
  return { alias, key: "DAILY_SUMMARY_MCP_" + alias.toUpperCase() };
}

// Only include plain endpoint URLs in the copyable command.
export function isMcpUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      /^https?:\/\/[a-zA-Z0-9.:[\]_-]+\/[a-zA-Z0-9._~/-]+$/.test(value) &&
      !url.username &&
      !url.password &&
      url.pathname.endsWith("/api/mcp")
    );
  } catch {
    return false;
  }
}

export function connectionPrompt(url: string, instance: string, invitation: AgentInvitation) {
  const { id, code } = invitation;
  if (
    !isMcpUrl(url) ||
    !/^[a-f0-9-]{36}$/.test(id) ||
    !/^[a-f0-9]{32}$/.test(instance) ||
    !/^dspair_[a-f0-9]{64}$/.test(code)
  )
    throw Error("接入信息无效，请核对服务器地址。");
  const { alias, key } = agentKeys(id);
  return [
    "请直接在当前 Agent 中接入我的 daily-summary MCP，并做一次只读验证。不要改动业务数据或其他连接。",
    JSON.stringify({ url, pair: url + "/pair/" + id, instance, id, code }),
    url.startsWith("http:") ? "这是明文 HTTP，仅限本机或受控网络。请勿更换主机或协议。" : "",
    "1. 先确认能访问此地址并能安全保存凭据。如有同名连接，先核对实例，不能覆盖其他服务。如已接入此实例，直接使用已保存的凭据。",
    "2. 用本机脚本在内存中读取上面的 JSON，向 pair 地址 POST 空请求体，设置 Authorization 为 Bearer 加空格和 code。禁用重定向，保持 TLS 校验。核对返回的 instance 和 id，只在程序内使用返回的 token。通过标准输入或密钥通道传入接入码，不要回显凭据和响应，也不要将它们写入 URL、命令行参数、项目文件或日志。",
    "3. 用客户端的安全存储或启动环境保存 " +
      key +
      "_TOKEN（token）和 " +
      key +
      "_URL（url）。为当前用户添加名为 " +
      alias +
      " 的 Streamable HTTP MCP 服务，使用 Bearer 鉴权。Codex 可执行以下命令",
    "codex mcp add " + alias + ' --url "' + url + '" --bearer-token-env-var ' + key + "_TOKEN",
    "4. 调用 tools/list 和 get_workspace_info 核对实例及权限。若客户端不能热加载，用同一脚本向 url 直接 POST MCP JSON-RPC，携带 Bearer token、Content-Type: application/json、Accept: application/json, text/event-stream，依次调用 initialize（protocolVersion 2025-06-18，capabilities {}，提供 clientInfo）、notifications/initialized、tools/list、tools/call（name 为 get_workspace_info，arguments 为空对象）。",
    "5. 分别报告当前会话能否调用、凭据是否持久保存、是否需要重启客户端，以及实测的实例和权限。无法持久化或验证时说明具体缺少哪一步，不要索要管理员令牌。",
  ]
    .filter(Boolean)
    .join("\n");
}

export function taskPrompts(id: string, permissions: AgentPermission[]) {
  const { alias } = agentKeys(id);
  const tasks: { title: string; text: string }[] = [];
  function add(title: string, task: string) {
    tasks.push({ title, text: "请使用 " + alias + " 的 daily-summary MCP，" + task });
  }
  if (permissions.includes("write")) {
    add(
      "用 Git 写今日记录",
      "用 get_workspace_info 确定今天的日期和时区，在当前仓库查询我今天的 Git 提交，整理改动、已验证结果和遗留问题。没有提交时告诉我并停止。用 write_record 的 append 模式追加到今日记录，保留原文，返回链接。重试时复用 request_id。",
    );
  }
  if (permissions.includes("read")) {
    add("总结最近七天", "读取最近七天的记录，按已完成、待办和风险归纳，附来源日期。只做分析，不写入数据。");
    if (permissions.includes("review")) {
      for (const period of ["周", "月"]) {
        add(
          "生成" + period + "回顾",
          "用 get_period_context 读取本" +
            period +
            "资料，归纳成果、问题和下一步，用 write_review 新增独立的" +
            period +
            "回顾草稿，保留实际引用的来源 ID，返回链接。资料为空时停止。",
        );
      }
    }
  } else if (permissions.includes("review")) {
    add(
      "保存回顾草稿",
      "把我提供的总结用 write_review 保存为独立回顾草稿。请先核对周期和内容，缺少时向我询问。",
    );
  }
  if (permissions.includes("export")) {
    add(
      "迁出到另一台服务器",
      "以此实例为来源，核对我指定的目标实例和导入授权，调用 prepare_export、prepare_import 并传输业务 ZIP。保留源端数据，校验 SHA-256，向我展示预检结果，等我确认再提交。",
    );
  }
  if (permissions.includes("import")) {
    add(
      "迁入到此服务器",
      "以此实例为目标，接收我提供的完整 ZIP 或指定源端的 prepare_export 迁移包。调用 prepare_import，使用带鉴权的 GET /api/mcp/transfers/{源任务ID} 下载（本地包跳过），PUT /api/mcp/transfers/{目标任务ID} 上传，禁止重定向。用 get_transfer_status 核对 ready 状态、SHA-256、实例和预检数量，目标为空时用 commit_import 提交并验证。目标非空时先等我确认替换。保留源端数据。",
    );
  }
  return tasks;
}
