import { useEffect, useRef, useState } from "react";
import { Download, LockKeyhole, Plus, RefreshCw } from "lucide-react";
import * as api from "../../lib/api";
import type { BackupMeta } from "../../lib/api";
import { Button } from "../ui/button";
import { LoadingState, useConfirmDialog } from "../ui/Feedback";
import { Card, PrimaryBtn, SectionTitle, StatusBox, type Tone, daysSince, formatSize } from "./shared";

const backupDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatBackupDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? backupDateFormatter.format(date) : value;
}

export default function BackupPanel({ refreshToken = 0 }: { refreshToken?: number }) {
  const [backups, setBackups] = useState<BackupMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [reloadPending, setReloadPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const reloadTimerRef = useRef<number | null>(null);
  const [msg, setMsg] = useState("");
  const [tone, setTone] = useState<Tone>("neutral");
  const newest = backups[0];
  const stale = newest ? daysSince(newest.created_at) > 7 : false;
  const { confirm, dialog } = useConfirmDialog();

  const refresh = async () => {
    if (busy || reloadPending) return;
    setBusy("refresh");
    try {
      setBackups(await api.listBackups());
      setLoadError("");
      setMsg("");
    } catch (e) {
      setLoadError(api.getErrorMessage(e));
      setMsg("");
      setTone("bad");
    } finally {
      setLoading(false);
      setBusy(null);
    }
  };

  useEffect(() => { void refresh(); }, [refreshToken]);

  useEffect(() => () => {
    if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
  }, []);

  const schedulePageReload = () => {
    setReloadPending(true);
    reloadTimerRef.current = window.setTimeout(() => {
      reloadTimerRef.current = null;
      window.location.reload();
    }, 1200);
  };

  const create = async () => {
    if (busy || reloadPending) return;
    setBusy("create");
    setMsg("正在创建服务器快照…");
    setTone("neutral");
    try {
      const created = await api.createBackup();
      setBackups((current) => [created, ...current.filter((backup) => backup.name !== created.name)]);
      setMsg(`已创建快照：${created.name}`);
      setTone("good");
    } catch (e) {
      setMsg(`创建快照失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const download = async (name: string) => {
    if (busy || reloadPending) return;
    setBusy(`download:${name}`);
    setMsg(`正在准备下载：${name}`);
    setTone("neutral");
    try {
      await api.downloadBackup(name);
      setMsg(`已开始下载服务器快照：${name}`);
      setTone("good");
    } catch (e) {
      setMsg(`下载失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const restore = async (backup: BackupMeta) => {
    if (busy || reloadPending) return;
    const ok = await confirm({
      title: "恢复服务器快照",
      message: `将用“${backup.name}”替换当前服务器的记录、知识与复习数据。恢复前会自动创建保护点。恢复会撤销全部 Agent 授权，完成后页面会刷新。`,
      confirmText: "恢复此快照",
      danger: true,
    });
    if (!ok) return;
    setBusy(`restore:${backup.name}`);
    setMsg(`正在恢复服务器快照：${backup.name}…`);
    setTone("neutral");
    try {
      const result = await api.restoreBackup(backup.name);
      setMsg(`已恢复 ${result.restored_from}。恢复前保护点为 ${result.pre_restore_backup.name}，页面将在片刻后刷新。`);
      setTone("good");
      schedulePageReload();
    } catch (e) {
      const errorMessage = api.getErrorMessage(e);
      const restoreCompleted = errorMessage.includes("数据已恢复");
      setMsg(restoreCompleted
        ? `${errorMessage} 页面将在片刻后刷新，请稍后重新检查快照列表。`
        : `恢复失败：${errorMessage}\n如果服务端已创建恢复前保护点，请不要继续写入，先刷新列表检查它。`);
      setTone(restoreCompleted ? "warn" : "bad");
      if (restoreCompleted) {
        schedulePageReload();
      }
    } finally {
      setBusy(null);
    }
  };

  const deleteBackup = async (backup: BackupMeta) => {
    const name = backup.name;
    if (busy || reloadPending) return;
    if (backup.protected) return;
    const ok = await confirm({
      title: "删除备份",
      message: `删除备份“${name}”？删除后无法从此列表下载它；如果它是唯一恢复点，建议先下载。`,
      confirmText: "删除备份",
      danger: true,
    });
    if (!ok) return;
    setBusy(`delete:${name}`);
    try {
      await api.deleteBackup(name);
      setBackups((current) => current.filter((backup) => backup.name !== name));
      setMsg(`已删除备份：${name}`);
      setTone("good");
    } catch (e) {
      setMsg(`删除失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const disabled = busy !== null || reloadPending;

  return (
    <Card>
      <div className="settings-section-header">
        <SectionTitle desc="快照保存在服务器，用于将业务数据恢复到某个时间点。">服务器快照</SectionTitle>
        <Button size="small" variant="ghost" onClick={() => void refresh()} disabled={disabled} loading={busy === "refresh"}>
          {busy !== "refresh" && <RefreshCw size={16} aria-hidden="true" />}
          {busy === "refresh" ? "读取中…" : "刷新列表"}
        </Button>
      </div>
      <div className="settings-backup-toolbar">
        {newest && !loadError && <p className="settings-help">最近创建于 {formatBackupDate(newest.created_at)}{stale ? " · 已超过 7 天" : ""}</p>}
        <PrimaryBtn onClick={create} loading={busy === "create"} disabled={disabled}>
          {busy !== "create" && <Plus size={16} aria-hidden="true" />}
          {busy === "create" ? "创建中…" : "创建服务器快照"}
        </PrimaryBtn>
      </div>
      {msg && <div className="mb-4"><StatusBox message={msg} tone={tone} /></div>}
      {loading ? (
        <LoadingState label="正在读取快照" rows={2} />
      ) : loadError ? (
        <StatusBox tone="bad" message={`无法读取快照：${loadError}`} />
      ) : backups.length === 0 ? (
        <p className="settings-note">暂无服务器快照。</p>
      ) : (
        <div role="list" aria-label="快照列表" aria-busy={disabled}>
          {backups.map(backup => {
            const isProtected = backup.protected ?? (
              backup.kind === "automated"
              || backup.kind === "pre_upgrade"
              || backup.kind === "pre_restore"
              || backup.name.startsWith("daily-summary-auto-")
              || backup.name.startsWith("pre-upgrade-")
              || backup.name.startsWith("pre-restore-")
              || backup.name === "daily-summary-latest.db"
            );
            const kind = backup.kind === "pre_restore" ? "恢复前保护点"
              : backup.kind === "pre_upgrade" ? "升级前保护点"
                : backup.kind === "automated" ? "自动快照"
                  : "手动快照";
            return (
              <div key={backup.name} className="settings-backup-row" role="listitem">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    {formatBackupDate(backup.created_at)}
                    {isProtected && <LockKeyhole size={14} aria-label="系统保护" />}
                  </p>
                  <p className="settings-help">{kind} · {formatSize(backup.size_bytes)}</p>
                  <code className="block text-xs text-[var(--ui-text-muted)]">{backup.name}</code>
                </div>
                <div className="settings-row-actions">
                  <Button size="small" onClick={() => void download(backup.name)} disabled={disabled} loading={busy === `download:${backup.name}`}>
                    {busy !== `download:${backup.name}` && <Download size={15} aria-hidden="true" />}下载
                  </Button>
                  <Button size="small" onClick={() => void restore(backup)} disabled={disabled} loading={busy === `restore:${backup.name}`}>恢复</Button>
                  {!isProtected && <Button size="small" variant="danger" onClick={() => void deleteBackup(backup)} disabled={disabled} loading={busy === `delete:${backup.name}`}>删除备份</Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {dialog}
    </Card>
  );
}
