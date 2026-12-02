import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { useBlocker } from "@tanstack/react-router";
import { Brain, ChevronRight, DatabaseBackup, Palette, Plug, Search, Settings, Sparkles, X } from "lucide-react";
import { readLocalStorage, readSessionStorage, removeSessionStorage, writeLocalStorage } from "../lib/storage";
import { useMobileLayout } from "../lib/useMobileLayout";
import { useWideLayout } from "../lib/useWideLayout";
import AIPanel from "./settings/AIPanel";
import AppearancePanel from "./settings/AppearancePanel";
import ConnectionPanel from "./settings/ConnectionPanel";
import DataSafetyPanel from "./settings/DataSafetyPanel";
import ReviewSettingsPanel from "./settings/ReviewSettingsPanel";
import { IconButton } from "./ui/button";
import { useConfirmDialog } from "./ui/Feedback";
import { Input } from "./ui/reading-surface";
import { SelectField, SelectItem } from "./ui/select";
import WorkspaceHeader from "./workspace/WorkspaceHeader";
import "./settings/settings.css";

const categories = [
  { id: "connect", label: "连接服务", icon: Plug, description: "管理此设备访问服务器的方式。", keywords: "服务器 地址 令牌 token 网络 诊断 运行概览" },
  { id: "appearance", label: "外观", icon: Palette, description: "调整主题、强调色和显示效果。", keywords: "主题 颜色 简洁显示 深色 浅色 系统" },
  { id: "review", label: "复习计划", icon: Brain, description: "自定每天的新题配额和每轮的题量。", keywords: "FSRS 新题 队列 每天 上限 记忆" },
  { id: "ai", label: "AI 配置", icon: Sparkles, description: "管理模型服务和各任务使用的模型。", keywords: "模型 API Key 服务商 路由 档案 测试" },
  { id: "data", label: "备份与迁移", icon: DatabaseBackup, description: "用快照保护服务器数据，或通过文件转移内容。", keywords: "导入 导出 恢复 备份 迁移 数据库 ZIP JSON Markdown" },
] as const;

type Tab = typeof categories[number]["id"];
type TabRequest = Tab | "export";
const settingsTabStorageKey = "daily-summary-settings-tab";

function resolveTab(value?: string | null): Tab | undefined {
  if (value === "backup" || value === "export") return "data";
  return categories.find(({ id }) => id === value)?.id;
}

interface SettingsPageProps extends ComponentProps<typeof AppearancePanel> {
  requestedTab?: string;
  onTabChange: (tab: TabRequest) => void;
  onConnectionSaved?: (message?: string) => void;
}

export default function SettingsPage({
  requestedTab,
  onTabChange,
  onConnectionSaved,
  ...appearance
}: SettingsPageProps) {
  const mobile = useMobileLayout();
  const wide = useWideLayout();
  const [fallbackTab] = useState(() =>
    resolveTab(readSessionStorage(settingsTabStorageKey)) ??
    resolveTab(readLocalStorage(settingsTabStorageKey)) ?? "connect",
  );
  const tab = resolveTab(requestedTab) ?? fallbackTab;
  const category = categories.find(({ id }) => id === tab)!;
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousTab = useRef(tab);
  const focusHeading = useRef(false);
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([tab]));
  const [dirtyTabs, setDirtyTabs] = useState<Set<Tab>>(new Set());
  const { confirm, dialog } = useConfirmDialog();

  useEffect(() => removeSessionStorage(settingsTabStorageKey), []);
  useEffect(() => {
    setVisited(current => current.has(tab) ? current : new Set(current).add(tab));
    writeLocalStorage(settingsTabStorageKey, tab);
  }, [tab]);

  useLayoutEffect(() => {
    if (previousTab.current === tab) return;
    const origin = document.getElementById(`settings-panel-${previousTab.current}`);
    previousTab.current = tab;
    pageRef.current?.closest("#main-content")?.scrollTo({ top: 0 });
    if (focusHeading.current || origin?.contains(document.activeElement) || document.activeElement === document.body) {
      headingRef.current?.focus({ preventScroll: true });
    }
    focusHeading.current = false;
  }, [tab]);

  const markDirty = useCallback((id: Tab, dirty: boolean) => {
    setDirtyTabs((current) => {
      if (current.has(id) === dirty) return current;
      const next = new Set(current);
      if (dirty) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const query = search.trim().toLowerCase();
  const matched = categories.filter(({ label, keywords }) =>
    query.split(/\s+/).every(word => `${label} ${keywords}`.toLowerCase().includes(word))
  );

  const selectCategory = (next: Tab) => {
    setSearch("");
    if (next !== tab) onTabChange(next);
  };

  const openSearchResult = (next: Tab) => {
    if (next === tab) headingRef.current?.focus();
    else focusHeading.current = true;
    selectCategory(next);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Tab) => {
    const index = categories.findIndex(({ id }) => id === current);
    let next = index;
    if (event.key === (wide ? "ArrowDown" : "ArrowRight")) next = (index + 1) % categories.length;
    else if (event.key === (wide ? "ArrowUp" : "ArrowLeft")) next = (index + categories.length - 1) % categories.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = categories.length - 1;
    else return;
    event.preventDefault();
    const id = categories[next].id;
    document.getElementById(`settings-tab-${id}`)?.focus();
    selectCategory(id);
  };

  const shouldBlockSettings = useCallback(async () => {
    if (!dirtyTabs.size) return false;
    const shouldLeave = await confirm({
      title: "放弃未保存的设置？",
      message:
        "离开设置页会丢弃未保存的修改和待确认的导入预览。",
      confirmText: "放弃并离开",
      danger: true,
    });
    return !shouldLeave;
  }, [confirm, dirtyTabs.size]);

  useBlocker({
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && shouldBlockSettings(),
    enableBeforeUnload: dirtyTabs.size > 0,
    disabled: dirtyTabs.size === 0,
  });

  const panel = (id: Tab, children: ReactNode) => (
    <div
      id={`settings-panel-${id}`}
      role={mobile ? "region" : "tabpanel"}
      aria-labelledby={mobile ? "settings-current-heading" : `settings-tab-${id}`}
      tabIndex={mobile ? undefined : 0}
      hidden={tab !== id}
      className="st-tab-panel"
    >
      {tab === id || visited.has(id) ? children : null}
    </div>
  );

  return (
    <div className="wb-page st-page" ref={pageRef}>
      <div className="st-frame">
        <WorkspaceHeader icon={Settings} title="设置" />
        <div className="st-layout">
          <nav className="st-navigation" aria-label="设置分类">
            {mobile ? (
              <SelectField aria-label="设置分类" value={tab} onValueChange={value => selectCategory(value as Tab)}>
                {categories.map(({ id, label, icon: Icon }) => (
                  <SelectItem key={id} value={id}>
                    <span className="st-category-option"><Icon size={17} aria-hidden="true" />{label}{dirtyTabs.has(id) ? " · 未保存" : ""}</span>
                  </SelectItem>
                ))}
              </SelectField>
            ) : (
              <>
                <div className="wb-search st-search">
                  <Search size={16} aria-hidden="true" />
                  <Input
                    ref={searchRef}
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === "Escape" && search) {
                        event.stopPropagation();
                        setSearch("");
                      }
                      if (event.key === "Enter" && query && matched.length === 1) {
                        openSearchResult(matched[0].id);
                      }
                    }}
                    placeholder="搜索设置"
                    aria-label="搜索设置分类"
                  />
                  {search && (
                    <IconButton label="清除设置搜索" variant="ghost" onClick={() => {
                      setSearch("");
                      searchRef.current?.focus();
                    }}><X size={15} aria-hidden="true" /></IconButton>
                  )}
                </div>
                {query && (
                  <div className="st-search-results">
                    <p role="status">{matched.length ? `${matched.length} 个匹配分类` : "未找到匹配的设置"}</p>
                    {matched.map(({ id, label, icon: Icon }) => (
                      <button key={id} type="button" className="st-nav-item" onClick={() => openSearchResult(id)}>
                        <Icon size={18} aria-hidden="true" />{label}<ChevronRight size={15} aria-hidden="true" className="ml-auto" />
                      </button>
                    ))}
                  </div>
                )}
                <div className="st-nav-tabs" role="tablist" aria-orientation={wide ? "vertical" : "horizontal"} aria-label="设置分类">
                  {categories.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      id={`settings-tab-${id}`}
                      className="st-nav-item"
                      role="tab"
                      aria-selected={tab === id}
                      aria-label={label + (dirtyTabs.has(id) ? "（有未保存更改）" : "")}
                      aria-controls={`settings-panel-${id}`}
                      tabIndex={tab === id ? 0 : -1}
                      onClick={() => selectCategory(id)}
                      onKeyDown={event => handleTabKeyDown(event, id)}
                    >
                      <Icon size={18} aria-hidden="true" />
                      {label}
                      {dirtyTabs.has(id) && <span className="st-nav-dirty" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </nav>
          <section className="st-main" aria-label="当前设置">
            <header className="st-category-heading">
              <div className={mobile ? "sr-only" : undefined}>
                <h2 id="settings-current-heading" ref={headingRef} tabIndex={-1}>{category.label}</h2>
                {!mobile && <p>{category.description}</p>}
              </div>
              {dirtyTabs.has(tab) && <span className="st-category-unsaved" role="status">未保存</span>}
            </header>
            <div className="st-content">
              {panel("connect", <ConnectionPanel onConnectionSaved={onConnectionSaved} onDirtyChange={dirty => markDirty("connect", dirty)} />)}
              {panel("appearance", <AppearancePanel {...appearance} />)}
              {panel("review", <ReviewSettingsPanel onDirtyChange={dirty => markDirty("review", dirty)} />)}
              {panel("ai", <AIPanel onDirtyChange={dirty => markDirty("ai", dirty)} />)}
              {panel("data", <DataSafetyPanel
                view={requestedTab === "export" ? "transfer" : "backup"}
                onViewChange={view => onTabChange(view === "transfer" ? "export" : "data")}
                onDirtyChange={dirty => markDirty("data", dirty)}
              />)}
            </div>
          </section>
        </div>
      </div>
      {dialog}
    </div>
  );
}
