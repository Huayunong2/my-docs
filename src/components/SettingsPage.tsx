import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { useBlocker } from "@tanstack/react-router";
import { Brain, ChevronRight, DatabaseBackup, Palette, Plug, Search, Sparkles, X } from "lucide-react";
import { readLocalStorage, readSessionStorage, removeSessionStorage, writeLocalStorage } from "../lib/storage";
import { useMobileLayout } from "../lib/useMobileLayout";
import { useQuery } from "@tanstack/react-query";
import AppearancePanel from "./settings/AppearancePanel";
import ConnectionPanel from "./settings/ConnectionPanel";
import ReviewSettingsPanel from "./settings/ReviewSettingsPanel";
import { IconButton } from "./ui/button";
import { InlineError, LoadingState, useConfirmDialog } from "./ui/Feedback";
import { Input } from "./ui/reading-surface";
import "./settings/settings.css";

const categories = [
  { id: "connect", label: "连接服务", short: "连接", icon: Plug, description: "管理此设备使用的服务器，检查连接与运行状态。" },
  { id: "appearance", label: "外观", short: "外观", icon: Palette, description: "主题与颜色即时生效，只保存在当前设备。" },
  { id: "review", label: "复习计划", short: "复习", icon: Brain, description: "每天先安排到期题，再按上限补充新题。" },
  { id: "ai", label: "AI 配置", short: "AI", icon: Sparkles, description: "设置服务商，为不同任务选择模型并测试连接。" },
  { id: "data", label: "备份与迁移", short: "数据", icon: DatabaseBackup, description: "用快照恢复服务器数据，或通过文件导入和导出内容。" },
] as const;

type Tab = typeof categories[number]["id"];
type TabRequest = Tab | "export";
const destinations: { tab: TabRequest; label: string; keywords: string; target?: string }[] = [
  { tab: "connect", label: "服务器地址与访问令牌", keywords: "连接 服务 token 网络 api", target: "server-url" },
  { tab: "connect", label: "Agent 接入", keywords: "MCP Codex 授权 令牌 迁移 接入码 提示词 快速接入 Git 日报", target: "settings-agent" },
  { tab: "connect", label: "运行概览与诊断", keywords: "服务器 磁盘 数据库 完整性", target: "settings-runtime" },
  { tab: "appearance", label: "显示模式与强调色", keywords: "外观 深色 浅色 系统 颜色 主题" },
  { tab: "appearance", label: "简洁显示", keywords: "动画 装饰", target: "settings-simple" },
  { tab: "review", label: "每日新题与每轮题量", keywords: "复习计划 队列 上限 配额 FSRS 记忆" },
  { tab: "ai", label: "模型服务与 API Key", keywords: "服务商 地址 密钥 配置" },
  { tab: "ai", label: "任务路由与模型档案", keywords: "每日总结 周复盘 月复盘 知识提取", target: "settings-routing" },
  { tab: "ai", label: "测试 AI 连接", keywords: "模型 测试", target: "ai-test-content" },
  { tab: "data", label: "备份与恢复", keywords: "快照 数据库 下载" },
  { tab: "export", label: "导出与迁移", keywords: "文件 数据 ZIP JSON Markdown" },
  { tab: "export", label: "导入数据", keywords: "恢复 文件 JSON Markdown", target: "settings-import" },
];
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
  const [jump, setJump] = useState<typeof destinations[number] | null>(null);
  const [fallbackTab] = useState(() =>
    resolveTab(readSessionStorage(settingsTabStorageKey)) ??
    resolveTab(readLocalStorage(settingsTabStorageKey)) ?? "connect",
  );
  const tab = resolveTab(requestedTab) ?? fallbackTab;
  const category = categories.find(({ id }) => id === tab)!;
  const ai = useQuery({
    queryKey: ["settingsModule", "ai"],
    queryFn: () => import("./settings/AIPanel"),
    enabled: tab === "ai",
    staleTime: Infinity,
  });
  const data = useQuery({
    queryKey: ["settingsModule", "data"],
    queryFn: () => import("./settings/DataSafetyPanel"),
    enabled: tab === "data",
    staleTime: Infinity,
  });
  const AIPanel = ai.data?.default;
  const DataSafetyPanel = data.data?.default;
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

  const selectCategory = (next: TabRequest, target: typeof destinations[number] | null = null) => {
    setJump(target);
    if (next !== tab || (tab === "data" && requestedTab === "export")) onTabChange(next);
  };

  useLayoutEffect(() => {
    if (!jump || resolveTab(jump.tab) !== tab ||
        (tab === "data" && (jump.tab === "export") !== (requestedTab === "export"))) return;
    if (jump.target && ((tab === "ai" && !AIPanel) || (tab === "data" && !DataSafetyPanel))) return;
    const target = (jump.target && document.getElementById(jump.target)) || headingRef.current;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
    setJump(null);
  }, [jump, requestedTab, tab, AIPanel, DataSafetyPanel]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Tab) => {
    const index = categories.findIndex(({ id }) => id === current);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % categories.length;
    else if (event.key === "ArrowLeft") next = (index + categories.length - 1) % categories.length;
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
      role="tabpanel"
      aria-labelledby={`settings-tab-${id}`}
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
        <header className="st-top">
          <h1>设置</h1>
          <SettingsSearch onSelect={item => selectCategory(item.tab, item)} />
        </header>
        <div className="st-nav-tabs" role="tablist" aria-label="设置分类">
          {categories.map(({ id, label, short, icon: Icon }) => (
            <button key={id} id={`settings-tab-${id}`} className="st-nav-item" type="button"
              role="tab" aria-selected={tab === id} aria-label={label + (dirtyTabs.has(id) ? "（有未保存更改）" : "")}
              aria-controls={`settings-panel-${id}`} tabIndex={tab === id ? 0 : -1}
              onClick={() => selectCategory(id)} onKeyDown={event => handleTabKeyDown(event, id)}>
              <Icon size={18} aria-hidden="true" />{mobile ? short : label}
              {dirtyTabs.has(id) && <span className="st-nav-dirty" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <div className="st-layout">
          <aside className="st-category-heading">
            <div className="st-symbol"><category.icon size={25} strokeWidth={1.7} /></div>
            <h2 id="settings-current-heading" ref={headingRef} tabIndex={-1}>{category.label}</h2>
            <p>{category.description}</p>
            {dirtyTabs.size > 0 && (
              <div className="st-pending">
                <strong role="status">未保存的修改</strong>
                {categories.filter(item => dirtyTabs.has(item.id)).map(item => (
                  <button type="button" key={item.id} onClick={() => {
                    focusHeading.current = item.id !== tab;
                    selectCategory(item.id === "data" ? "export" : item.id);
                    if (item.id === tab) pageRef.current?.closest("#main-content")?.scrollTo({ top: 0 });
                  }}>{item.label}<ChevronRight size={14}/></button>
                ))}
              </div>
            )}
          </aside>
          <section className="st-main" aria-label="当前设置">
            <div className="st-content">
              {panel("connect", <ConnectionPanel onConnectionSaved={onConnectionSaved} onDirtyChange={dirty => markDirty("connect", dirty)} />)}
              {panel("appearance", <AppearancePanel {...appearance} />)}
              {panel("review", <ReviewSettingsPanel onDirtyChange={dirty => markDirty("review", dirty)} />)}
              {panel("ai", AIPanel ? <AIPanel onDirtyChange={dirty => markDirty("ai", dirty)} />
                : ai.isError ? <InlineError message="无法打开 AI 配置。" onRetry={() => void ai.refetch()} retrying={ai.isFetching} />
                : <LoadingState label="正在打开 AI 配置…" rows={2} />)}
              {panel("data", DataSafetyPanel ? <DataSafetyPanel
                view={requestedTab === "export" ? "transfer" : "backup"}
                onViewChange={view => onTabChange(view === "transfer" ? "export" : "data")}
                onDirtyChange={dirty => markDirty("data", dirty)}
              /> : data.isError ? <InlineError message="无法打开备份与迁移。" onRetry={() => void data.refetch()} retrying={data.isFetching} />
                : <LoadingState label="正在打开备份与迁移…" rows={2} />)}
            </div>
          </section>
        </div>
      </div>
      {dialog}
    </div>
  );
}

function SettingsSearch({ onSelect }: { onSelect: (item: typeof destinations[number]) => void }) {
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const openResult = (item: typeof destinations[number]) => {
    setSearch("");
    onSelect(item);
  };
  const query = search.trim().toLowerCase();
  const matched = destinations.filter(({ tab, label, keywords }) => {
    const name = categories.find(item => item.id === resolveTab(tab))?.label;
    return query.split(/\s+/).every(word => `${name} ${label} ${keywords}`.toLowerCase().includes(word));
  });

  return (
    <div className="st-finder" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setSearch("");
    }} onKeyDown={event => {
      if (event.nativeEvent.isComposing || !query) return;
      if (event.key === "Escape") { setSearch(""); searchRef.current?.focus(); return; }
      if (event.key === "Enter" && event.target === searchRef.current && matched.length) {
        event.preventDefault();
        openResult(matched[0]);
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const options = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input, .st-search-results button"));
      const index = options.indexOf(event.target as HTMLElement);
      options[(index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length].focus();
    }}>
      <div className="st-search">
        <Search size={17} aria-hidden="true" />
        <Input ref={searchRef} type="search" value={search} onChange={event => setSearch(event.target.value)}
          placeholder="搜索设置" aria-label="搜索设置" enterKeyHint="search"
          aria-controls={query ? "settings-destinations" : undefined} />
        {search && <IconButton label="清除设置搜索" variant="ghost" onClick={() => {
          setSearch(""); searchRef.current?.focus();
        }}><X size={16}/></IconButton>}
      </div>
      {query && (
        <div className="st-search-results" id="settings-destinations">
          <p role="status">{matched.length ? `${matched.length} 项设置` : "没找到，试试“主题”或“导出”"}</p>
          {matched.map(item => (
            <button key={item.label} type="button" onMouseDown={event => event.preventDefault()} onClick={() => openResult(item)}>
              <span>{item.label}</span>
              <small>{categories.find(category => category.id === resolveTab(item.tab))?.label}</small>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
