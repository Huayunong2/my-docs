import { useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { toast } from "sonner";
import * as api from "../lib/api";
import { invalidateArticleQueries } from "../lib/articleQueries";
import { Button, IconButton } from "./ui/button";
import { InlineError, LoadingState } from "./ui/Feedback";
import { Textarea } from "./ui/reading-surface";

type Document = Pick<api.Article, "title" | "content" | "tags" | "mood" | "spaces">;

function Compare({
  title,
  description,
  onClose,
  children,
  busy,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const focus = useRef(document.activeElement);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-overlay fixed inset-0 z-[80]" />
        <Dialog.Content
          className="ui-modal-surface fixed z-[81] left-1/2 top-1/2 w-[min(940px,94vw)] max-h-[91dvh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl p-4 md:p-6"
          onCloseAutoFocus={(e) => {
            if (focus.current instanceof HTMLElement && focus.current.isConnected) {
              e.preventDefault();
              focus.current.focus({ preventScroll: true });
            }
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="关闭对比" disabled={busy} variant="ghost">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </div>
          <Dialog.Description className="my-3 text-sm text-[var(--ui-text-muted)]">
            {description}
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Content({ label, article }: { label: string; article: Document }) {
  return (
    <section className="ui-panel-muted min-w-0 rounded-xl p-3 text-sm [overflow-wrap:anywhere]">
      <h3 className="font-semibold">
        {label} · {article.title || "无标题"}
      </h3>
      <p className="my-1 text-[var(--ui-text-muted)]">
        {[article.mood, ...article.tags, ...(article.spaces || [])].filter(Boolean).join(" · ")}
      </p>
      <pre tabIndex={0} className="max-h-[33dvh] overflow-auto whitespace-pre-wrap font-sans leading-6">
        {article.content}
      </pre>
    </section>
  );
}

export function ConflictDialog({
  local,
  server,
  base,
  onClose,
  onUse,
  onMerge,
}: {
  local: Document;
  server: api.Article;
  base: api.Article | null;
  onClose: () => void;
  onUse: () => void;
  onMerge: (text: string) => void;
}) {
  const addition =
    base?.content && server.content.startsWith(base.content) ? server.content.slice(base.content.length) : "";
  const [text, setText] = useState(local.content + addition);
  return (
    <Compare
      title="核对记录"
      description="自动保存已暂停。可采用服务器版本并放弃本地草稿，或编辑合并结果后保存。合并时保留本地标题和心情，汇总双方的标签与空间。"
      onClose={onClose}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Content label="本地草稿" article={local} />
        <Content label="服务器" article={server} />
      </div>
      <label className="my-4 grid gap-2 text-sm">
        合并后的正文{addition ? "（已接上服务器新增段落）" : "（请核对并补入需要的内容）"}
        <Textarea
          className="ui-field min-h-32"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onUse}>采用服务器版本</Button>
        <Button variant="primary" disabled={!text.trim()} onClick={() => onMerge(text)}>
          保存合并结果
        </Button>
      </div>
    </Compare>
  );
}

export function VersionList({ items }: { items: api.ArticleVersion[] }) {
  const [item, setItem] = useState<api.ArticleVersion>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const client = useQueryClient();
  const preview = useQuery({
    queryKey: ["articleVersion", api.getServerUrl(), item?.id],
    enabled: !!item,
    queryFn: ({ signal }) => api.getArticleVersion(item!.id, { signal }),
    retry: false,
    gcTime: 0,
  });
  async function restore() {
    const revision = preview.data?.current?.revision;
    if (!item || !revision || busy) return;
    setBusy(true);
    setError("");
    try {
      await api.restoreArticleVersion(item.id, revision);
      setItem(undefined);
      toast.success("已恢复记录，恢复前的内容已保留");
      void invalidateArticleQueries(client);
      void client.invalidateQueries({ queryKey: ["articleVersions"] });
    } catch (e) {
      setError(api.getErrorMessage(e));
      if (e instanceof api.ApiError && e.status === 409) void preview.refetch();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="jr-group">
      <header>
        <h2>替换前的版本</h2>
        <span>{items.length} 个版本</span>
      </header>
      {items.map((v) => (
        <div className="history-trash-card flex flex-wrap items-center justify-between gap-3" key={v.id}>
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <h3 className="history-trash-title">
              {v.date} · {v.title || "无标题"}
            </h3>
            <p className="history-trash-preview">
              {v.word_count} 字 · {v.reason} · {new Date(v.saved_at.replace(" ", "T") + "Z").toLocaleString()}
            </p>
          </div>
          <Button
            onClick={() => {
              setItem(v);
              setError("");
            }}
          >
            对比与恢复
          </Button>
        </div>
      ))}
      {item && (
        <Compare
          busy={busy}
          title={item.date + " · 恢复记录"}
          description="恢复会替换当前记录。当前内容将作为另一个历史版本保留。"
          onClose={() => setItem(undefined)}
        >
          {preview.isPending ? (
            <LoadingState label="正在读取版本…" rows={3} />
          ) : preview.isError ? (
            <InlineError
              message={api.getErrorMessage(preview.error)}
              onRetry={() => void preview.refetch()}
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <Content label="历史版本" article={preview.data.original} />
              {preview.data.current ? (
                <Content label="当前记录" article={preview.data.current} />
              ) : (
                <p>请先从回收站恢复该日记录。</p>
              )}
            </div>
          )}
          {error && <InlineError message={error} />}
          <div className="mt-4 flex justify-end gap-2">
            <Button disabled={busy} onClick={() => setItem(undefined)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!preview.data?.current?.revision || preview.isFetching}
              loading={busy}
              onClick={() => void restore()}
            >
              恢复此版本
            </Button>
          </div>
        </Compare>
      )}
    </section>
  );
}
