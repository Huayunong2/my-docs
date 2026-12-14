import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { Copy, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import * as api from "../../lib/api";
import { agentKeys, connectionPrompt, isMcpUrl } from "../../lib/agentOnboarding";
import { AgentPairing, PermissionPresets, TaskPrompts, type Invitation } from "./AgentPairing";
import { copyText } from "../../lib/clipboard";
import { Button, IconButton } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Field } from "../ui/reading-surface";
import { InlineError, LoadingState } from "../ui/Feedback";
import { formatSize, StatusBox } from "./shared";
import "./agent.css";

const rights: Record<api.AgentPermission, [string, string]> = {
  read: ["读取资料", "今日记录、周期回顾、知识条目和统计"],
  write: ["写入记录", "新建，或在已有正文后追加"],
  review: ["写入回顾", "为周或月新增草稿、已确认版本"],
  replace: ["替换记录", "替换整篇，原文保留在回收站"],
  export: ["导出迁移包", "下载全部业务数据，含回收站"],
  import: ["导入迁移包", "可覆盖全部业务数据，导入前创建快照"],
};
const actions: Record<string, string> = {
  get_workspace_info: "查看实例",
  get_record: "读取记录",
  list_records: "浏览记录",
  write_record: "写入记录",
  search_all: "搜索",
  list_spaces: "查看空间",
  search_knowledge: "查询知识",
  get_knowledge: "读取知识",
  get_statistics: "查看统计",
  list_reviews: "浏览回顾",
  get_review: "读取回顾",
  get_period_context: "提取回顾资料",
  write_review: "写入回顾",
  prepare_export: "准备导出",
  prepare_import: "准备导入",
  get_transfer_status: "查询迁移",
  commit_import: "提交导入",
  upload: "上传迁移包",
  download: "下载迁移包",
};
const phases: Record<string, string> = {
  waiting: "等待上传",
  uploading: "上传与校验中",
  committed: "已导入",
  expired: "已过期",
  failed: "失败",
};
const time = (utc: string) => new Date(utc.replace(" ", "T") + "Z").toLocaleString();
type Mode = "invite" | "create" | "edit" | "rotate" | "revoke" | "secret";
type Editor = { mode: Mode; client?: api.AgentClient; token?: string; id?: string; invitation?: Invitation };
const titles = {
  create: "新建授权",
  invite: "接入 Agent",
  edit: "管理授权",
  rotate: "重置令牌",
  revoke: "撤销授权",
  secret: "保存专用令牌",
};

async function copy(value: string) {
  try {
    await copyText(value);
    toast.success("已复制");
  } catch {
    toast.error("无法访问剪贴板，请手动复制");
  }
}

function Jobs({ items }: { items: api.AgentJob[] }) {
  return (
    <>
      <p>
        打开「连接服务 → Agent
        接入」，在源端选「从这里迁出」，在目标端选「迁入到这里」。把两段接入提示词发给同一个
        Agent，再复制目标端的迁入任务提示词。已有完整 ZIP 时只需接入目标端。
      </p>
      <p>文件有效期 30 分钟。目标已有数据时，先核对实例和数量，再决定是否允许替换。</p>
      {!items.length && <p>暂无迁移任务</p>}
      {items.map(({ id, direction, updated_at, state, summary: s }) => (
        <div className="agent-item" key={id}>
          <div>
            <strong>
              {direction === "export" ? "导出" : "导入"} ·{" "}
              {state === "ready" ? (direction === "export" ? "待下载" : "已预检") : phases[state]}
            </strong>
            <p>
              {new Date(updated_at * 1000).toLocaleString()} · {id.slice(0, 8)}{" "}
              {s.bytes ? " · " + formatSize(s.bytes) : ""}
            </p>
            {s.error && (
              <StatusBox
                tone="bad"
                message={
                  s.error === "rollback_failed"
                    ? "自动回滚失败，请停止写入，保留导入前快照并检查数据库。"
                    : s.error === "invalid_package" || s.error === "incomplete_package"
                      ? "迁移包损坏或内容不完整，请重新导出后上传。"
                      : "迁移未完成，请核对文件和服务器状态后重试。错误代码 " + s.error
                }
              />
            )}
            {s.source && (
              <p>
                {s.source.articles} 条记录 · {s.source.reviews} 篇回顾 · {s.source.knowledge_cards} 条知识 ·{" "}
                {s.source.review_log} 次复习
              </p>
            )}
            {state === "ready" && s.target_empty === false && (
              <p>目标已有数据，提交替换会覆盖目标业务数据。</p>
            )}
            {s.legacy && <p>旧版迁移包不包含复习日志、日期豁免和记录历史版本。</p>}
            {s.report && <p>导入前快照 · {s.report.snapshotName}</p>}
            {s.sha256 && (
              <details>
                <summary>文件校验值</summary>
                <code>SHA-256 {s.sha256}</code>
              </details>
            )}
          </div>
        </div>
      ))}
    </>
  );
}

function Config({ id, url }: { id: string; url: string }) {
  const { alias, key } = agentKeys(id);
  const config =
    "[mcp_servers." +
    alias +
    "]\nurl = " +
    JSON.stringify(url) +
    '\nbearer_token_env_var = "' +
    key +
    '_TOKEN"';
  return (
    <div className="agent-config">
      <pre>{config}</pre>
      <Button size="small" onClick={() => void copy(config)}>
        <Copy size={15} />
        复制 Codex 配置
      </Button>
      <p>
        将配置加入 ~/.codex/config.toml，在启动客户端的环境中设置上面的令牌变量。跨服务器迁移时另设 {key}_URL
        为 MCP 地址，实例别名为 {alias}。
      </p>
    </div>
  );
}

export default function AgentAccess({ transfers }: { transfers: boolean }) {
  const url = api.getMcpEndpoint();
  const [editor, setEditor] = useState<Editor>();
  const query = useQuery({
    queryKey: ["agentDashboard", url],
    queryFn: ({ signal }) => api.getAgentDashboard({ signal }),
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: ({ state }) => {
      if (transfers) return 15000;
      if (state.status === "error" || editor?.mode !== "invite") return false;
      const current = state.data?.clients.find((c) => c.id === editor.client?.id);
      return current && !current.used_at ? 3000 : false;
    },
  });
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<api.AgentPermission[]>([]);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const add = useRef<HTMLButtonElement | null>(null);
  const { data } = query;
  const open = (el: HTMLButtonElement, client?: api.AgentClient) => {
    trigger.current = el;
    setVisible(false);
    const names = new Set(data?.clients.map((c) => c.name));
    let suggested = "我的 Agent";
    for (let index = 2; names.has(suggested); index++) suggested = "我的 Agent " + index;
    setName(client?.name ?? suggested);
    setScopes(client?.permissions ?? ["read"]);
    setError("");
    setEditor({ mode: client?.pairing_pending ? "invite" : client ? "edit" : "create", client });
  };
  function toggle(role: api.AgentPermission, on: boolean) {
    setScopes((current) =>
      on ? [...current, role] : current.filter((r) => r !== role && !(role === "write" && r === "replace")),
    );
  }
  async function submit(invite = false) {
    if (!editor || busy) return;
    if ((editor.mode === "edit" || editor.mode === "create") && (!name.trim() || !scopes.length)) {
      setError("请输入名称并选择至少一项权限");
      return;
    }
    const { mode, client } = editor;
    setBusy(true);
    setError("");
    try {
      if (invite) {
        if (!data || !isMcpUrl(url)) {
          setError("请先核对服务器地址。");
          return;
        }
        const access = { name: name.trim(), permissions: scopes };
        const result = client ? await api.renewAgentInvitation(client.id) : await api.inviteAgent(access);
        const prompt = connectionPrompt(url, data.instance, result);
        const copied = await copyText(prompt, dialog.current).then(
          () => true,
          () => false,
        );
        setEditor({
          mode: "invite",
          client: {
            ...access,
            id: result.id,
            created_at: result.created_at,
            used_at: null,
            pairing_pending: true,
          },
          invitation: { prompt, copied, createdAt: result.created_at },
        });
      } else if (mode === "revoke" && client) {
        await api.revokeAgent(client.id);
        setEditor(undefined);
        toast.success("已撤销授权");
      } else {
        const access =
          mode === "rotate" && client
            ? { name: client.name, permissions: client.permissions }
            : { name: name.trim(), permissions: scopes };
        const result = await api.saveAgent(access, client?.id, mode === "rotate");
        if (result.token) setEditor({ mode: "secret", token: result.token, id: result.id });
        else {
          setEditor(undefined);
          toast.success("授权已更新");
        }
      }
      void query.refetch();
    } catch (e) {
      if (invite && e instanceof api.ApiError && e.status === 409) {
        setError("接入码已被使用或撤销，请核对授权状态。");
        void query.refetch();
      } else {
        setError(api.getErrorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return query.isError ? (
      <InlineError
        message={
          query.error instanceof api.ApiError && query.error.status === 404
            ? "当前服务器尚未提供 Agent 接入，请更新服务端。"
            : api.getErrorMessage(query.error)
        }
        onRetry={() => void query.refetch()}
      />
    ) : (
      <LoadingState label="正在读取授权…" rows={2} />
    );
  const pairing = data.pairing_supported && isMcpUrl(url);
  const descriptions = {
    invite: "",
    create: pairing
      ? "按用途选择权限。接入码不设期限，首次接入后 Agent 自动使用长期令牌。"
      : "按用途选择权限，将令牌保存在客户端的启动环境中。",
    edit: "外部 Agent 可在授权范围内直接操作此服务器。",
    secret: "令牌只显示一次。请保存在客户端环境变量中，避免粘贴到聊天或配置文件。",
    rotate: "重置后，原令牌立即失效，需更新客户端环境变量。",
    revoke: "撤销后，接入码和令牌立即失效，已写入的内容会保留。",
  };
  const current = data.clients.find((c) => c.id === editor?.client?.id);
  const form = editor && (editor.mode === "edit" || editor.mode === "create");
  return (
    <div className="agent-ui">
      <div className="agent-row">
        <div>
          <strong>实例 · {data.instance.slice(0, 8)}</strong>
          <p>{url}</p>
        </div>
        <div className="agent-actions">
          <IconButton label="复制 MCP 地址" onClick={() => void copy(url)}>
            <Copy size={16} />
          </IconButton>
          <IconButton label="刷新 Agent 信息" loading={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw size={16} />
          </IconButton>
        </div>
      </div>
      {query.isRefetchError && (
        <InlineError message="刷新失败，以下为上次读取的信息。" onRetry={() => void query.refetch()} />
      )}
      {url.startsWith("http:") && !api.isLoopbackServerUrl(url) && (
        <StatusBox
          tone="warn"
          message="当前通过 HTTP 接入和迁移，接入码、令牌和数据会明文传输。仅限有访问限制的可信网络，公网请用 HTTPS。"
        />
      )}
      {transfers ? (
        <Jobs items={data.jobs} />
      ) : (
        <>
          <div className="agent-row agent-step">
            <div>
              <strong>{pairing ? "让 Agent 自动配置 MCP" : "手动配置 MCP"}</strong>
              <p>
                {pairing
                  ? "新建授权，选好用途，把复制的提示词发给能执行命令的 Agent。接入后可直接复制任务示例。"
                  : data.pairing_supported
                    ? "请核对服务器地址后使用快速接入。"
                    : "当前服务端支持手动令牌。升级服务端后可复制提示词自动接入。"}
              </p>
              {pairing && api.isLoopbackServerUrl(url) && (
                <p>当前是本机地址，Agent 需能访问这台设备的本地服务。</p>
              )}
            </div>
            <Button ref={add} variant="primary" onClick={(e) => open(e.currentTarget)}>
              <Plus size={16} />
              新建授权
            </Button>
          </div>
          {data.clients.map((client) => (
            <div key={client.id} className="agent-item">
              <div className="agent-row">
                <div>
                  <strong>{client.name}</strong>
                  <p>{client.permissions.map((s) => rights[s][0]).join(" · ")}</p>
                  <p>
                    {client.pairing_pending
                      ? "等待接入 · 不设期限"
                      : client.used_at
                        ? "最近使用 " + time(client.used_at)
                        : "尚未使用"}
                  </p>
                </div>
                <Button aria-label={"管理授权 " + client.name} onClick={(e) => open(e.currentTarget, client)}>
                  {client.pairing_pending ? "查看接入" : "管理"}
                </Button>
              </div>
              {!client.pairing_pending && (
                <details>
                  <summary>复制任务提示词</summary>
                  <TaskPrompts client={client} />
                </details>
              )}
            </div>
          ))}
          <details>
            <summary>最近操作 · {data.events.length}</summary>
            {!data.events.length && <p>调用工具后可在此查看时间、客户端和结果。</p>}
            {data.events.map((event, i) => (
              <div key={i} className="agent-item agent-row">
                <div>
                  <strong>{actions[event.action] ?? event.action}</strong> · {event.client}
                  <p>{time(event.at)}</p>
                </div>
                <span>{event.outcome === "ok" ? "成功" : "失败 · " + event.outcome}</span>
              </div>
            ))}
          </details>
          <Dialog.Root
            open={!!editor}
            onOpenChange={(open) => {
              if (!open && !busy) setEditor(undefined);
            }}
          >
            {editor && (
              <Dialog.Portal>
                <Dialog.Overlay className="ui-overlay fixed inset-0 z-[80]" />
                <Dialog.Content
                  ref={dialog}
                  className="agent-ui agent-dialog"
                  onPointerDownOutside={(e) => {
                    if (editor.token || editor.invitation || busy) e.preventDefault();
                  }}
                  onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    (trigger.current?.isConnected ? trigger.current : add.current)?.focus();
                  }}
                >
                  <div className="agent-row">
                    <Dialog.Title>{titles[editor.mode]}</Dialog.Title>
                    <Dialog.Close asChild>
                      <IconButton disabled={busy} label="关闭" variant="ghost">
                        <X size={18} />
                      </IconButton>
                    </Dialog.Close>
                  </div>
                  <Dialog.Description>
                    {editor.mode === "invite" && editor.client
                      ? editor.client.name +
                        " · " +
                        (current ?? editor.client).permissions.map((s) => rights[s][0]).join("、")
                      : descriptions[editor.mode]}
                  </Dialog.Description>
                  {error && <InlineError message={error} />}
                  {editor.mode === "invite" && editor.client ? (
                    <>
                      {query.isRefetchError && (
                        <InlineError message="无法获取连接状态。" onRetry={() => void query.refetch()} />
                      )}
                      {!current && !query.isFetching && !query.isRefetchError ? (
                        <p role="status">此授权已撤销，请关闭窗口后新建授权。</p>
                      ) : (
                        <AgentPairing
                          key={editor.invitation?.createdAt ?? "pending"}
                          client={current ?? editor.client}
                          invitation={editor.invitation}
                          busy={busy}
                          onRenew={() => void submit(true)}
                        />
                      )}
                      <div className="agent-actions">
                        <Button
                          disabled={busy || !current}
                          variant="danger"
                          onClick={() => setEditor({ mode: "revoke", client: current })}
                        >
                          撤销授权
                        </Button>
                        <Dialog.Close asChild>
                          <Button disabled={busy}>关闭窗口</Button>
                        </Dialog.Close>
                      </div>
                    </>
                  ) : form ? (
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submit(editor.mode === "create" && pairing);
                      }}
                    >
                      <Field
                        label="客户端名称"
                        placeholder="例如 工作电脑上的 Codex"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={60}
                        disabled={busy}
                        required
                      />
                      <fieldset disabled={busy}>
                        <legend>访问权限</legend>
                        <PermissionPresets scopes={scopes} onSelect={setScopes} />
                        <div className="agent-grid">
                          {(Object.keys(rights) as api.AgentPermission[]).map((r) => (
                            <label key={r}>
                              <Checkbox
                                checked={scopes.includes(r)}
                                disabled={r === "replace" && !scopes.includes("write")}
                                onChange={(e) => toggle(r, e.target.checked)}
                              />
                              <span>
                                {rights[r][0]}
                                <small>{rights[r][1]}</small>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      {scopes.some((r) => r === "import" || r === "export") && (
                        <StatusBox
                          tone="warn"
                          message="迁移权限覆盖全部业务数据。建议为迁移单独创建授权，用完即撤销。"
                        />
                      )}
                      {editor.client && (
                        <details>
                          <summary>Codex 配置</summary>
                          <Config url={url} id={editor.client.id} />
                        </details>
                      )}
                      <div className="agent-actions">
                        {editor.client && (
                          <>
                            <Button disabled={busy} onClick={() => setEditor({ ...editor, mode: "rotate" })}>
                              重置令牌
                            </Button>
                            <Button
                              disabled={busy}
                              variant="danger"
                              onClick={() => setEditor({ ...editor, mode: "revoke" })}
                            >
                              撤销授权
                            </Button>
                          </>
                        )}
                        {editor.mode === "create" && pairing && (
                          <Button
                            disabled={busy || !name.trim() || !scopes.length}
                            onClick={() => void submit()}
                          >
                            创建并显示令牌
                          </Button>
                        )}
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={!name.trim() || !scopes.length}
                          loading={busy}
                        >
                          {editor.client ? (
                            "保存授权"
                          ) : pairing ? (
                            <>
                              <Copy size={16} />
                              生成并复制提示词
                            </>
                          ) : (
                            "创建并显示令牌"
                          )}
                        </Button>
                      </div>
                    </form>
                  ) : editor.token ? (
                    <>
                      <Field
                        label="专用令牌"
                        type={visible ? "text" : "password"}
                        autoComplete="off"
                        value={editor.token}
                        readOnly
                        onFocus={(e) => e.target.select()}
                      />
                      <div className="agent-actions">
                        <Button onClick={() => setVisible((v) => !v)}>
                          {visible ? "隐藏令牌" : "显示令牌"}
                        </Button>
                        <Button onClick={() => void copy(editor.token!)}>
                          <Copy size={16} />
                          复制令牌
                        </Button>
                      </div>
                      <Config id={editor.id!} url={url} />
                      <Dialog.Close asChild>
                        <Button variant="primary">已保存，关闭</Button>
                      </Dialog.Close>
                    </>
                  ) : (
                    <div className="agent-actions">
                      <Button
                        disabled={busy}
                        onClick={() =>
                          setEditor({
                            ...editor,
                            mode: editor.client?.pairing_pending ? "invite" : "edit",
                          })
                        }
                      >
                        返回
                      </Button>
                      <Button variant="danger" loading={busy} onClick={() => void submit()}>
                        确认{titles[editor.mode]}
                      </Button>
                    </div>
                  )}
                </Dialog.Content>
              </Dialog.Portal>
            )}
          </Dialog.Root>
        </>
      )}
    </div>
  );
}
