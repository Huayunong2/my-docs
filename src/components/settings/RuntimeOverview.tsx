import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import * as api from "../../lib/api";
import { Button } from "../ui/button";
import { InlineError } from "../ui/Feedback";
import { Card, SectionTitle, SettingsDisclosure, formatSize } from "./shared";

function formatTime(seconds?: number | null) {
  if (seconds === undefined) return "服务器未提供";
  return seconds ? new Date(seconds * 1000).toLocaleString() : "暂无记录";
}

export default function RuntimeOverview({ serverUrl }: { serverUrl: string }) {
  const query = useQuery({ queryKey: ["runtimeHealth", serverUrl], queryFn: api.healthCheck, staleTime: 30_000 });
  const health = query.data;
  const monitoring = health?.monitoring;
  const disk = monitoring?.disk_usage_percent;
  const aiEnabled = health?.ai_config?.api_key_configured ?? health?.ai_config?.configured;
  const aiFailures = monitoring?.ai_consecutive_failures;
  const features = [
    ["周期回顾", health?.features?.reviews],
    ["知识条目", health?.features?.knowledge],
    ["导出", health?.features?.exports],
  ] as const;

  return (
    <Card className="runtime-overview">
      <div className="settings-section-header" id="settings-runtime" tabIndex={-1}>
        <SectionTitle desc="使用此设备当前保存的连接。">运行概览</SectionTitle>
        <Button size="small" variant="ghost" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw size={16} aria-hidden="true" className={query.isFetching ? "animate-spin" : ""} />
          {query.isFetching ? "读取中…" : "刷新"}
        </Button>
      </div>
      {query.isError && <InlineError message={health ? "刷新失败，以下为上次读取的状态。" : "无法读取运行状态，请检查服务器地址和令牌。"} onRetry={() => void query.refetch()} />}
      {!health && !query.isError && <p className="settings-help" role="status">正在读取运行状态…</p>}
      {health && (
        <>
          <dl className="settings-metrics">
            <div><dt>服务器</dt><dd>已连接 · v{health.version}</dd></div>
            <div><dt>数据库完整性</dt><dd>{monitoring?.database_integrity === "ok" ? "检查通过" : monitoring?.database_integrity || "尚未检查"}</dd></div>
            <div>
              <dt>磁盘占用</dt>
              <dd>
                {disk == null ? "无法获取" : `${disk.toFixed(1)}%`}
                {disk != null && <meter className="runtime-disk" aria-label="磁盘占用" min={0} max={100} value={Math.max(0, Math.min(100, disk))} data-warning={monitoring?.disk_usage_warning} />}
                {monitoring?.disk_usage_warning && <span className="settings-help">磁盘空间不足</span>}
              </dd>
            </div>
            <div><dt>最近本地备份</dt><dd>{monitoring?.last_backup_unix ? formatTime(monitoring.last_backup_unix) : health.last_backup || formatTime(monitoring?.last_backup_unix)}</dd></div>
            <div><dt>最近异地备份</dt><dd>{formatTime(monitoring?.offsite_last_success_unix)}</dd></div>
            <div><dt>AI 配置</dt><dd>{aiEnabled === undefined ? "服务器未提供" : !aiEnabled ? "未配置" : aiFailures ? `连续失败 ${aiFailures} 次` : "已配置"}</dd></div>
          </dl>
          <div className="runtime-actions">
            <Button asChild size="small" variant="ghost"><Link to="/settings" search={{ tab: "data" }}>查看备份与数据<ArrowUpRight size={14} aria-hidden="true" /></Link></Button>
            <Button asChild size="small" variant="ghost"><Link to="/settings" search={{ tab: "ai" }}>检查 AI 配置<ArrowUpRight size={14} aria-hidden="true" /></Link></Button>
          </div>
          <SettingsDisclosure title="高级诊断">
            <dl className="settings-metrics">
              <div><dt>前端版本</dt><dd>1.0.0</dd></div>
              {health.build && <div><dt>服务器构建时间</dt><dd>{formatTime(Number(health.build))}</dd></div>}
              {health.db_path && <div><dt>数据库路径</dt><dd><code>{health.db_path}</code>{health.db_size != null && <span className="settings-help">{formatSize(health.db_size)}</span>}</dd></div>}
              {features.map(([label, enabled]) => enabled === undefined ? null : <div key={label}><dt>{label}</dt><dd>{enabled ? "可用" : "不可用"}</dd></div>)}
              {monitoring?.offsite_verify_last_success_unix && <div><dt>最近恢复演练</dt><dd>{formatTime(monitoring.offsite_verify_last_success_unix)}</dd></div>}
            </dl>
          </SettingsDisclosure>
        </>
      )}
    </Card>
  );
}
