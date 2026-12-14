import { useState, lazy, Suspense } from "react";
import { SettingsDisclosure } from "./shared";
import { LoadingState } from "../ui/Feedback";

const AgentAccess = lazy(() => import("./AgentAccess"));

export default function AgentPanel({ transfers = false }) {
  const [open, setOpen] = useState(false);
  return (
    <SettingsDisclosure
      id={transfers ? "agent-transfers" : "settings-agent"}
      tabIndex={-1}
      title={transfers ? "Agent 迁移任务" : "Agent 接入"}
      description={
        transfers
          ? "查看导出、预检结果和导入前快照。"
          : "通过 MCP 授权 Codex 等客户端读取资料、写入记录或迁移数据。"
      }
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      {open && (
        <Suspense fallback={<LoadingState label="正在读取授权…" rows={2} />}>
          <AgentAccess transfers={transfers} />
        </Suspense>
      )}
    </SettingsDisclosure>
  );
}
