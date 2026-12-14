import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { AgentClient, AgentPermission } from "../../lib/api";
import { taskPrompts } from "../../lib/agentOnboarding";
import { copyText } from "../../lib/clipboard";
import { Button } from "../ui/button";
import { Textarea } from "../ui/reading-surface";

const presets: { label: string; permissions: AgentPermission[] }[] = [
  { label: "只读分析", permissions: ["read"] },
  { label: "日报与回顾", permissions: ["read", "write", "review"] },
  { label: "从这里迁出", permissions: ["export"] },
  { label: "迁入到这里", permissions: ["import"] },
];

export function PermissionPresets({
  scopes,
  onSelect,
}: {
  scopes: AgentPermission[];
  onSelect: (scopes: AgentPermission[]) => void;
}) {
  return (
    <div className="agent-actions agent-presets" role="group" aria-label="按用途选择权限">
      {presets.map(({ label, permissions }) => (
        <Button
          size="small"
          key={label}
          aria-pressed={permissions.length === scopes.length && permissions.every((p) => scopes.includes(p))}
          onClick={() => onSelect(permissions)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

export function TaskPrompts({ client }: { client: AgentClient }) {
  return (
    <div className="agent-tasks">
      {taskPrompts(client.id, client.permissions).map(({ title, text }) => (
        <div key={title} className="agent-item">
          <div className="agent-row">
            <strong>{title}</strong>
            <Button
              size="small"
              aria-label={"复制" + title + "提示词"}
              onClick={() =>
                void copyText(text).then(
                  () => toast.success("已复制，可发给已接入的 Agent"),
                  () => toast.error("请手动选择并复制下方文字"),
                )
              }
            >
              <Copy size={14} />
              复制
            </Button>
          </div>
          <p>{text}</p>
        </div>
      ))}
    </div>
  );
}

export type Invitation = { prompt: string; copied: boolean; createdAt: string };

export function AgentPairing({
  client,
  invitation,
  onRenew,
  busy,
}: {
  client: AgentClient;
  invitation?: Invitation;
  onRenew: () => void;
  busy: boolean;
}) {
  const [copied, setCopied] = useState(!!invitation?.copied);
  const [preview, setPreview] = useState(!!invitation && !invitation.copied);
  const available = invitation?.createdAt === client.created_at;
  const heading = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const claimed = !client.pairing_pending;
  useEffect(() => {
    heading.current?.focus();
  }, [claimed]);
  async function copy() {
    if (!invitation) return;
    try {
      await copyText(invitation.prompt);
      setCopied(true);
      toast.success("已复制接入提示词");
    } catch {
      setPreview(true);
      requestAnimationFrame(() => {
        text.current?.focus();
        text.current?.select();
      });
      toast.error("请手动复制提示词");
    }
  }
  return (
    <>
      <div className="agent-step" tabIndex={-1} ref={heading} role="status">
        {claimed ? (
          <>
            <strong>
              <CheckCircle2 size={17} />
              {client.used_at ? "已连接" : "已领取凭据，等待首次调用"}
            </strong>
            <p>
              {client.used_at
                ? "可以把下方的任务提示词发给这个 Agent。"
                : "让 Agent 调用 get_workspace_info 核对实例和权限。若并非本人操作，请立即撤销授权。"}
            </p>
          </>
        ) : !available ? (
          <>
            <strong>等待接入</strong>
            <p>接入码不设期限。已复制的提示词可继续使用，重新生成会替换原接入码。</p>
          </>
        ) : (
          <>
            <strong>{copied ? "已复制，粘贴到 Agent 对话中发送" : "请复制下方提示词，发送给 Agent"}</strong>
            <p>接入码不设期限，关闭窗口后仍可使用。首次接入后，Agent 会使用长期令牌。</p>
          </>
        )}
      </div>
      {claimed ? (
        client.used_at && <TaskPrompts client={client} />
      ) : !available ? (
        <Button variant="primary" loading={busy} onClick={onRenew}>
          <RefreshCw size={16} />
          重新生成并复制
        </Button>
      ) : (
        <>
          <div className="agent-actions">
            <Button variant="ghost" aria-expanded={preview} onClick={() => setPreview((v) => !v)}>
              {preview ? "收起提示词" : "查看提示词"}
            </Button>
            <Button variant="primary" onClick={() => void copy()}>
              <Copy size={16} />
              {copied ? "再次复制提示词" : "复制接入提示词"}
            </Button>
          </div>
          {preview && (
            <Textarea
              ref={text}
              rows={7}
              readOnly
              spellCheck={false}
              aria-label="接入提示词"
              value={invitation.prompt}
              onFocus={(e) => e.target.select()}
            />
          )}
        </>
      )}
    </>
  );
}
