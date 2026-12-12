import type { RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import { Bold, Code, Heading2, List, ListChecks, Quote } from "lucide-react";

export default function MarkdownTools({ editorRef, disabled }: {
  editorRef: RefObject<EditorView | null>;
  disabled?: boolean;
}) {
  function formatSelection(prefix: string, suffix = "") {
    const view = editorRef.current;
    if (!view || view.composing) return;
    const { doc, selection } = view.state;
    const { from, to } = selection.main;
    const start = suffix ? from : doc.lineAt(from).from;
    const selected = doc.sliceString(start, to);
    const insert = suffix ? prefix + selected + suffix :
      prefix + selected.replace(/\n(?!$)/g, "\n" + prefix);
    view.dispatch({
      changes: { from: start, to, insert },
      selection: { anchor: from + prefix.length, head: start + insert.length - suffix.length },
      scrollIntoView: true,
    });
    view.focus();
  }

  return (
    <div role="group" aria-label="Markdown 格式">
      {([
        [Heading2, "二级标题", "## "], [Bold, "加粗", "**", "**"],
        [List, "无序列表", "- "], [ListChecks, "待办事项", "- [ ] "],
        [Quote, "引用", "> "], [Code, "行内代码", "`", "`"],
      ] as const).map(([Icon, label, prefix, suffix]) => (
        <button key={label} title={label} aria-label={label} disabled={disabled}
          onClick={() => formatSelection(prefix, suffix)}>
          <Icon size={16}/>
        </button>
      ))}
    </div>
  );
}
