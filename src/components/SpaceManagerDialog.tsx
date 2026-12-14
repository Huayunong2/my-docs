import { Input, Textarea } from "./ui/reading-surface";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Archive,
  Check,
  Folder,
  FolderCog,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import * as api from "../lib/api";
import { InlineError, useConfirmDialog } from "./ui/Feedback";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "./ui/select";
import { Button } from "./ui/button";
import { SpaceIcon, spaceIconGroups } from "./knowledge/SpaceIcon";
import { readSpaceIcon, spaceIconFileTypes } from "../lib/spaceIconImport";

type SpaceChange = {
  previousName?: string;
  nextName?: string;
};

type SpaceForm = {
  name: string;
  kind: api.SpaceKind;
  description: string;
  icon: string;
};

const emptyForm: SpaceForm = {
  name: "",
  kind: "topic",
  description: "",
  icon: "",
};

function kindLabel(kind?: api.SpaceKind) {
  return kind === "project" ? "项目" : "主题";
}

export default function SpaceManagerDialog({
  open,
  onOpenChange,
  onSpacesChanged,
  returnFocusRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSpacesChanged?: (spaces: api.KnowledgeProject[] | undefined, change: SpaceChange) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}) {
  const [filter, setFilter] = useState("");
  const list = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const spacesQuery = useQuery({
    queryKey: ["spaceManager"],
    queryFn: ({ signal }) => api.listSpaces({ signal }, true),
    enabled: open,
    retry: false,
  });
  const spaces = spacesQuery.data ?? [];
  const term = filter.trim().toLowerCase();
  const matching = term ? spaces.filter(space =>
    space.name.toLowerCase().includes(term) || space.description?.toLowerCase().includes(term),
  ) : spaces;
  const loading = spacesQuery.isFetching;
  const [editingName, setEditingName] = useState<string | null>(null);
  const [form, setForm] = useState<SpaceForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [iconError, setIconError] = useState("");
  const nameInput = useRef<HTMLInputElement>(null);
  const iconInput = useRef<HTMLInputElement>(null);
  const importRequest = useRef(0);
  const { confirm, dialog } = useConfirmDialog();

  const refreshAfterSave = async (change: SpaceChange) => {
    const result = await spacesQuery.refetch();
    onSpacesChanged?.(result.isSuccess ? result.data : undefined, change);
  };

  useEffect(() => {
    if (!open) return;
    setEditingName(null);
    setForm(emptyForm);
    setImporting(false);
    setIconError("");
    setError("");
    setFilter("");
    return () => { importRequest.current += 1; };
  }, [open]);

  const startCreate = () => {
    setIconError("");
    setEditingName(null);
    setForm(emptyForm);
    nameInput.current?.focus({ preventScroll: true });
    nameInput.current?.scrollIntoView({ block: "center" });
  };

  const startEdit = (space: api.KnowledgeProject) => {
    setIconError("");
    setEditingName(space.name);
    setForm({
      name: space.name,
      kind: space.kind === "project" ? "project" : "topic",
      description: space.description || "",
      icon: space.icon || "",
    });
    nameInput.current?.focus({ preventScroll: true });
    nameInput.current?.scrollIntoView({ block: "center" });
  };

  const importIcon = async (file: File) => {
    const request = ++importRequest.current;
    setImporting(true);
    setIconError("");
    try {
      const icon = await readSpaceIcon(file);
      if (request === importRequest.current) setForm(current => ({ ...current, icon }));
    } catch (error) {
      if (request === importRequest.current) setIconError(api.getErrorMessage(error));
    } finally {
      if (request === importRequest.current) setImporting(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name || importing || saving) return;
    setSaving(true);
    setError("");
    try {
      const saved = editingName
        ? await api.updateSpace(editingName, { ...form, name })
        : await api.createSpace(name, form.kind, form.description, form.icon);
      await refreshAfterSave({ previousName: editingName ?? undefined, nextName: saved.name });
      setFilter("");
      const message = editingName
        ? `空间「${saved.name}」已更新。`
        : `${kindLabel(saved.kind)}「${saved.name}」已创建。`;
      toast.success(message);
      if (editingName) {
        setEditingName(saved.name);
        setForm({ name: saved.name, kind: saved.kind || "topic", description: saved.description || "", icon: saved.icon || "" });
      } else {
        setForm(emptyForm);
      }
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const archive = async (space: api.KnowledgeProject) => {
    const accepted = await confirm({
      title: `归档${kindLabel(space.kind)}「${space.name}」？`,
      message: "归档会将它从活跃空间目录和筛选中移除，但不会删除今日记录、知识条目、来源关系或复习进度。之后可以在空间管理中恢复。",
      confirmText: "归档空间",
      cancelText: "保留空间",
    });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await api.archiveSpace(space.name);
      await refreshAfterSave({ previousName: space.name });
      toast.success(`空间「${space.name}」已归档，可随时恢复。`);
      if (editingName === space.name) {
        setEditingName(null);
        setForm(emptyForm);
      }
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const restore = async (space: api.KnowledgeProject) => {
    setSaving(true);
    setError("");
    try {
      const restored = await api.restoreSpace(space.name);
      await refreshAfterSave({ nextName: restored.name });
      toast.success(`空间「${restored.name}」已恢复。`);
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const deletePermanently = async (space: api.KnowledgeProject) => {
    const cardCount = space.count || 0;
    const articleCount = space.article_count || 0;
    const accepted = await confirm({
      title: `永久删除${kindLabel(space.kind)}「${space.name}」？`,
      message: `此操作不可恢复，只会删除空间和归属关系，不会删除其中的 ${cardCount} 个知识条目或 ${articleCount} 篇今日记录。若以后需要重新组织内容，可以重新创建同名空间。`,
      confirmText: "永久删除空间",
      cancelText: "保留空间",
      danger: true,
    });
    if (!accepted) return;
    setSaving(true);
    setError("");
    try {
      await api.deleteSpacePermanently(space.name);
      await refreshAfterSave({ previousName: space.name });
      toast.success(`空间「${space.name}」已永久删除，内容仍保留。`);
      if (editingName === space.name) {
        setEditingName(null);
        setForm(emptyForm);
      }
    } catch (e) {
      const message = api.getErrorMessage(e);
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="ui-overlay fixed inset-0 z-[80] backdrop-blur-[2px] data-[state=open]:animate-fade-in" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            if (!returnFocusRef.current?.isConnected) return;
            event.preventDefault();
            returnFocusRef.current.focus({ preventScroll: true });
          }}
          className="space-manager ui-modal-surface fixed inset-x-3 bottom-3 z-[81] w-auto max-h-[min(90dvh,720px)] overflow-y-auto p-4 outline-hidden data-[state=open]:animate-slide-up sm:left-1/2 sm:right-auto sm:top-1/2 sm:bottom-auto sm:w-[min(920px,calc(100%-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:data-[state=open]:animate-fade-in sm:p-5">
          <div className="space-manager-head flex items-center justify-between gap-2">
            <span className="ui-status-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
              <FolderCog size={18} />
            </span>
            <Dialog.Title className="flex-1 text-[15px] font-semibold text-[var(--ui-text)]">空间管理</Dialog.Title>
            <Button className="space-jump" onClick={() => {
              const target = search.current ?? list.current;
              target?.focus({ preventScroll: true });
              list.current?.scrollIntoView({ block: "start" });
            }}>查看列表</Button>
            <Dialog.Close asChild>
              <button type="button" className="ui-icon-button h-11 w-11 md:h-9 md:w-9" aria-label="关闭空间管理">
                <X size={17} />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-2 text-[13px] leading-5 text-[var(--ui-text-muted)]">
            用主题整理长期积累的知识，用项目归集阶段性的工作。
          </Dialog.Description>

          {error && <div className="ui-alert-bad mt-4" role="alert">{error}</div>}

          <div className="mt-5 grid items-stretch gap-4 md:grid-cols-2">
            <section ref={list} tabIndex={-1} aria-label="空间列表" className="order-2 flex min-w-0 flex-col md:order-1">
              <div className="space-manager-list ui-panel-muted flex-1 overflow-hidden" aria-busy={loading}>
                {spacesQuery.isError && (
                  <InlineError message={spacesQuery.data ? "刷新失败，显示上次读取的空间" : "无法读取空间列表"} onRetry={() => void spacesQuery.refetch()} retrying={loading} />
                )}
                {(spaces.length > 6 || filter) && (
                  <div className="relative m-2">
                    <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ui-text-subtle)]" />
                    <Input ref={search} aria-label="搜索空间" placeholder="搜索名称或说明" className="ui-field pl-9 pr-11 max-md:text-base" value={filter} onChange={e => setFilter(e.target.value)} />
                    {filter && <button type="button" aria-label="清空空间搜索" className="ui-icon-button absolute inset-y-0 right-0 w-11" onClick={() => {
                      setFilter("");
                      search.current?.focus({ preventScroll: true });
                    }}><X size={15} /></button>}
                  </div>
                )}
                {loading && !spacesQuery.data ? (
                  <div className="px-4 py-10 text-center text-xs text-[var(--ui-text-muted)]" role="status">正在加载空间...</div>
                ) : !spacesQuery.data ? null : spaces.length === 0 ? (
                  <div className="flex flex-col items-center px-4 py-10 text-center">
                    <span className="ui-status-muted flex h-10 w-10 items-center justify-center rounded-xl"><Folder size={18} /></span>
                    <p className="mt-3 text-xs font-medium text-[var(--ui-text)]">还没有空间</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--ui-text-subtle)]">为长期领域或具体目标建立一个清晰的入口。</p>
                  </div>
                ) : (
                  <div className="space-manager-rows divide-y divide-[var(--ui-border)]">
                    {matching.length === 0 && <p className="p-5 text-center text-sm text-[var(--ui-text-muted)]" role="status">没有匹配的空间</p>}
                    {matching.map((space) => {
                      const archived = space.status === "archived";
                      return (
                        <div key={space.name} className="space-manager-row flex items-start gap-3 px-3 py-3 sm:px-4">
                          <span className={["mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", archived ? "ui-status-muted" : "ui-status-accent"].join(" ")}>
                            <SpaceIcon {...space} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={["truncate text-sm font-semibold", archived ? "text-[var(--ui-text-muted)]" : "text-[var(--ui-text)]"].join(" ")}>{space.name}</span>
                              <span className="ui-chip h-6 px-1.5 text-[11px]">{kindLabel(space.kind)}</span>
                              {archived && <span className="ui-status-muted rounded-md px-1.5 py-0.5 text-[11px]">已归档</span>}
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--ui-text-subtle)]">
                              {space.description || "暂无说明"}
                            </p>
                            <p className="mt-1.5 text-xs leading-4 text-[var(--ui-text-subtle)]">
                              {space.count} 个知识条目 · {space.article_count || 0} 篇记录
                            </p>
                          </div>
                          <div className="space-manager-actions flex shrink-0 items-center gap-1">
                            <button type="button" onClick={() => startEdit(space)} disabled={saving || importing} className="ui-icon-button h-11 w-11 md:h-9 md:w-9" aria-label={`编辑空间：${space.name}`} title="编辑">
                              <Pencil size={14} />
                            </button>
                            {archived ? (
                              <>
                                <button type="button" onClick={() => void restore(space)} disabled={saving || importing} className="ui-icon-button h-11 w-11 text-[var(--ui-accent-text)] md:h-9 md:w-9" aria-label={`恢复空间：${space.name}`} title="恢复">
                                  <RotateCcw size={14} />
                                </button>
                                <button type="button" onClick={() => void deletePermanently(space)} disabled={saving || importing} className="ui-icon-button h-11 w-11 text-[var(--ui-danger-text)] hover:bg-[var(--ui-danger-surface)] md:h-9 md:w-9" aria-label={`永久删除空间：${space.name}`} title="永久删除">
                                  <Trash2 size={14} />
                                </button>
                              </>
                            ) : (
                              <button type="button" onClick={() => void archive(space)} disabled={saving || importing} className="ui-icon-button h-11 w-11 hover:bg-[var(--ui-warning-surface)] hover:text-[var(--ui-warning-text)] md:h-9 md:w-9" aria-label={`归档空间：${space.name}`} title="归档">
                                <Archive size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            <section className="order-1 flex min-w-0 md:order-2">
              <form noValidate onSubmit={(event) => void submit(event)} className="ui-panel-muted flex h-full w-full flex-col p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[13px] font-semibold leading-5 text-[var(--ui-text)]">{editingName ? "编辑空间" : "新建空间"}</h2>
                    <p className="mt-1 text-xs leading-4 text-[var(--ui-text-subtle)]">给它一个稳定、易检索的名称。</p>
                  </div>
                  {editingName && (
                    <Button type="button" size="small" className="shrink-0 max-md:min-h-11" disabled={loading || saving || importing} onClick={startCreate}>
                      <Plus size={14} /> 新建空间
                    </Button>
                  )}
                </div>
                <label className="mt-4 block text-xs font-medium text-[var(--ui-text-muted)]">
                  名称
                  <Input
                    ref={nameInput}
                    value={form.name}
                    onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                    placeholder="例如：C++ 或 FPGA-DIAG"
                    className="ui-field mt-1.5 h-10"
                    maxLength={80}
                    disabled={saving}
                  />
                </label>
                <label className="mt-3 block text-xs font-medium text-[var(--ui-text-muted)]">
                  类型
                  <Select disabled={saving} value={form.kind} onValueChange={(value) => setForm((current) => ({ ...current, kind: value as api.SpaceKind }))}>
                    <SelectTrigger className="mt-1.5 h-10" aria-label="空间类型"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="topic">主题 · 长期领域</SelectItem>
                      <SelectItem value="project">项目 · 有生命周期的目标</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <div className="mt-3">
                  <label htmlFor="space-icon-choice" className="block text-xs font-medium text-[var(--ui-text-muted)]">空间图标</label>
                  <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 max-[360px]:grid-cols-1">
                    <Select
                      value={form.icon.startsWith("png:") ? "custom" : form.icon || "auto"}
                      onValueChange={value => {
                        if (!value || value === "custom") return;
                        setIconError("");
                        setForm(current => ({ ...current, icon: value === "auto" ? "" : value }));
                      }}
                      disabled={saving || importing}
                    >
                      <SelectTrigger id="space-icon-choice" className="min-w-0 whitespace-nowrap max-md:min-h-11"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto"><span className="flex items-center gap-2"><SpaceIcon name={form.name} kind={form.kind} />自动搭配</span></SelectItem>
                        {spaceIconGroups.map(({ label, icons }) => (
                          <SelectGroup key={label}>
                            <SelectLabel>{label}</SelectLabel>
                            {Object.entries(icons).map(([id, { label: iconLabel }]) => (
                              <SelectItem key={id} value={id}><span className="flex items-center gap-2"><SpaceIcon name={form.name} icon={id} />{iconLabel}</span></SelectItem>
                            ))}
                          </SelectGroup>
                        ))}
                        <SelectItem value="custom" disabled={!form.icon.startsWith("png:")} className={form.icon.startsWith("png:") ? undefined : "hidden"}>
                          <span className="flex items-center gap-2"><SpaceIcon {...form} />已导入</span>
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button type="button" className="max-md:min-h-11" disabled={saving || importing} onClick={() => iconInput.current?.click()}>
                      <Upload size={15} />{importing ? "处理中…" : "导入图标"}
                    </Button>
                    <input ref={iconInput} type="file" className="hidden" accept={spaceIconFileTypes} aria-label="导入空间图标" onChange={event => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void importIcon(file);
                    }} />
                  </div>
                  <p className="mt-1 text-xs text-[var(--ui-text-subtle)]">SVG、PNG、JPEG 或 WebP，最多 256 KB。</p>
                  {iconError && <p className="ui-alert-bad mt-2" role="alert">{iconError}</p>}
                </div>
                <label className="mt-3 block text-xs font-medium text-[var(--ui-text-muted)]">
                  说明 <span className="font-normal text-[var(--ui-text-subtle)]">（可选）</span>
                  <Textarea
                    value={form.description}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                    placeholder="说明这个空间收纳什么内容"
                    className="ui-field mt-1.5 h-24 min-h-24 max-h-24 resize-none py-2.5 leading-5"
                    disabled={saving}
                    maxLength={500}
                  />
                </label>
                <div className="mt-auto flex items-center justify-end gap-2 pt-4">
                  <button type="submit" disabled={saving || importing || !form.name.trim()} className="ui-button-primary h-11 min-h-11 px-3 text-xs md:h-9 md:min-h-9">
                    {saving ? "保存中..." : <><Check size={14} /> {editingName ? "保存修改" : "创建空间"}</>}
                  </button>
                </div>
              </form>
            </section>
          </div>

          <div className="ui-status-accent mt-4 flex items-start gap-2 p-3 text-xs leading-5">
            <Archive size={14} className="mt-0.5 shrink-0" />
            <p>已归档的空间可以恢复。永久删除空间只会解除归属，知识条目和今日记录都会保留。</p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      {dialog}
    </Dialog.Root>
  );
}
