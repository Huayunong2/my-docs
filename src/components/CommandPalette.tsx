import { useRef, useState, type RefObject } from "react";
import { Command } from "cmdk";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import {
  BarChart3, BookMarked, BookOpenText, Brain, CalendarDays, CalendarRange,
  CornerDownLeft, FilePlus2, FolderOutput, NotebookPen, Search, Settings,
  Sparkles, Trash2, WandSparkles, X, type LucideIcon,
} from "lucide-react";
import { useAppShell, type Page } from "../App";
import { pageLabels, pageShortcuts } from "../lib/navigationInteractions";
import "./workspace/commands.css";

const icons: Record<Page, LucideIcon> = {
  today: NotebookPen, history: CalendarDays, archive: CalendarRange, search: Search,
  stats: BarChart3, reviews: BookOpenText, knowledge: BookMarked, settings: Settings, review: Brain,
};

export default function CommandPalette({
  open, onClose, onNavigate, returnFocus,
}: {
  open: boolean;
  returnFocus?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onNavigate: (p: Page) => void;
}) {
  const shell = useAppShell();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const term = query.trim();
  const openTasks = useRef(false);
  const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  function searchEverywhere() {
    if (!term) return;
    shell.openSearchTerm(term);
    onClose();
  }
  const actions = [
    { label: "新建知识", icon: FilePlus2, keywords: ["创建", "添加", "new"], run: shell.openNewKnowledgeCard },
    { label: "生成复盘", icon: WandSparkles, keywords: ["周报", "月报", "周复盘", "月复盘"], run: () => navigate({ to: "/stats", search: { tab: "generate" } }) },
    { label: "AI 用量与任务", icon: Sparkles, keywords: ["进度", "费用", "token"], run: () => { openTasks.current = true; } },
    { label: "知识回收站", icon: Trash2, keywords: ["已删除", "恢复", "trash"], run: () => navigate({ to: "/knowledge/trash" }) },
    { label: "导入与导出", icon: FolderOutput, keywords: ["迁移", "export"], run: () => navigate({ to: "/settings", search: { tab: "export" } }) },
  ];
  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="ui-overlay fixed inset-0 z-40 data-[state=open]:animate-fade-in" />
        <Dialog.Content className="ui-modal-surface cmd-panel"
          onCloseAutoFocus={event => {
            event.preventDefault();
            const origin = returnFocus?.current;
            const target = origin?.isConnected && origin !== document.body ? origin : document.querySelector<HTMLButtonElement>(".shell-command");
            target?.focus({ preventScroll: true });
            if (openTasks.current) window.dispatchEvent(new CustomEvent("ai-tasks-open", { detail: target }));
          }}>
          <Dialog.Title className="sr-only">快速跳转</Dialog.Title>
          <Dialog.Description className="sr-only">查找页面、常用操作，或在全站搜索。</Dialog.Description>
          <Command loop label="快速跳转" onKeyDownCapture={event => {
            if (term && event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.stopPropagation();
              searchEverywhere();
            }
          }}>
            <div className="ui-command-input-row">
              <Search size={20}/>
              <Command.Input aria-label="搜索页面、操作或全文" autoFocus value={query} onValueChange={setQuery} placeholder="查找页面、操作或搜索内容…" className="ui-command-input"/>
              <Dialog.Close aria-label="关闭快速跳转"><X size={18}/></Dialog.Close>
            </div>
            <Command.List>
              <Command.Group heading="常用操作">
                {actions.map(({ label, icon: Icon, keywords, run }) => (
                  <Command.Item className="ui-command-item" key={label} value={label} keywords={keywords}
                    onSelect={() => { void run(); onClose(); }}>
                    <Icon size={17}/>{label}<CornerDownLeft size={15} className="cmd-enter"/>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="页面">
                {Object.entries(pageShortcuts).map(([key, page]) => {
                  const Icon = icons[page];
                  return (
                    <Command.Item className="ui-command-item" aria-label={pageLabels[page]} key={page} value={pageLabels[page]} keywords={[page]}
                      onSelect={() => onNavigate(page)}>
                      <Icon size={17}/>{pageLabels[page]}
                      <kbd>{modifier} {key}</kbd>
                    </Command.Item>
                  );
                })}
              </Command.Group>
              {term && <Command.Item className="ui-command-item cmd-full-search" forceMount value="global-search"
                onSelect={searchEverywhere}>
                <Search size={17}/><span>全站搜索「{term}」</span><kbd>{modifier} Enter</kbd>
              </Command.Item>}
            </Command.List>
            <footer><span>↑ ↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></footer>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
