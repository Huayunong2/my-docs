import { useEffect, useState, type ComponentType, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import { Textarea } from "../ui/reading-surface";

export type EditorProps = {
  value: string;
  onChange: (text: string) => void;
  editorRef: RefObject<EditorView | null>;
  onReady?: (view: EditorView) => void;
  label: string;
  placeholder: string;
  theme: "light" | "dark";
  format?: "markdown" | "json";
  height?: string;
  minHeight?: string;
};

function PlainEditor({ value, onChange, label, placeholder, minHeight }: EditorProps) {
  return (
    <div className="plain-editor flex h-full flex-col gap-2 p-3">
      <p role="status" className="text-xs text-[var(--ui-text-muted)]">格式工具加载失败，仍可用纯文本编辑和保存。</p>
      <Textarea className="min-h-0 flex-1" style={{ minHeight }} aria-label={label}
        value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} />
    </div>
  );
}

let loaded: ComponentType<EditorProps> | undefined;
let pending: Promise<ComponentType<EditorProps>> | undefined;
export function loadEditor() {
  return pending ??= import("./MarkdownEditor")
    .then(module => loaded = module.default)
    .catch(error => {
      pending = undefined;
      throw error;
    });
}

export default function DeferredEditor(props: EditorProps) {
  const [Editor, setEditor] = useState(() => loaded);
  useEffect(() => {
    if (Editor) return;
    let mounted = true;
    void loadEditor().catch(() => PlainEditor).then(component => {
      if (mounted) setEditor(() => component);
    });
    return () => { mounted = false; };
  }, [Editor]);
  if (Editor) return <Editor {...props} />;
  return <div role="status" className="p-5 text-sm text-[var(--ui-text-muted)]">正在打开编辑器…</div>;
}
