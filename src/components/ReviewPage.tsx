import { Field, Textarea } from "./ui/reading-surface";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  Link2,
  PencilLine,
  X,
  ArrowLeft,
  HelpCircle,
  RotateCcw,
  Ellipsis,
  ChevronDown,
} from "lucide-react";
import * as api from "../lib/api";
import type { KnowledgeCard, ReviewCard, ReviewGrade } from "../lib/api";
import { cardTypeLabels } from "../lib/cardLabels";
import type { Page } from "../App";
import MarkdownContent from "./MarkdownContent";
import { InlineError, useConfirmDialog } from "./ui/Feedback";
import { Button, IconButton } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import WorkspaceHeader from "./workspace/WorkspaceHeader";
import { isKnowledgeShortcut } from "../lib/knowledgePresentation";
import { writeSessionStorage } from "../lib/storage";
import { toast } from "sonner";
import ReviewOverview from "./reviews/ReviewOverview";
import "./reviews/review-session.css";

const gradeOptions: Array<{
  grade: ReviewGrade;
  label: string;
}> = [
  { grade: "again", label: "忘记" },
  { grade: "hard", label: "困难" },
  { grade: "good", label: "记得" },
  { grade: "easy", label: "轻松" },
];

const reviewItemTypeLabels: Record<string, string> = {
  basic: "基础问答",
  cloze: "填空",
  code: "代码题",
  compare: "对比题",
  scenario: "场景题",
};

function formatReviewPreview(preview?: api.ReviewGradePreview): string {
  if (!preview) return "";
  if (preview.interval_days <= 0) return "今天再来";
  if (preview.interval_days === 1) return "明天";
  if (preview.interval_days <= 30)
    return `${Math.round(preview.interval_days)} 天后`;
  return preview.next_review_at
    ? `${preview.next_review_at.slice(5).replace("-", "/")}`
    : "稍后安排";
}

export default function ReviewPage({
  onEditDate,
  onNavigate,
  onOpenKnowledgeCard,
}: {
  onEditDate: (date: string) => void;
  onNavigate: (page: Page) => void;
  onOpenKnowledgeCard: (cardId: string) => void;
}) {
  const [sessionStarted, setSessionStarted] = useState(false);
  const [sessionRatings, setSessionRatings] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const gradeLock = useRef(false);
  const discardLock = useRef(false);
  const { confirm, dialog } = useConfirmDialog();
  const questionRef = useRef<HTMLDivElement>(null);
  const studyRef = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const completionRef = useRef<HTMLHeadingElement>(null);
  const resumeFocus = useRef(false);
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [stats, setStats] = useState<api.DueReviewStats | null>(null);
  const [reviewStats, setReviewStats] =
    useState<api.ReviewStatsResponse | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState("");
  const [gradeError, setGradeError] = useState("");
  const [editError, setEditError] = useState("");
  const [editing, setEditing] = useState<KnowledgeCard | null>(null);
  const [editLabelIndex, setEditLabelIndex] = useState<api.KnowledgeCardLabel[] | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editTagsText, setEditTagsText] = useState("");
  const [editRelatedText, setEditRelatedText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [batchComplete, setBatchComplete] = useState(false);
  const [batchRemaining, setBatchRemaining] = useState(0);

  const loadToken = useRef(0);
  const editingTriggerRef = useRef<HTMLButtonElement | null>(null);
  const queryClient = useQueryClient();
  const editorLoadToken = useRef(0);
  const load = useCallback(async () => {
    const token = ++loadToken.current;
    setLoading(true);
    setError("");
    try {
      const [res, statsRes] = await Promise.all([
        api.getDueReviewCards(),
        api.getReviewStats().catch(() => null),
      ]);
      if (token !== loadToken.current) return;
      editorLoadToken.current += 1;
      setEditorLoading(false);
      setCards(res.cards);
      setStats(res.stats);
      setReviewStats(statsRes);
      setIndex(0);
      setRevealed(false);
      setGradeError("");
      setBatchComplete(false);
      setBatchRemaining(0);
    } catch (e) {
      if (token === loadToken.current) setError(api.getErrorMessage(e));
    } finally {
      if (token === loadToken.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const current = cards[index] || null;
  const currentCardIdRef = useRef<string | null>(null);
  currentCardIdRef.current = current?.knowledge_card_id || null;
  const currentRelatedIds = current?.related_ids || [];
  const relatedLabelsQuery = useQuery({
    queryKey: api.knowledgeQueryKeys.labels(currentRelatedIds),
    queryFn: ({ signal }) => api.getKnowledgeCardLabels(currentRelatedIds, { signal }),
    enabled: Boolean(current && revealed && currentRelatedIds.length),
    staleTime: 5 * 60_000,
  });

  const gradePreviewQuery = useQuery({
    queryKey: api.reviewQueryKeys.preview(current?.id || ""),
    queryFn: ({ signal }) => api.getReviewPreview(current!.id, { signal }),
    enabled: Boolean(current && revealed),
    staleTime: 5 * 60_000,
  });
  const gradePreviews = useMemo(
    () =>
      new Map(
        (gradePreviewQuery.data || []).map((preview) => [
          preview.grade,
          preview,
        ]),
      ),
    [gradePreviewQuery.data],
  );

  const grade = useCallback(
    async (value: ReviewGrade) => {
      if (
        !current ||
        !revealed ||
        !sessionStarted ||
        grading ||
        gradeLock.current
      )
        return;
      gradeLock.current = true;
      editorLoadToken.current += 1;
      setEditorLoading(false);
      setGrading(true);
      setGradeError("");
      try {
        const updated = await api.gradeReviewCard(current.id, value);
        setSessionRatings((count) => count + 1);
        void queryClient.invalidateQueries({ queryKey: ["dueCount"] });
        setShowHint(false);
        await queryClient.invalidateQueries({
          queryKey: api.reviewQueryKeys.preview(current.id),
        });
        const remaining = cards.filter((card) => card.id !== current.id);
        if (value === "again") {
          // 当天重来：放回队列尾部，稍后再遇到；今日 due 数不减
          setCards([...remaining, updated]);
          toast.success("已安排今天稍后再次复习");
        } else {
          setCards(remaining);
          if (remaining.length === 0) {
            const nextDue = stats ? Math.max(0, stats.due - 1) : 0;
            if (nextDue > 0) {
              // 当前批次完成但服务端仍有待复习卡，停在明确的批次完成态，避免无感跳转。
              setBatchRemaining(nextDue);
              setBatchComplete(true);
            } else {
              // 队列已空：重新拉取以刷新统计与完成态
              void load();
            }
          }
          toast.success("已记录评分");
        }
        setRevealed(false);
        setStats((s) =>
          s
            ? {
                ...s,
                due: value === "again" ? s.due : Math.max(0, s.due - 1),
                due_reviews:
                  typeof s.due_reviews === "number"
                    ? Math.max(
                        0,
                        s.due_reviews -
                          (value === "again" || !current.next_review_at
                            ? 0
                            : 1),
                      )
                    : s.due_reviews,
                new_cards:
                  typeof s.new_cards === "number"
                    ? Math.max(
                        0,
                        s.new_cards -
                          (value === "again" || current.next_review_at ? 0 : 1),
                      )
                    : s.new_cards,
                reviewed_today: s.reviewed_today + 1,
              }
            : s,
        );
      } catch (e) {
        setGradeError(api.getErrorMessage(e));
      } finally {
        gradeLock.current = false;
        setGrading(false);
      }
    },
    [
      cards,
      current,
      revealed,
      sessionStarted,
      grading,
      load,
      queryClient,
      stats,
    ],
  );

  // 空格显示答案，1-4 评分
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        !isKnowledgeShortcut(e) ||
        e.repeat ||
        editing ||
        grading ||
        !sessionStarted ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      )
        return;
      if (!current || loading) return;
      if (!revealed) {
        if (
          (e.key === " " || e.key === "Enter") &&
          !(e.target instanceof Element && e.target.closest("button, a, summary"))
        ) {
          e.preventDefault();
          setRevealed(true);
        }
        return;
      }
      const map: Record<string, ReviewGrade> = {
        "1": "again",
        "2": "hard",
        "3": "good",
        "4": "easy",
      };
      const gradeKey = map[e.key];
      if (gradeKey) void grade(gradeKey);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [current, grade, loading, revealed, sessionStarted, editing, grading]);

  useEffect(() => {
    if (sessionStarted && current && !loading && !revealed) {
      setShowHint(false);
      studyRef.current?.scrollTo({ top: 0 });
      questionRef.current?.focus({ preventScroll: true });
    }
  }, [current?.id, sessionStarted, loading, revealed]);

  useEffect(() => {
    const answer = answerRef.current;
    const study = studyRef.current;
    if (revealed && !loading && answer && study) {
      answer.focus({ preventScroll: true });
      const top = answer.getBoundingClientRect().top - study.getBoundingClientRect().top;
      // Keep the question in view when there is also room for the start of the answer.
      if (top < 0 || study.clientHeight - top < Math.min(160, study.clientHeight / 2)) {
        study.scrollTop += top - 16;
      }
    }
  }, [revealed, loading]);

  useEffect(() => {
    if (!sessionStarted && resumeFocus.current && startRef.current) {
      startRef.current.focus({ preventScroll: true });
      resumeFocus.current = false;
    }
  }, [sessionStarted]);

  const openSource = () => {
    if (!current) return;
    if (current.source_review_id) {
      onNavigate("reviews");
      return;
    }
    const date = current.source_date;
    if (date) onEditDate(date);
  };

  const relatedCards = relatedLabelsQuery.data || [];

  const openEdit = (event?: React.MouseEvent<HTMLButtonElement>) => {
    if (!current || editorLoading) return;
    if (event) editingTriggerRef.current = event.currentTarget;
    const cardId = current.knowledge_card_id;
    const requestId = ++editorLoadToken.current;
    setEditorLoading(true);
    void Promise.all([
      api.getKnowledgeCard(cardId),
      api.getKnowledgeCardLabels(),
    ])
      .then(([card, labels]) => {
        if (
          requestId !== editorLoadToken.current ||
          currentCardIdRef.current !== cardId
        ) return;
        setEditError("");
        setEditLabelIndex(labels);
        setEditing(card);
        setEditTitle(card.title);
        setEditContent(card.content);
        setEditTagsText(card.tags.join(", "));
        setEditRelatedText(
          ((card.declared_related_ids?.length
            ? card.declared_related_ids
            : card.related_ids) || [])
            .map((id) => labels.find((item) => item.id === id)?.title || "")
            .filter(Boolean)
            .join(", "),
        );
      })
      .catch((error) => {
        if (
          requestId === editorLoadToken.current &&
          currentCardIdRef.current === cardId
        ) {
          toast.error(`无法加载知识条目编辑信息：${api.getErrorMessage(error)}。请重试。`);
        }
      })
      .finally(() => {
        if (requestId === editorLoadToken.current) setEditorLoading(false);
      });
  };

  const resolveRelatedIds = (text: string): string[] => {
    const titles = text
      .split(",")
      .map((title) => title.trim())
      .filter(Boolean);
    const ids: string[] = [];
    for (const title of titles) {
      const matched = editLabelIndex?.find(
        (card) => card.id !== editing?.id && card.title === title,
      );
      if (matched && !ids.includes(matched.id)) ids.push(matched.id);
    }
    return ids;
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSavingEdit(true);
    setEditError("");
    try {
      await api.updateKnowledgeCard(editing.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        tags: editTagsText
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean),
        related_ids: resolveRelatedIds(editRelatedText),
      });
      setEditing(null);
      setEditLabelIndex(null);
      // 编辑知识正文可能让当前复习题变为 stale；重新取队列，避免继续操作已失效的投影。
      await load();
      toast.success("知识条目已更新");
    } catch (e) {
      setEditError(api.getErrorMessage(e));
    } finally {
      setSavingEdit(false);
    }
  };

  const finished =
    !loading &&
    !error &&
    !batchComplete &&
    stats !== null &&
    cards.length === 0;

  useEffect(() => {
    if (sessionStarted && (finished || batchComplete) && !loading) {
      completionRef.current?.focus({ preventScroll: true });
    }
  }, [batchComplete, finished, loading, sessionStarted]);

  const closeEditor = async () => {
    if (!editing || savingEdit || discardLock.current) return;
    const changed =
      editTitle !== editing.title ||
      editContent !== editing.content ||
      editTagsText !== editing.tags.join(", ") ||
      editRelatedText !==
        (
          (editing.declared_related_ids?.length
            ? editing.declared_related_ids
            : editing.related_ids) || []
        )
          .map((id) => editLabelIndex?.find((card) => card.id === id)?.title || "")
          .filter(Boolean)
          .join(", ");
    if (changed) {
      discardLock.current = true;
      try {
        const leave = await confirm({
          title: "放弃知识条目的修改？",
          message: "还有修改未保存。",
          confirmText: "放弃修改",
        });
        if (!leave) return;
      } finally {
        discardLock.current = false;
      }
    }
    setEditing(null);
    setEditLabelIndex(null);
  };

  const studying = sessionStarted && current && !loading && !batchComplete;
  const queueMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="rs-queue-menu" aria-label="复习操作">
          <Ellipsis size={18} aria-hidden="true" />
          <span>复习操作</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="rs-queue-menu-content">
        <DropdownMenuItem
          onSelect={() => {
            writeSessionStorage("daily-summary-settings-tab", "review");
            onNavigate("settings");
          }}
        >
          <CalendarClock aria-hidden="true" /> 复习计划
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void load()} disabled={grading || loading}>
          <RotateCcw aria-hidden="true" /> 刷新队列
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="wb-page rs-page" data-studying={Boolean(studying)}>
      {!studying && (
        <div className="rs-page-header">
          <WorkspaceHeader icon={Brain} title="记忆复习" />
          {queueMenu}
        </div>
      )}
      <div className="rs-main">
        {studying ? (
          <div className="rs-session">
            <header className="rs-session-bar">
              <h1 className="sr-only">记忆复习</h1>
              <Button
                variant="ghost"
                className="rs-pause"
                disabled={grading}
                onClick={() => {
                  resumeFocus.current = true;
                  setSessionStarted(false);
                  setRevealed(false);
                  setGradeError("");
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" /> 暂停本轮
              </Button>
              <p className="rs-session-progress" role="status">
                <span>本轮已评分 <b>{sessionRatings}</b> 次</span>
                <span>剩余 <b>{cards.length}</b> 道</span>
              </p>
              {queueMenu}
            </header>

            <div ref={studyRef} className="rs-study-content" role="region" aria-label="复习题与答案" tabIndex={0}>
              {error && <InlineError message={`队列刷新失败，仍可查看上次读取的题目。 ${error}`} onRetry={load} />}
              <div className="rs-question" key={current.id} ref={questionRef} tabIndex={-1}>
                <div className="rs-question-meta">
                  <span>{reviewItemTypeLabels[current.item_type] || current.item_type}</span>
                  <span>{cardTypeLabels[current.card_type]}</span>
                  <span>{current.review_count ? `已复习 ${current.review_count} 次` : "首次复习"}</span>
                </div>
                <h2 className="rs-context-title">{current.title}</h2>
                <div className="rs-prompt">
                  <MarkdownContent content={current.prompt} />
                </div>
                {current.hint && !revealed && (
                  <div className="rs-hint">
                    <Button
                      variant="ghost"
                      aria-expanded={showHint}
                      aria-controls={showHint ? "review-question-hint" : undefined}
                      onClick={() => setShowHint((value) => !value)}
                    >
                      <HelpCircle size={15} aria-hidden="true" />
                      {showHint ? "收起提示" : "给我一点提示"}
                    </Button>
                    {showHint && <p id="review-question-hint">{current.hint}</p>}
                  </div>
                )}
              </div>

              {revealed && (
                <section className="rs-answer" aria-labelledby="review-answer-title">
                  <h3 id="review-answer-title" className="rs-answer-label" ref={answerRef} tabIndex={-1}>
                    <CheckCircle2 size={17} aria-hidden="true" /> 参考答案
                  </h3>
                  <MarkdownContent content={current.answer} />
                  <details className="rs-evidence">
                    <summary>
                      <Link2 size={16} aria-hidden="true" />
                      来源与关联知识
                      <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    {current.source_excerpt && <blockquote>{current.source_excerpt}</blockquote>}
                    <div className="wb-inline-actions">
                      {(current.source_date || current.source_review_id) && (
                        <Button variant="ghost" onClick={openSource}>
                          <ExternalLink size={15} aria-hidden="true" /> 查看来源
                        </Button>
                      )}
                      <Button variant="ghost" onClick={openEdit} loading={editorLoading}>
                        {!editorLoading && <PencilLine size={15} aria-hidden="true" />}
                        {editorLoading ? "读取中…" : "编辑知识条目"}
                      </Button>
                      {relatedLabelsQuery.isError && (
                        <InlineError
                          message={`关联知识暂时无法加载：${api.getErrorMessage(relatedLabelsQuery.error)}`}
                          onRetry={() => void relatedLabelsQuery.refetch()}
                        />
                      )}
                      {relatedCards.map((related) => (
                        <Button key={related.id} variant="ghost" onClick={() => onOpenKnowledgeCard(related.id)}>
                          {related.title}
                        </Button>
                      ))}
                    </div>
                  </details>
                </section>
              )}
            </div>

            <footer className="rs-answer-actions" data-revealed={revealed}>
              {!revealed ? (
                <>
                  <p className="rs-reveal-instruction">先回想，再核对答案。</p>
                  <Button variant="primary" className="rs-reveal" aria-keyshortcuts="Space Enter" onClick={() => setRevealed(true)}>
                    <Eye size={17} aria-hidden="true" /> 显示答案 <kbd aria-hidden="true">Space</kbd>
                  </Button>
                </>
              ) : (
                <>
                  <div className="rs-grade-heading">
                    <h2 id="review-grade-title">这次记得怎么样？</h2>
                    <span role="status">
                      {grading
                        ? "正在记录…"
                        : gradePreviewQuery.isFetching
                          ? "读取下次复习时间…"
                          : gradePreviewQuery.isError
                            ? "间隔暂不可用，仍可评分"
                            : "下次复习"}
                    </span>
                  </div>
                  {gradeError && <InlineError message={`评分失败，请重试。${gradeError}`} />}
                  <div className="rs-grade-grid" role="group" aria-labelledby="review-grade-title" aria-busy={grading}>
                    {gradeOptions.map((option, i) => (
                      <Button
                        key={option.grade}
                        data-grade={option.grade}
                        disabled={grading}
                        aria-keyshortcuts={String(i + 1)}
                        onClick={() => void grade(option.grade)}
                      >
                        <span>{option.label}</span>
                        <kbd aria-hidden="true">{i + 1}</kbd>
                        <small>{formatReviewPreview(gradePreviews.get(option.grade)) || "—"}</small>
                      </Button>
                    ))}
                  </div>
                </>
              )}
            </footer>
          </div>
        ) : (
          <ReviewOverview
            stats={stats}
            reviewStats={reviewStats}
            loading={loading}
            error={error}
            batchRemaining={batchComplete ? batchRemaining : 0}
            cardCount={cards.length}
            sessionRatings={sessionRatings}
            startRef={startRef}
            completionRef={completionRef}
            onRefresh={load}
            onStart={() => setSessionStarted(true)}
            onContinue={() => {
              setSessionStarted(true);
              void load();
            }}
            onNavigate={onNavigate}
          />
        )}
      </div>
      <Dialog.Root
        open={!!editing}
        onOpenChange={(open) => {
          if (!open) void closeEditor();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
          {editing && (
            <Dialog.Content
              className="wb-modal rs-edit-dialog ui-modal-surface fixed inset-x-3 bottom-3 z-50 outline-hidden data-[state=open]:animate-fade-in sm:left-1/2 sm:right-auto sm:top-1/2 sm:bottom-auto sm:w-[calc(100%-1.5rem)] sm:-translate-x-1/2 sm:-translate-y-1/2"
              onCloseAutoFocus={(event) => {
                const trigger = editingTriggerRef.current;
                if (trigger?.isConnected && !trigger.disabled) {
                  event.preventDefault();
                  trigger.focus({ preventScroll: true });
                }
              }}
            >
              <header>
                <Dialog.Title>编辑知识条目</Dialog.Title>
                <Dialog.Close asChild>
                  <IconButton variant="ghost" label="关闭编辑知识条目" disabled={savingEdit}>
                    <X size={18} aria-hidden="true" />
                  </IconButton>
                </Dialog.Close>
              </header>
              <Dialog.Description className="sr-only">
                编辑知识条目的标题、正文、标签和关联知识条目。
              </Dialog.Description>
              <form noValidate onSubmit={(event) => {
                event.preventDefault();
                if (!savingEdit && editLabelIndex && editTitle.trim() && editContent.trim()) void saveEdit();
              }}>
                <div className="rs-edit-fields">
                  {editError && <InlineError message={editError} />}
                  <Field label="知识标题" value={editTitle} required onChange={(e) => setEditTitle(e.target.value)} />
                  <label className="workbench-field">
                    <span>知识正文</span>
                    <Textarea value={editContent} required onChange={(e) => setEditContent(e.target.value)} />
                  </label>
                  <Field label="标签" placeholder="多个标签用逗号分隔" value={editTagsText} onChange={(e) => setEditTagsText(e.target.value)} />
                  <Field label="关联知识条目" placeholder="多个标题用逗号分隔" value={editRelatedText} onChange={(e) => setEditRelatedText(e.target.value)} />
                </div>
                <footer>
                  <Button disabled={savingEdit} onClick={() => void closeEditor()}>取消</Button>
                  <Button type="submit" variant="primary" loading={savingEdit} disabled={!editLabelIndex || !editTitle.trim() || !editContent.trim()}>
                    {savingEdit ? "保存中…" : "保存"}
                  </Button>
                </footer>
              </form>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
      {dialog}
    </div>
  );
}
