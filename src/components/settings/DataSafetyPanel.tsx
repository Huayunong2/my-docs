import AgentPanel from "./AgentPanel";
import { useEffect, useState } from "react";
import BackupPanel from "./BackupPanel";
import ExportPanel from "./ExportPanel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";

type DataView = "backup" | "transfer";

export default function DataSafetyPanel({
  view,
  onViewChange,
  onDirtyChange,
}: {
  view: DataView;
  onViewChange: (view: DataView) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [backupRefreshToken, setBackupRefreshToken] = useState(0);
  const [visited, setVisited] = useState(() => new Set([view]));
  useEffect(() => {
    setVisited(current => current.has(view) ? current : new Set(current).add(view));
  }, [view]);
  return (
    <Tabs className="st-data-workspace" value={view} onValueChange={value => onViewChange(value as DataView)}>
      <TabsList className="st-data-tabs" aria-label="数据管理方式">
        <TabsTrigger value="backup">备份与恢复</TabsTrigger>
        <TabsTrigger value="transfer">导出与迁移</TabsTrigger>
      </TabsList>
      <TabsContent value="backup" forceMount>
        {(view === "backup" || visited.has("backup")) && <BackupPanel refreshToken={backupRefreshToken} />}
      </TabsContent>
      <TabsContent value="transfer" forceMount>
        {(view === "transfer" || visited.has("transfer")) && (
          <>
          <AgentPanel transfers />
          <ExportPanel
            onBackupCreated={() => setBackupRefreshToken(current => current + 1)}
            onDirtyChange={onDirtyChange}
          />
          </>
        )}
      </TabsContent>
    </Tabs>
  );
}
