import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, FileArchive, FileJson, Upload } from "lucide-react";
import * as api from "../../lib/api";
import { normalizeTags, parseTags } from "../../lib/tags";
import { readFullPackageManifest, validateFullPackageManifest } from "../../lib/fullPackage";
import { useConfirmDialog } from "../ui/Feedback";
import { Card, PrimaryBtn, SecondaryBtn, SectionTitle, StatusBox, formatSize, type Tone } from "./shared";

type ArticleImport = {
  date: string;
  title: string;
  content: string;
  mood: string;
  tags: string[];
};

type ImportPreview = {
  kind: "full" | "articles" | "package";
  fileName: string;
  sizeBytes: number;
  version: string;
  articleCount: number;
  reviewCount: number;
  knowledgeCount: number;
  dateRange: string;
  data: unknown;
  articles?: ArticleImport[];
  packageFile?: File;
};

type MessageScope = "export" | "import";

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;
const MAX_PACKAGE_FILE_BYTES = 512 * 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function normalizeArticle(value: unknown): ArticleImport | null {
  if (!isRecord(value)) return null;
  const date = readString(value.date);
  const content = readString(value.content);
  if (!date || !content.trim()) return null;
  const rawTags = value.tags;
  const tags = Array.isArray(rawTags)
    ? normalizeTags(rawTags.filter((tag): tag is string => typeof tag === "string"))
    : parseTags(typeof rawTags === "string" ? rawTags : "");
  return {
    date,
    title: readString(value.title),
    content,
    mood: readString(value.mood),
    tags,
  };
}

function formatDateRange(articles: ArticleImport[]) {
  const dates = articles.map((article) => article.date).filter(Boolean).sort();
  if (!dates.length) return "未标注日期";
  if (dates[0] === dates[dates.length - 1]) return dates[0];
  return `${dates[0]} — ${dates[dates.length - 1]}`;
}

function buildImportPreview(data: unknown, file: File): ImportPreview {
  if (isRecord(data) && Array.isArray(data.articles) && Array.isArray(data.reviews)) {
    const articles = data.articles.map(normalizeArticle).filter((article): article is ArticleImport => article !== null);
    const reviewCount = data.reviews.length;
    const knowledgeCount = Array.isArray(data.knowledge_cards) ? data.knowledge_cards.length : 0;
    if (!articles.length && reviewCount === 0 && knowledgeCount === 0) {
      throw new Error("完整归档中没有可导入的数据");
    }
    return {
      kind: "full",
      fileName: file.name,
      sizeBytes: file.size,
      version: data.version == null ? "未标注" : String(data.version),
      articleCount: Array.isArray(data.articles) ? data.articles.length : articles.length,
      reviewCount,
      knowledgeCount,
      dateRange: formatDateRange(articles),
      data,
    };
  }

  const source = Array.isArray(data) ? data : [data];
  const articles = source.map(normalizeArticle).filter((article): article is ArticleImport => article !== null);
  if (!articles.length) throw new Error("文件中没有可导入的记录；请选择 JSON 记录或完整归档。");
  return {
    kind: "articles",
    fileName: file.name,
    sizeBytes: file.size,
    version: "记录 JSON",
    articleCount: articles.length,
    reviewCount: 0,
    knowledgeCount: 0,
    dateRange: formatDateRange(articles),
    data: articles,
    articles,
  };
}

async function loadAllArticleIds() {
  const pageSize = 100;
  const ids: string[] = [];
  for (let page = 1; page <= 10_000; page += 1) {
    const response = await api.listArticles(page, pageSize);
    ids.push(...response.items.map((article) => article.id));
    if (!response.has_more) return ids;
  }
  throw new Error("记录数量超出单次导出的安全范围，请使用完整归档下载。");
}

export default function ExportPanel({
  onBackupCreated,
  onDirtyChange,
}: {
  onBackupCreated?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [tone, setTone] = useState<Tone>("neutral");
  const [messageScope, setMessageScope] = useState<MessageScope>("export");
  const [pendingImport, setPendingImport] = useState<ImportPreview | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileButtonRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLHeadingElement>(null);
  const lastPreview = useRef<ImportPreview | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  useEffect(() => {
    onDirtyChange?.(pendingImport !== null);
  }, [onDirtyChange, pendingImport]);

  useEffect(() => {
    if (pendingImport && pendingImport !== lastPreview.current) {
      lastPreview.current = pendingImport;
      previewRef.current?.focus();
    } else if (!pendingImport && !busy && lastPreview.current) {
      lastPreview.current = null;
      fileButtonRef.current?.focus();
    }
  }, [pendingImport, busy]);

  const exportSelectedArticles = async (kind: "markdown" | "json") => {
    if (busy) return;
    setMessageScope("export");
    setBusy(kind);
    setMsg(kind === "markdown" ? "正在准备 Markdown 文件包…" : "正在生成服务器端 JSON…");
    setTone("neutral");
    try {
      const ids = await loadAllArticleIds();
      if (!ids.length) throw new Error("没有可导出的记录");
      if (ids.length > 500) {
        throw new Error(`当前有 ${ids.length} 条记录；Markdown 文件包和 JSON 单次最多处理 500 条，请下载完整归档。`);
      }
      if (kind === "markdown") {
        await api.downloadMarkdownZip(ids);
        setMsg(`Markdown 文件包已开始下载（${ids.length} 条记录）。`);
      } else {
        await api.downloadJson(ids, `daily-summary-${new Date().toISOString().slice(0, 10)}.json`);
        setMsg(`JSON 文件已开始下载（${ids.length} 条记录）。`);
      }
      setTone("good");
    } catch (e) {
      setMsg(`导出失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const exportFull = async () => {
    if (busy) return;
    setMessageScope("export");
    setBusy("full");
    setMsg("正在准备完整数据迁移包…");
    setTone("neutral");
    try {
      const blob = await api.downloadFullPackage();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `daily-summary-full-${new Date().toISOString().slice(0, 10)}.zip`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMsg("完整迁移包已开始下载，包含今日记录、周期回顾和知识条目。");
      setTone("good");
    } catch (e) {
      setMsg(`导出失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMessageScope("import");
    setBusy("read");
    setMsg("正在读取文件，尚未写入服务器…");
    setTone("neutral");
    try {
      if (file.name.toLowerCase().endsWith(".zip")) {
        if (file.size > MAX_PACKAGE_FILE_BYTES) throw new Error("完整迁移包不能超过 512 MiB。");
        const manifest = validateFullPackageManifest(await readFullPackageManifest(file));
        setPendingImport({
          kind: "package",
          fileName: file.name,
          sizeBytes: file.size,
          version: "完整 ZIP v1",
          articleCount: manifest.summary.articleCount,
          reviewCount: manifest.summary.reviewCount,
          knowledgeCount: manifest.summary.knowledgeCount,
          dateRange: manifest.summary.dateRange,
          data: null,
          packageFile: file,
        });
      } else {
        if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("JSON 文件超过 10 MB；请使用完整 ZIP 迁移包，或拆分后分批导入。");
        const data = JSON.parse(await file.text()) as unknown;
        setPendingImport(buildImportPreview(data, file));
      }
      setMsg("");
      setTone("neutral");
    } catch (e) {
      setPendingImport(null);
      setMsg(`读取失败：${api.getErrorMessage(e)}`);
      setTone("bad");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const importPreview = async () => {
    if (!pendingImport || busy) return;
    setMessageScope("import");
    const summary = `${pendingImport.articleCount} 条记录、${pendingImport.reviewCount} 篇周期回顾、${pendingImport.knowledgeCount} 个知识条目`;
    const ok = await confirm({
      title: "确认导入数据",
      message: `将导入 ${summary}。

服务器将在写入前创建恢复点。`,
      confirmText: "创建快照并导入",
      danger: true,
    });
    if (!ok) return;

    setBusy("import");
    setMsg(pendingImport.kind === "package" ? "正在上传并校验迁移包…" : "正在创建导入前快照…");
    setTone("neutral");
    try {
      if (pendingImport.kind === "package") {
        const result = await api.importFullPackage(pendingImport.packageFile!);
        onBackupCreated?.();
        setMsg(`导入完成：${result.importedArticles} 条记录、${result.importedReviews} 篇周期回顾、${result.importedKnowledgeCards} 个知识条目。导入前快照：${result.snapshotName}`);
      } else {
        const snapshot = await api.createBackup();
        onBackupCreated?.();
        setMsg(`已创建导入前快照：${snapshot.name}，正在导入…`);
        if (pendingImport.kind === "full") {
          const result = await api.importFullBackup(pendingImport.data);
          setMsg(`导入完成：${result.imported_articles} 条记录、${result.imported_reviews} 篇周期回顾、${result.imported_knowledge_cards || 0} 个知识条目。导入前快照：${snapshot.name}`);
        } else {
          const result = await api.importArticles(pendingImport.articles || []);
          setMsg(`导入完成：${result.imported} 条记录，跳过 ${result.skipped} 条空记录。导入前快照：${snapshot.name}`);
        }
      }
      setPendingImport(null);
      setTone("good");
    } catch (e) {
      if (pendingImport.kind === "package") onBackupCreated?.();
      setMsg(`导入失败：${api.getErrorMessage(e)}\n完整 ZIP 导入若已通过服务端校验，导入前快照会保留在服务器快照列表中。`);
      setTone("bad");
    } finally {
      setBusy(null);
    }
  };

  const busyLabel = busy === "full" ? "生成中…" : busy === "markdown" ? "准备中…" : busy === "json" ? "生成中…" : busy === "import" ? "导入中…" : "";

  return (
    <div className="settings-panel-stack">
      <Card>
        <SectionTitle>导出数据</SectionTitle>
        {messageScope === "export" && msg && <div className="mb-4"><StatusBox message={msg} tone={tone} /></div>}
        <div className="settings-export-list" role="list">
          <div className="settings-export-row" role="listitem">
            <span className="settings-export-row-icon" aria-hidden="true"><FileArchive size={17} /></span>
            <div className="settings-export-row-copy min-w-0">
              <p className="text-sm font-semibold text-[var(--ui-text)]">完整迁移包</p>
              <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">包含记录及历史版本、日期豁免、周期回顾、空间、知识、复习记录与设置。连接凭据和 AI 配置留在原服务器。</p>
            </div>
            <PrimaryBtn onClick={() => void exportFull()} disabled={busy !== null}>
              {busy === "full" ? busyLabel : "下载迁移包"}
            </PrimaryBtn>
          </div>
          <div className="settings-export-row" role="listitem">
            <span className="settings-export-row-icon" aria-hidden="true"><Download size={16} /></span>
            <div className="settings-export-row-copy min-w-0">
              <p className="text-sm font-semibold text-[var(--ui-text)]">Markdown 记录</p>
              <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">将今日记录保存为 Markdown 文件，最多 500 条。</p>
            </div>
            <SecondaryBtn onClick={() => void exportSelectedArticles("markdown")} disabled={busy !== null} aria-label="下载 Markdown ZIP" title="下载 Markdown ZIP">
              {busy === "markdown" ? busyLabel : "下载 Markdown"}
            </SecondaryBtn>
          </div>
          <div className="settings-export-row" role="listitem">
            <span className="settings-export-row-icon" aria-hidden="true"><FileJson size={16} /></span>
            <div className="settings-export-row-copy min-w-0">
              <p className="text-sm font-semibold text-[var(--ui-text)]">JSON 记录</p>
              <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">用于脚本处理今日记录，最多 500 条。</p>
            </div>
            <SecondaryBtn onClick={() => void exportSelectedArticles("json")} disabled={busy !== null}>
              {busy === "json" ? busyLabel : "下载 JSON"}
            </SecondaryBtn>
          </div>
        </div>
      </Card>

      <Card>
        <div id="settings-import" tabIndex={-1}><SectionTitle desc="选取文件后先核对摘要，确认导入时会创建恢复点。">导入数据</SectionTitle></div>
        {messageScope === "import" && msg && <div className="mb-4"><StatusBox message={msg} tone={tone} /></div>}
        <input ref={fileRef} type="file" accept="application/zip,.zip,application/json,.json" onChange={event => void handleImport(event)} className="hidden" />
        <div className="settings-inline-fields items-center">
          <SecondaryBtn ref={fileButtonRef} onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            <Upload size={16} aria-hidden="true" />{busy === "read" ? "读取中…" : "选择文件"}
          </SecondaryBtn>
          <p className="settings-help">ZIP 迁移包 ≤512 MiB · JSON 归档 ≤10 MiB</p>
        </div>
        {pendingImport && (
          <div className="settings-import-preview mt-5 border-t border-[var(--ui-border)] pt-5">
            <h4 ref={previewRef} tabIndex={-1} className="mb-3 text-base font-semibold">导入预览</h4>
            <StatusBox tone="warn" message={pendingImport.kind === "package"
              ? "导入可能更新已有业务数据。请核对摘要后继续。"
              : "导入可能新增或更新已有数据。请核对数量和日期。"} />
            <dl className="settings-preview-grid mt-4 grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <PreviewItem label="文件" value={pendingImport.fileName} />
              <PreviewItem label="文件大小" value={formatSize(pendingImport.sizeBytes)} />
              <PreviewItem label="格式 / 版本" value={pendingImport.version} />
              <PreviewItem label="记录日期" value={pendingImport.dateRange} />
              <PreviewItem label="今日记录" value={`${pendingImport.articleCount} 条`} />
              <PreviewItem label="周期回顾" value={`${pendingImport.reviewCount} 篇`} />
              <PreviewItem label="知识条目" value={`${pendingImport.knowledgeCount} 个`} />
            </dl>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <SecondaryBtn onClick={() => setPendingImport(null)} disabled={busy !== null}>取消导入</SecondaryBtn>
              <PrimaryBtn onClick={() => void importPreview()} disabled={busy !== null}>
                <Upload size={15} /> {busy === "import" ? "导入中…" : "创建快照并导入"}
              </PrimaryBtn>
            </div>
          </div>
        )}
      </Card>

      {dialog}
    </div>
  );
}

function PreviewItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="settings-preview-item min-w-0">
      <dt className="text-xs text-[var(--ui-text-subtle)]">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium text-[var(--ui-text)]">{value}</dd>
    </div>
  );
}
