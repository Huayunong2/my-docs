import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
import { X, RefreshCw } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { copyText } from "../../lib/clipboard";
import * as api from "../../lib/api";
import { useMobileLayout } from "../../lib/useMobileLayout";
import MarkdownContent from "./DeferredMarkdown";
import type { OrganizerDraft } from "../knowledge/CandidateOrganizer";
import "../knowledge/organize.css";

const CandidateOrganizer = lazy(() => import("../knowledge/CandidateOrganizer"));

interface CandidateQueue {
  candidates: api.KnowledgeCardCandidate[];
  keys: string[];
  active: number;
  skipped: number[];
  drafts: Record<string, OrganizerDraft>;
}
const emptyQueue: CandidateQueue = { candidates: [], keys: [], active: 0, skipped: [], drafts: {} };

function restoreTaskFocus(origin: HTMLElement | null) {
  const targets = [
    origin,
    document.getElementById("ai-task-launcher"),
    document.querySelector<HTMLElement>('.shell-mobile-nav [aria-label="打开更多入口"]'),
    document.getElementById("main-content"),
  ];
  targets.find(element => element?.isConnected && element.getClientRects().length)?.focus({ preventScroll: true });
}

const isActive = (task: api.AiTaskView) => task.status === "running" || task.status === "queued";

const canRetry = (task: api.AiTaskView) => ["failed", "completed_with_errors", "cancelled"].includes(task.status);

const taskNames: Record<api.AiTaskId, string> = {
  daily_summary: "每日总结",
  knowledge_extract: "知识条目提取",
  weekly_review: "周复盘",
  monthly_review: "月复盘",
};
const statusNames: Record<string, string> = {
  queued: "排队中",
  running: "进行中",
  completed: "已完成",
  completed_with_errors: "部分完成",
  failed: "失败",
  cancelled: "已取消",
};

const createdFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});
function createdLabel(unix?: number) {
  return unix ? createdFormat.format(unix * 1000) : "时间未提供";
}

export default function AiTaskTray({
  open,
  onOpenChange,
  onRunningCountChange,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRunningCountChange: (count: number) => void;
  returnFocus: { current: HTMLElement | null };
}) {
  const mobile = useMobileLayout();
  const [{ height: viewportHeight, width: viewportWidth, bottom: viewportBottom }, setViewport] =
    useState({ height: innerHeight, width: innerWidth, bottom: 0 });
  useLayoutEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport?.height || innerHeight;
      const width = innerWidth;
      const bottom = Math.max(0, innerHeight - height - (viewport?.offsetTop ?? 0));
      setViewport(previous => height === previous.height && width === previous.width && bottom === previous.bottom
        ? previous : { height, width, bottom });
    };
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    update();
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [open]);
  const [filter, setFilter] = useState<"all" | "active" | "retry">("all");
  const [selected, setSelected] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const listPosition = useRef<{ entry: HTMLButtonElement; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !body.current || !listPosition.current) return;
    if (selected) {
      body.current.scrollTop = 0;
      if (mobile) back.current?.focus({ preventScroll: true });
    } else {
      const { entry, top } = listPosition.current;
      body.current.scrollTop = top;
      if (entry.isConnected) entry.focus({ preventScroll: true });
      else body.current.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      listPosition.current = null;
    }
  }, [selected, open, mobile]);
  const [queues, setQueues] = useState<Record<string, CandidateQueue>>({});
  const server = api.getServerUrl();
  const queueKey = `${server}:${selected}`;
  const { candidates, active, skipped } = queues[queueKey] || emptyQueue;
  const updateQueue = (update: (queue: CandidateQueue) => CandidateQueue) =>
    setQueues(current => ({ ...current, [queueKey]: update(current[queueKey] || emptyQueue) }));
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const [error, setError] = useState("");
  const [popover, setPopover] = useState({ left: 16, top: 80 });
  const wasOpen = useRef(open);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["aiTasks", server],
    queryFn: ({ signal }) => api.listAiTasks({ signal }),
    refetchInterval: ({ state }) => state.data?.some(isActive) ? 1500 : open ? 15_000 : false,
  });
  const tasks = query.data ?? [];
  const summary = tasks.find(item => item.id === selected);
  const detail = useQuery({
    queryKey: ["aiTask", server, selected],
    queryFn: ({ signal }) => api.getAiTask(selected!, false, { signal }),
    enabled: open && !!selected,
    // The list already reports progress. Fall back to a slow read for partial results
    // that don't change the rounded percentage.
    refetchInterval: ({ state }) => open && state.data && isActive(state.data) ? 10_000 : false,
  });
  useEffect(() => {
    if (!open || !detail.data || !isActive(detail.data) || !summary) return;
    if (!isActive(summary) || summary.progress_percent > detail.data.progress_percent) {
      void detail.refetch({ cancelRefetch: false });
    }
  }, [open, summary, detail.data, detail.refetch]);

  useEffect(() => {
    const update = () => void query.refetch();
    window.addEventListener("ai-tasks-changed", update);
    return () => window.removeEventListener("ai-tasks-changed", update);
  }, [query.refetch]);
  useEffect(() => {
    if (!detail.data || detail.data.id !== selected) return;
    const incoming = (detail.data.result?.cards || []).map((card: api.KnowledgeCardCandidate, index: number) => ({
      ...card,
      candidate_key: `${detail.data!.id}:${index}`,
    }));
    setQueues(current => {
      const queue = current[queueKey] || emptyQueue;
      const known = new Set(queue.keys);
      const added = incoming.filter((card: api.KnowledgeCardCandidate) => !known.has(card.candidate_key!));
      if (!added.length) return current;
      return { ...current, [queueKey]: { ...queue, candidates: [...queue.candidates, ...added], keys: [...queue.keys, ...added.map((card: api.KnowledgeCardCandidate) => card.candidate_key!)] } };
    });
  }, [selected, detail.data, queueKey]);

  const task = detail.data || summary;
  const panelHeight = selected ? 660 : tasks.length > 2 ? 520 : 360;
  const activeTasks = tasks.filter(isActive);
  const retryTasks = tasks.filter(canRetry);
  const running = activeTasks.length;
  const visibleTasks = filter === "active" ? activeTasks : filter === "retry" ? retryTasks : tasks;
  const inputTokens = tasks.reduce((total, item) => total + (item.usage?.prompt_tokens ?? 0), 0);
  const outputTokens = tasks.reduce((total, item) => total + (item.usage?.completion_tokens ?? 0), 0);
  const hasKnownUsage = tasks.some((item) => item.usage !== null);
  const pricedTasks = tasks.filter((item) => item.estimated_cost_cny !== null);
  const estimatedCost = pricedTasks.reduce((total, item) => total + (item.estimated_cost_cny ?? 0), 0);
  const incompleteUsage = tasks.some((item) => isActive(item) || !item.usage_complete);
  const missingPrice = tasks.some((item) => item.usage_complete && item.usage && item.estimated_cost_cny === null);

  useEffect(() => { onRunningCountChange(running); }, [running, onRunningCountChange]);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) restoreTaskFocus(returnFocus.current);
    if (!wasOpen.current && open) void query.refetch({ cancelRefetch: false });
    wasOpen.current = open;
  }, [open, returnFocus, query.refetch]);
  useLayoutEffect(() => {
    if (!open || mobile) return;
    const anchor = returnFocus.current || document.getElementById("ai-task-launcher");
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(452, viewportWidth - 24);
    const height = Math.min(panelHeight, viewportHeight - 24);
    const left = Math.min(Math.max(rect.left + rect.width / 2 < viewportWidth / 2 ? rect.left : rect.right - width, 12), Math.max(12, viewportWidth - width - 12));
    const below = rect.bottom + 12;
    const top = below + height <= viewportHeight - 12 ? below : Math.max(12, rect.top - height - 12);
    setPopover({ left, top });
  }, [open, panelHeight, mobile, viewportHeight, viewportWidth, returnFocus]);

  const runAction = async (action: () => Promise<unknown>) => {
    if (actionLock.current) return;
    actionLock.current = true;
    setActionBusy(true);
    setError("");
    try {
      await action();
      await Promise.all([
        client.invalidateQueries({ queryKey: ["aiTasks"] }),
        client.invalidateQueries({ queryKey: ["aiTask"] }),
      ]);
    } catch (cause) {
      setError(api.getErrorMessage(cause));
    } finally { actionLock.current = false; setActionBusy(false); }
  };

  const taskSource = (item: api.AiTaskView) =>
    item.source_name || (item.date ? `记录日期 ${item.date}` : "处理范围见结果来源");
  const tokenTotal = (value: number) => !tasks.length ? "—" : !hasKnownUsage ? "未返回" : incompleteUsage ? `已知 ${value.toLocaleString("zh-CN")}+` : value.toLocaleString("zh-CN");

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={mobile}>
      <Dialog.Portal>
        {mobile && <Dialog.Overlay className="ko-task-overlay"/>}
        <Dialog.Content
          className="ko-task-dialog"
          data-expanded={!!selected}
          aria-describedby="ai-task-description"
          id="ai-task-panel"
          style={{ left: popover.left, top: popover.top, "--ko-panel-height": `${panelHeight}px`, "--ko-viewport-height": `${viewportHeight}px`, "--ko-viewport-bottom": `${viewportBottom}px` } as CSSProperties}
          onInteractOutside={(event) => {
            if (event.target instanceof Element && event.target.closest("#ai-task-launcher")) {
              event.preventDefault();
              return;
            }
            onOpenChange(false);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreTaskFocus(returnFocus.current);
          }}
        >
          <header>
            <div>
              <Dialog.Title>AI 用量与任务</Dialog.Title>
              <Dialog.Description id="ai-task-description">
                任务保留一小时，服务重启后清空。
              </Dialog.Description>
            </div>
            <Dialog.Close className="ui-icon-button" aria-label="关闭 AI 用量与任务">
              <X size={18} />
            </Dialog.Close>
          </header>

          {query.data && <section className="ko-usage-overview" aria-label="最近保留的 AI 用量">
            <div><span>进行中</span><strong>{running}</strong></div>
            <div><span>输入 token</span><strong>{tokenTotal(inputTokens)}</strong></div>
            <div><span>输出 token</span><strong>{tokenTotal(outputTokens)}</strong></div>
            <div><span>费用估算（CNY）</span><strong>{pricedTasks.length ? `¥${estimatedCost.toFixed(4)}${pricedTasks.length < tasks.length ? "+" : ""}` : !tasks.length ? "—" : missingPrice ? "未设置单价" : "未返回"}</strong></div>
            <p>{tasks.length ? `${tasks.length} 个任务（最近一小时）` : "尚无 AI 任务"}{incompleteUsage ? " · 有任务用量未返回完整" : ""}{missingPrice ? " · 部分模型未设置单价" : ""}</p>
          </section>}

          <div ref={body} className="ko-task-body">
            {query.isError && <button className="ui-button-secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>
              {query.isFetching ? "正在重试…" : query.data ? "刷新失败，点击重试" : "读取任务失败，重试"}
            </button>}
            {query.isError && !query.data ? null : query.isPending ? (
              <p className="ko-muted">正在读取最近的 AI 任务…</p>
            ) : !tasks.length ? (
              <p className="ko-muted">生成总结、复盘或提取知识后，可以在这里查看进度和结果。</p>
            ) : (
              <div className="ko-task-grid">
                {selected && <button ref={back} className="ui-button-ghost" onClick={() => setSelected(null)}>返回用量概览</button>}
                {!selected && (
                  <div className="ko-task-filters" role="group" aria-label="按任务状态筛选">
                    <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>全部 {tasks.length}</button>
                    <button aria-pressed={filter === "active"} onClick={() => setFilter("active")}>进行中 {running}</button>
                    <button aria-pressed={filter === "retry"} onClick={() => setFilter("retry")}>可重试 {retryTasks.length}</button>
                  </div>
                )}
                {!selected && !visibleTasks.length && (
                  <p role="status" className="ko-muted">{filter === "retry" ? "没有需要重试的任务。" : "当前没有进行中的任务。"}</p>
                )}
                <nav aria-label="AI 任务列表">
                  {(selected ? tasks : visibleTasks).map((item) => (
                    <button
                      className="ko-task-item" data-status={item.status}
                      aria-current={selected === item.id ? "true" : undefined}
                      key={item.id}
                      onClick={event => {
                        if (!selected) listPosition.current = { entry: event.currentTarget, top: body.current?.scrollTop ?? 0 };
                        setSelected(item.id);
                        setError("");
                      }}
                    >
                      <strong>{taskNames[item.task]}</strong>
                      <span>{taskSource(item)}</span>
                      <small>{statusNames[item.status] || item.status}{item.status === "running" ? ` · ${item.progress_percent}%` : ""} · {createdLabel(item.created_at_unix)}</small>
                    </button>
                  ))}
                </nav>

                {selected && <section className="ko-task-detail">
                  {detail.isError ? (
                    <div className="ui-alert-warn" role="alert"><p>{detail.error instanceof api.ApiError && detail.error.status === 404 ? "此任务已过期或服务已重启，结果无法再读取。请回到原页面重新生成。" : api.getErrorMessage(detail.error)}</p><button className="ui-button-secondary" onClick={() => void detail.refetch()}>重新读取</button></div>
                  ) : selected && detail.isPending ? (
                    <p className="ko-muted" role="status">正在读取任务结果…</p>
                  ) : !task ? (
                    <p className="ko-muted">选择任务查看处理范围、结果与用量。</p>
                  ) : (
                    <>
                      <div className="ko-task-title">
                        <div><h3>{taskNames[task.task]}</h3><p>来源：{taskSource(task)}</p><p>开始：{createdLabel(task.created_at_unix)}</p></div>
                        <span className="ko-task-status" data-status={task.status}>{statusNames[task.status] || task.status}{task.status === "running" ? ` · ${task.progress_percent}%` : ""}</span>
                      </div>
                      {task.status === "running" && <div className="ko-task-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={task.progress_percent} aria-label="AI 任务进度"><i style={{ width: `${task.progress_percent}%` }} /></div>}
                      <div className="ko-actions">
                        {task.status === "running" && <button className="ui-button-secondary" disabled={actionBusy} onClick={() => void runAction(() => api.cancelAiTask(task.id))}>取消任务</button>}
                        {canRetry(task) && <button className="ui-button-secondary" disabled={actionBusy} onClick={() => void runAction(() => api.retryAiTask(task.id))}><RefreshCw size={14} />重试未完成部分</button>}
                      </div>
                      {task.error && <p className="ui-alert-warn" role="alert">{task.error}</p>}
                      <p className="ko-task-usage" role="status">
                        {task.usage ? `本任务：输入 ${task.usage.prompt_tokens.toLocaleString("zh-CN")} · 输出 ${task.usage.completion_tokens.toLocaleString("zh-CN")} token${task.usage_complete ? "" : " · 用量尚未完整"}` : "本任务：供应商尚未返回 token 用量"}
                        {task.estimated_cost_cny !== null && ` · 估算 ¥${task.estimated_cost_cny.toFixed(4)}`}
                        {task.usage_complete && task.usage && task.estimated_cost_cny === null && " · 模型未设置单价"}
                      </p>
                      {task.task === "knowledge_extract" ? (
                        <>
                          {candidates[active] && !skipped.includes(active) ? (
                            <Suspense fallback={<p role="status">正在打开整理工具…</p>}>
                              <CandidateOrganizer
                                key={candidates[active].candidate_key}
                                candidate={candidates[active]}
                                sessionDraft={queues[queueKey]?.drafts[candidates[active].candidate_key!]}
                                onSessionDraftChange={draft => updateQueue(queue => ({ ...queue, drafts: { ...queue.drafts, [candidates[active].candidate_key!]: draft } }))}
                                sourceName={task.result?.source_name}
                                candidateKey={candidates[active].candidate_key}
                                sourceJobId={task.analysis_job_id || undefined}
                                onChange={(patch) => updateQueue(queue => ({ ...queue, candidates: queue.candidates.map((card, index) => index === active ? { ...card, ...patch } : card) }))}
                                onProcessed={() => updateQueue(queue => {
                                  const remaining = queue.candidates.filter((_, index) => index !== active);
                                  const stillSkipped = queue.skipped.filter(index => index !== active).map(index => index > active ? index - 1 : index);
                                  const next = remaining.findIndex((_, index) => !stillSkipped.includes(index));
                                  return { ...queue, candidates: remaining, skipped: stillSkipped, active: Math.max(0, next) };
                                })}
                                onSkip={() => updateQueue(queue => {
                                  const skippedNext = [...new Set([...queue.skipped, active])];
                                  return { ...queue, skipped: skippedNext, active: Math.max(0, queue.candidates.findIndex((_, index) => !skippedNext.includes(index))) };
                                })}
                              />
                            </Suspense>
                          ) : candidates.length ? (
                            <div className="ko-task-empty"><p>候选知识均已处理或跳过。</p><button className="ui-button-ghost" onClick={() => updateQueue(queue => ({ ...queue, skipped: [], active: 0 }))}>恢复候选列表</button></div>
                          ) : (
                            <p className="ko-muted">{task.status === "queued" ? "正在排队，轮到后会自动开始提取。" : task.status === "running" ? "正在提取候选知识，已完成部分会陆续显示。" : task.result?.cards?.length ? "本任务的候选知识已处理完成。" : "本任务没有提取到候选知识。"}</p>
                          )}
                        </>
                      ) : task.result?.summary ? (
                        <>
                          <MarkdownContent content={task.result.summary} />
                          <div className="ko-actions">
                            <button className="ui-button-secondary" onClick={async () => {
                              try { await copyText(task.result.summary); toast.success("已复制总结"); }
                              catch { toast.error("复制失败，请选择正文后复制"); }
                            }}>复制总结</button>
                            <Link className="ui-button-secondary" to="/today" search={{ date: task.date }} onClick={() => onOpenChange(false)}>返回原记录</Link>
                          </div>
                        </>
                      ) : task.result?.content ? (
                        <><MarkdownContent content={task.result.content} /><Link className="ui-button-secondary" to="/reviews" search={{}} onClick={() => onOpenChange(false)}>打开复盘</Link></>
                      ) : (
                        <p className="ko-muted">{isActive(task) ? "任务完成后，总结或复盘会显示在这里。" : "这次任务没有返回正文。"}</p>
                      )}
                    </>
                  )}
                  {error && <p role="alert" className="ui-alert-warn">{error}</p>}
                </section>}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
