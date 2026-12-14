import MarkdownTools from "./MarkdownTools";
import { Input, ReadingSurface, Textarea } from "./ui/reading-surface";
import { ConflictDialog } from "./RecordVersions";
import { Button } from "./ui/button";
import MarkdownOutline from "./MarkdownOutline";
import ReadingActions from "./workspace/ReadingActions";
import { useReadingScroll } from "../lib/useReadingScroll";
import { useWideLayout } from "../lib/useWideLayout";
import ResponsiveSplit from "./workspace/ResponsiveSplit";
import { useMobileLayout } from "../lib/useMobileLayout";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { contentLength } from "../lib/textMetrics";
import {
  AlertTriangle,
  BookMarked,
  CloudCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Eye,
  LoaderCircle,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenLine,
  Save,
  Smile,
  Sparkles,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import * as api from "../lib/api";
import type { Article } from "../lib/api";
import { invalidateArticleQueries } from "../lib/articleQueries";
import { offerArticleUndo } from "../lib/articleUndo";
import { MAX_TAGS, normalizeTag } from "../lib/tags";
import { DailyRecordSession } from "../lib/dailyRecordSession";
import DeferredMarkdown from "./workspace/DeferredMarkdown";
import { InlineError, LoadingState, useConfirmDialog } from "./ui/Feedback";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import DatePickerPopover from "./ui/date-picker";
import type { EditorView } from "@codemirror/view";
import DeferredEditor from "./workspace/DeferredEditor";
import { moods } from "../lib/moods";
import "./TodayPage.css";

const DAILY_TEMPLATE = `## {date}

### 1. 今天最重要的一个点


### 2. 我实际做了什么

- 
- 
- 

### 3. 为什么会这样



### 4. 我学到的通用规律



### 5. 下次先查哪里
`;

const TEMPLATES = [
  {
    name: "日总结（5问）",
    description: "适合严肃复盘，保留原因、规律和下次动作",
    template: DAILY_TEMPLATE,
    autoTitle: "{date} 总结",
  },
  {
    name: "空白",
    description: "直接从空白页开始写",
    template: "",
    autoTitle: "",
  },
  {
    name: "简洁日记",
    description: "轻量记录当天状态和收获",
    template: "## {date}\n\n今天...\n\n### 收获\n\n- \n\n### 反思\n\n- ",
    autoTitle: "{date} 日记",
  },
  {
    name: "问题复盘",
    description: "用于拆解问题、根因和预防动作",
    template:
      "## {date} 问题复盘\n\n### 问题是什么\n\n\n### 影响范围\n\n\n### 直接原因\n\n\n### 根因判断\n\n\n### 下次预防动作\n\n- ",
    autoTitle: "{date} 问题复盘",
  },
  {
    name: "学习记录",
    description: "记录概念、例子和仍未弄懂的问题",
    template:
      "## {date} 学习记录\n\n### 学了什么\n\n\n### 关键概念\n\n- \n\n### 例子或应用\n\n\n### 还没弄懂\n\n- ",
    autoTitle: "{date} 学习记录",
  },
  {
    name: "工作日志",
    description: "适合整理完成事项、问题和明日计划",
    template:
      "## {date}\n\n### 今日完成\n- \n- \n\n### 遇到的问题\n- \n\n### 明日计划\n- \n- ",
    autoTitle: "{date} 工作日志",
  },
];

const DEFAULT_TAG_SUGGESTIONS = [
  "工作",
  "学习",
  "复盘",
  "项目",
  "问题",
  "设计",
  "阅读",
  "健康",
  "沟通",
  "计划",
];

function todayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function relativeDateLabel(date: string): string {
  const today = todayDate();
  if (date === today) return "今天";
  if (date === shiftDate(today, -1)) return "昨天";
  if (date === shiftDate(today, 1)) return "明天";
  return date;
}

type LocalDraft = {
  baseRevision?: string;
  conflicted?: boolean;
  title: string;
  content: string;
  mood: string;
  tags: string[];
  spaces?: string[];
  savedAt: number;
};

function localDraftKey(date: string) {
  return `daily-summary:draft:${date}`;
}

function readLocalDraft(date: string): LocalDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(
      localStorage.getItem(localDraftKey(date)) || "null",
    ) as Partial<LocalDraft> | null;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      typeof parsed.title !== "string" ||
      typeof parsed.content !== "string" ||
      typeof parsed.mood !== "string" ||
      !Array.isArray(parsed.tags)
    ) {
      return null;
    }
    return {
      title: parsed.title,
      content: parsed.content,
      mood: parsed.mood,
      tags: parsed.tags.filter((tag): tag is string => typeof tag === "string"),
      spaces: Array.isArray(parsed.spaces)
        ? parsed.spaces.filter(
            (space): space is string => typeof space === "string",
          )
        : [],
      savedAt: parsed.savedAt,
      conflicted: parsed.conflicted === true,
      baseRevision: typeof parsed.baseRevision === 'string' ? parsed.baseRevision : undefined,
    };
  } catch {
    return null;
  }
}

function writeLocalDraft(date: string, draft: Omit<LocalDraft, "savedAt">) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      localDraftKey(date),
      JSON.stringify({ ...draft, savedAt: Date.now() }),
    );
  } catch {
    // localStorage 不可用时仍保留服务器自动保存流程。
  }
}

function clearLocalDraft(date: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(localDraftKey(date));
  } catch {
    // 忽略隐私模式或存储配额限制。
  }
}

type SaveStatus = "idle" | "saving" | "saved" | "error";
type MobilePane = "edit" | "preview";

export default function TodayPage({
  targetDate,
  targetNonce,
  initialEditing = false,
  onRead,
  onDateChange,
  onNavigate,
  returnTo,
  onReturn,
  returnLabel = "复盘库",
  zen,
  onToggleZen,
  dark,
  onWikiLink,
}: {
  targetDate?: string;
  targetNonce?: number;
  initialEditing?: boolean;
  onRead?: () => void;
  onDateChange?: (date: string) => void;
  onNavigate?: (page: "knowledge") => void;
  returnTo?: string;
  onReturn?: () => void;
  returnLabel?: string;
  zen?: boolean;
  onToggleZen?: () => void;
  dark?: boolean;
  onWikiLink?: (title: string) => void;
}) {
  const queryClient=useQueryClient();
  const titleFieldRef = useRef<HTMLTextAreaElement>(null);
  const [selectedDate, setSelectedDate] = useState(
    () => targetDate || todayDate(),
  );
  const [article, setArticle] = useState<Article | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removing = !!removingId && article?.id === removingId;
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mood, setMood] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  // 空间归属在知识确认阶段维护；这里只静默保留旧记录的关系，避免编辑日报时误清除。
  const [spaces, setSpaces] = useState<string[]>([]);
  const [incoming, setIncoming] = useState<Article | null>();
  const [comparing,setComparing] = useState(false);
  const blocked = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveError, setSaveError] = useState("");
  const [loadedDate, setLoadedDate] = useState<string | null>(null);
  const loading = loadedDate !== selectedDate;
  const [loadError, setLoadError] = useState("");
  const unavailable = !!loadError && !dirty;
  const saveDisabled = incoming !== undefined || loading || removing || unavailable || saveStatus === "saving";
  const [loadAttempt, setLoadAttempt] = useState(0);
  const editorRef = useRef<EditorView | null>(null);
  const isMobile = useMobileLayout();
  const wide=useWideLayout();
  const [metaExpanded, setMetaExpanded] = useState(false);
  const [mobilePane, setMobilePane] = useState<MobilePane>(() =>
    typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches
      ? initialEditing ? "edit" : "preview"
      : "edit",
  );
  useEffect(() => {
    if (isMobile) { setMobilePane(initialEditing ? "edit" : "preview"); setMetaExpanded(false); }
  }, [selectedDate, isMobile, initialEditing]);
  // Mobile starts with just the document. Keep an existing desktop session on resize.
  const [desktopDate, setDesktopDate] = useState(isMobile ? null : selectedDate);
  useEffect(() => {
    setDesktopDate(previous => !isMobile || previous === selectedDate ? selectedDate : null);
  }, [isMobile, selectedDate]);
  const readingOnly = isMobile && desktopDate !== selectedDate && mobilePane === "preview" && !zen;
  const single = zen ? "first" : wide ? undefined : mobilePane === "edit" ? "first" : "second";
  const suggestions = useQuery({
    queryKey: ["articleTagSuggestions", api.getServerUrl()],
    queryFn: ({ signal }) => api.getArticleTagSuggestions({ signal }),
    enabled: metaExpanded,
    staleTime: 60_000,
  });
  const [aiMode, setAiMode] = useState<"summary" | "knowledge" | null>(null);
  const aiPanel = useQuery({
    queryKey: ["todayAiPanel"],
    queryFn: () => import("./TodayAIPanel"),
    enabled: aiMode !== null,
    staleTime: Infinity,
  });
  useEffect(() => setAiMode(null), [selectedDate]);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);
  const aiTriggerRef = useRef<HTMLButtonElement | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const localDraftTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const articleRef = useRef<Article | null>(null);
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const [recordSession] = useState(() => new DailyRecordSession({
    create: api.createArticle,
    update: api.updateArticle,
  }));
  const externalNonceRef = useRef(targetNonce);
  const { confirm, dialog } = useConfirmDialog();
  const date = selectedDate;
  const quickTags = useMemo(
    () => [...new Set([...(suggestions.data ?? []), ...DEFAULT_TAG_SUGGESTIONS])]
      .filter(tag => !tags.includes(tag)).slice(0, 10),
    [suggestions.data, tags],
  );
  // Load article for selected date
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setLoadedDate(null);
    setIncoming(undefined);
    setComparing(false);
    blocked.current = false;
    setLoadError("");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (localDraftTimer.current) clearTimeout(localDraftTimer.current);
    setArticle(null);
    setTitle("");
    setContent("");
    setMood("");
    setTags([]);
    setTagInput("");
    setSpaces([]);
    setDirty(false);
    setSaveStatus("idle");
    setSaveError("");
    const generation = recordSession.begin(date, null);
    articleRef.current = null;
    const localDraft = readLocalDraft(date);
    const restoreLocalDraft = (serverArticle: Article | null) => {
      if (!localDraft) return false;
      const changed = localDraft.baseRevision
        ? localDraft.baseRevision !== (serverArticle?.revision ?? "absent")
        : !!serverArticle && localDraft.content !== serverArticle.content;
      if (changed || localDraft.conflicted) {
        blocked.current = true;
        setIncoming(serverArticle);
      }
      setTitle(localDraft.title);
      setContent(localDraft.content);
      setMood(localDraft.mood);
      setTags(localDraft.tags);
      setSpaces(localDraft.spaces || []);
      setDirty(true);
      setSaveStatus("idle");
      setSaveError("");
      toast.info("已恢复尚未同步的本地草稿");
      return true;
    };
    api
      .getTodayArticle(date, { signal: controller.signal })
      .then((a) => {
        if (cancelled || !recordSession.acceptLoaded(generation, a))
          return;
        if (a) {
          setArticle(a);
          articleRef.current = a;
          if (!restoreLocalDraft(a)) {
            setTitle(a.title);
            setContent(a.content);
            setMood(a.mood);
            setTags(a.tags);
            setSpaces(a.spaces || []);
            setDirty(false);
          }
        } else {
          restoreLocalDraft(null);
        }
      })
      .catch((e) => {
        if (cancelled) return;
        const restored = restoreLocalDraft(null);
        setLoadError(api.getErrorMessage(e));
        setSaveError(
          restored
            ? "连接服务器失败，已保留本地草稿，恢复连接后可继续保存。"
            : "连接服务器失败: " + api.getErrorMessage(e),
        );
        setSaveStatus("error");
      }).finally(() => { if (!cancelled) setLoadedDate(date); });

    return () => {
      cancelled = true;
      controller.abort();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (localDraftTimer.current) clearTimeout(localDraftTimer.current);
    };
  }, [date, loadAttempt]);

  // Keep ref in sync
  useEffect(() => {
    articleRef.current = article;
  }, [article]);

  const adopt = useCallback((latest: Article | null) => {
    recordSession.begin(date,latest);
    setIncoming(undefined);
    blocked.current=false;
    setComparing(false);
    setArticle(latest);
    articleRef.current=latest;
    setTitle(latest?.title ?? "");
    setContent(latest?.content ?? "");
    setMood(latest?.mood ?? "");
    setTags(latest?.tags ?? []);
    setSpaces(latest?.spaces ?? []);
    setDirty(false);
    setSaveError("");
    setSaveStatus("idle");
    clearLocalDraft(date);
    void invalidateArticleQueries(queryClient);
  },[date,queryClient,recordSession]);

  useEffect(() => {
    if (loading || removing || loadError || incoming !== undefined || saveStatus==="saving") return;
    const controller=new AbortController();
    let checking=false;
    const refresh=async()=>{
      if (checking || document.hidden || blocked.current) return;
      checking=true;
      const original=recordSession.article;
      try {
        const next=await api.checkArticleRevision(date,original?.revision??"absent",controller.signal);
        if (controller.signal.aborted || next===undefined || recordSession.article!==original ||
            (!original && !next) || (next && !next.revision) || next?.revision===original?.revision) return;
        if (dirty || saveTimer.current || localDraftTimer.current) {
          blocked.current=true;
          setIncoming(next);
        } else adopt(next);
      } catch { /* A failed background check must not interrupt reading or saving. */ }
      finally { checking=false; }
    };
    const timer=window.setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[adopt, date, dirty, incoming, loading, loadError, recordSession, removing, saveStatus]);

  // Persist save — uses ref to avoid stale closure
  const doSave = useCallback(
    async (
      newTitle: string,
      newContent: string,
      newMood: string,
      newTags = tags,
      newSpaces = spaces,
    ) => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = undefined;
      }
      if (localDraftTimer.current) {
        clearTimeout(localDraftTimer.current);
        localDraftTimer.current = undefined;
      }
      writeLocalDraft(date, {
        baseRevision: recordSession.article?.revision ?? 'absent', conflicted: blocked.current,
        title: newTitle,
        content: newContent,
        mood: newMood,
        tags: newTags,
        spaces: newSpaces,
      });
      if (blocked.current) return false;
      setSaveStatus("saving");
      setSaveError("");
      try {
        const result = await recordSession.save({
          date,
          title: newTitle || "(无标题)",
          content: newContent,
          mood: newMood,
          tags: newTags,
          spaces: newSpaces,
        });
        void invalidateArticleQueries(queryClient);
        if (!result.applied) return false;
        setArticle(result.article);
        setLoadError("");
        articleRef.current = result.article;
        clearLocalDraft(date);
        setDirty(false);
        setSaveStatus("saved");
        setTimeout(
          () => setSaveStatus((s) => (s === "saved" ? "idle" : s)),
          2000,
        );
        return true;
      } catch (e: any) {
        if (e instanceof api.ApiError && e.status===409) {
          try {
            const latest=await api.getTodayArticle(date);
            if (selectedDateRef.current!==date) return false;
            blocked.current=true;
            setIncoming(latest);
            setSaveStatus("idle");
            return false;
          } catch { /* Keep the draft and allow a retry. */ }
        }
        setSaveStatus("error");
        setSaveError(api.getErrorMessage(e));
        return false;
      }
    },
    [date, queryClient, spaces, tags],
  );

  // Auto-save with debounce
  const autoSave = useCallback(
    (
      newTitle: string,
      newContent: string,
      newMood: string,
      newTags = tags,
      newSpaces = spaces,
    ) => {
      recordSession.markEdited();
      if (localDraftTimer.current) clearTimeout(localDraftTimer.current);
      localDraftTimer.current = setTimeout(() => {
        localDraftTimer.current = undefined;
        writeLocalDraft(date, {
          baseRevision: recordSession.article?.revision ?? 'absent', conflicted: blocked.current,
          title: newTitle,
          content: newContent,
          mood: newMood,
          tags: newTags,
          spaces: newSpaces,
        });
      }, 180);
      setDirty(true);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        saveTimer.current = undefined;
        doSave(newTitle, newContent, newMood, newTags, newSpaces);
      }, 1200);
    },
    [date, doSave, spaces, tags],
  );

  // Manual save
  const handleManualSave = () => {
    if (saveDisabled) return;
    doSave(title, content, mood, tags, spaces);
  };

  const requestDateChange = useCallback(
    async (nextDate: string) => {
      if (!nextDate || nextDate === date) return;
      if (dirty || saveTimer.current) {
        const shouldSave = await confirm({
          title: "切换日期",
          message: "当前记录有未保存内容。切换日期前先保存吗？",
          confirmText: "先保存",
        });
        if (shouldSave) {
          const saved = await doSave(title, content, mood, tags, spaces);
          if (!saved) return;
        } else if (
          !(await confirm({
            title: "放弃未保存内容",
            message: "确定放弃未保存内容并切换日期？",
            confirmText: "放弃并切换",
            danger: true,
          }))
        ) {
          return;
        }
      }
      setSelectedDate(nextDate);
      onDateChange?.(nextDate);
    },
    [
      confirm,
      content,
      date,
      dirty,
      doSave,
      mood,
      onDateChange,
      spaces,
      tags,
      title,
    ],
  );

  const requestReturn = useCallback(async () => {
    if (!onReturn) return;
    if (dirty || saveTimer.current) {
      const shouldSave = await confirm({
        title: "离开当天记录",
        message: `当前记录有未保存内容。返回${returnLabel}前先保存吗？`,
        confirmText: "先保存",
      });
      if (shouldSave) {
        const saved = await doSave(title, content, mood, tags, spaces);
        if (!saved) return;
      } else if (
        !(await confirm({
          title: "放弃未保存内容",
          message: `确定放弃未保存内容并返回${returnLabel}？`,
          confirmText: "放弃并返回",
          danger: true,
        }))
      ) {
        return;
      }
    }
    onReturn();
  }, [
    confirm,
    content,
    dirty,
    doSave,
    mood,
    onReturn,
    returnLabel,
    spaces,
    tags,
    title,
  ]);

  useEffect(() => {
    if (targetDate && targetNonce !== externalNonceRef.current) {
      externalNonceRef.current = targetNonce;
      void requestDateChange(targetDate);
    }
  }, [requestDateChange, targetDate, targetNonce]);

  const handleTitleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    setTitle(e.target.value);
    autoSave(e.target.value, content, mood);
  };

  const handleContentChange = useCallback((value: string) => {
    setContent(value);
    autoSave(title, value, mood);
  }, [autoSave, mood, title]);

  const handleMoodChange = (m: string) => {
    // Click selected mood again to clear
    const newMood = mood === m ? "" : m;
    setMood(newMood);
    autoSave(title, content, newMood);
  };

  const addTag = (tag = tagInput) => {
    const normalized = normalizeTag(tag);
    if (tag === tagInput) setTagInput("");
    if (!normalized || tags.includes(normalized) || tags.length >= MAX_TAGS) return;
    const next = [...tags, normalized];
    setTags(next);
    autoSave(title, content, mood, next);
  };

  const removeTag = (tag: string) => {
    const next = tags.filter((item) => item !== tag);
    setTags(next);
    autoSave(title, content, mood, next);
  };

  const handleDelete = async () => {
    const current = articleRef.current;
    if (!current || removingId || blocked.current) return;
    const ok = await confirm({
      title: "移入记录回收站",
      message: `确定要把 ${date} 的记录移入回收站吗？正文和空间关系会保留，可随时恢复。`,
      confirmText: "移入回收站",
      danger: true,
    });
    if (!ok || selectedDateRef.current !== date) return;
    setRemovingId(current.id);
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = undefined;
    }
    try {
      await recordSession.whenIdle();
      await api.deleteArticle(current.id);
      void invalidateArticleQueries(queryClient, { removedId: current.id });
      // A user can keep reading another date while the server processes this request.
      const sameRecord = selectedDateRef.current === date && articleRef.current?.id === current.id;
      const generation = sameRecord ? recordSession.begin(date, null) : null;
      if (sameRecord) {
        if (localDraftTimer.current) clearTimeout(localDraftTimer.current);
        articleRef.current = null;
        setArticle(null);
        setTitle("");
        setContent("");
        setMood("");
        setTags([]);
        setTagInput("");
        setSpaces([]);
        setDirty(false);
        setSaveStatus("idle");
        setSaveError("");
      }
      clearLocalDraft(date);
      offerArticleUndo({ id: current.id, date }, async () => {
        void invalidateArticleQueries(queryClient);
        if (generation === null || selectedDateRef.current !== date) return;
        const restored = await api.getTodayArticle(date);
        if (selectedDateRef.current !== date || !recordSession.acceptLoaded(generation, restored)) return;
        if (!restored) throw new Error("恢复后暂时找不到这条记录，请刷新后重试。");
        articleRef.current = restored;
        setArticle(restored);
        setTitle(restored.title);
        setContent(restored.content);
        setMood(restored.mood);
        setTags(restored.tags);
        setSpaces(restored.spaces || []);
        setDirty(false);
        setSaveStatus("idle");
        setSaveError("");
      });
    } catch (error) {
      toast.error(`未能移入回收站，${api.getErrorMessage(error)}`);
    } finally {
      setRemovingId(null);
    }
  };

  const applyTemplate = async (tmpl: (typeof TEMPLATES)[number]) => {
    // Warn if overwriting existing content
    if (
      content.trim() &&
      !(await confirm({
        title: "套用模板",
        message: "当前内容将被模板替换，确定继续？",
        confirmText: "替换",
        danger: true,
      }))
    )
      return;
    const filled = tmpl.template.replace(/\{date\}/g, date);
    setContent(filled);
    setMobilePane("edit");
    toast.success(`已套用「${tmpl.name}」`);
    if (tmpl.autoTitle) {
      const t = tmpl.autoTitle.replace(/\{date\}/g, date);
      setTitle(t);
      autoSave(t, filled, mood, tags);
    } else {
      autoSave(title, filled, mood, tags);
    }
  };

  // Ctrl+S keyboard shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('[role="dialog"]')
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  // Guard against mobile tab switches or accidental browser close while edits are pending.
  useEffect(() => {
    const flushPendingSave = () => {
      if (removing) return;
      if (dirty || saveTimer.current) {
        writeLocalDraft(date, { title, content, mood, tags, spaces });
        doSave(title, content, mood, tags, spaces);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPendingSave();
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirty && !saveTimer.current) return;
      e.preventDefault();
      e.returnValue = "";
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [content, dirty, doSave, mood, removing, spaces, tags, title]);

  // 专注模式下按 Esc 退出
  useEffect(() => {
    if (!zen) return;
    // CodeMirror also handles Escape to clear a selection. Leave focus mode first.
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented ||
          document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],.cm-tooltip')) return;
      event.preventDefault();
      event.stopPropagation();
      onToggleZen?.();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [zen, onToggleZen]);

  useEffect(() => {
    const field = titleFieldRef.current;
    if (!field) return;
    const resize = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [title, zen, mobilePane, isMobile, wide]);

  const wordCount = useMemo(() => contentLength(content), [content]);
  const hasContent = wordCount > 0;
  const readingScroll = useReadingScroll(date, undefined, !loading && single !== "first", isMobile);
  const dateContext = relativeDateLabel(date);

  const status = incoming !== undefined ? "待核对" : loading ? "正在读取" : removing ? "正在移入回收站" : unavailable ? "读取失败" : saveStatus === "error" ? "保存失败" :
    saveStatus === "saving" ? "保存中" : dirty ? "待同步" : article?.agent ? "Agent 已写入" : article ? "已同步" : "尚无记录";
  const weekday = useMemo(() => new Date(date + "T12:00:00").toLocaleDateString("zh-CN", { weekday: "long" }), [date]);

  const titleInput = (
    <Textarea ref={titleFieldRef} rows={1} value={title} onChange={handleTitleChange}
      placeholder="为这一天写个标题…" aria-label="今日记录标题" disabled={loading || removing}
      className="today-title-input w-full resize-none overflow-hidden border-0 bg-transparent"/>
  );

  const editorPane = (
    <div className={`${zen || mobilePane === "edit" ? "flex" : "hidden"} today-editor-pane min-h-0 min-w-0 flex-col md:flex`}>
      <div className="journal-toolbar">
        <span className="journal-label"><PenLine size={15}/> 编辑</span>
        <MarkdownTools editorRef={editorRef} disabled={loading} />
      </div>
      <div className="today-writing-surface ui-editor-surface ui-code-editor h-[56dvh] min-h-0 w-full overflow-hidden md:h-auto md:flex-1">
        {loading ? <LoadingState label="正在读取记录…" rows={3} /> : (
          <DeferredEditor
            key={date}
            editorRef={editorRef}
            value={content}
            onReady={view => {
              if (isMobile) view.dispatch({ selection: { anchor: view.state.doc.length } });
            }}
            onChange={handleContentChange}
            placeholder={`记录 ${date} 的进展、想法与收获…`}
            label="今日记录正文"
            theme={dark ? "dark" : "light"}
            height="100%"
          />
        )}
      </div>
    </div>
  );
  const previewPane = <div
          className={`${mobilePane === "preview" ? "flex" : "hidden"} today-preview-pane min-h-0 min-w-0 flex-col md:flex`}
          style={zen ? { display: "none" } : undefined}
        >
          {single !== "first" && <TodayMarkdownPreview
            key={loading ? "loading" : date}
            scroll={readingScroll}
            live={wide && !zen}
            value={loading || !hasContent ? "" : content}
            isMobile={isMobile}
            onWikiLink={onWikiLink}
            onRepairContent={handleContentChange}
          >
            {loading || hasContent ? <LoadingState label="正在读取记录…" rows={3} /> : loadError && !dirty ? (
              <div className="today-reading-empty" role="alert">
                <h2>暂时无法读取记录</h2>
                <p>{loadError}</p>
                <Button onClick={() => setLoadAttempt(value => value + 1)}>重新读取</Button>
              </div>
            ) : (
              <div className="today-reading-empty">
                <PenLine size={26} aria-hidden="true"/>
                <h2>{article || title.trim() ? "正文暂时为空" : "这一天还没有记录"}</h2>
                {wide ? <p>在左侧编辑正文，修改会同步显示在这里。</p> : (
                  <Button variant="primary" onClick={() => setMobilePane("edit")}>
                    {article || title.trim() ? "补充正文" : "开始记录"}
                  </Button>
                )}
                {!article && !title.trim() && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {TEMPLATES.filter(t => ["学习记录", "工作日志", "问题复盘"].includes(t.name)).map(t =>
                      <Button key={t.name} variant="secondary" onClick={() => void applyTemplate(t)}>
                        {t.name}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </TodayMarkdownPreview>}
        </div>;
  return (
    <div
      className="page-surface page-surface-today h-full flex flex-col relative"
      data-zen={zen || undefined}
      data-mobile-pane={mobilePane}
    >
      {zen && (
        <div className="flex items-center justify-between px-3 py-2 md:px-8 md:py-3">
          <span className="text-xs font-medium text-[var(--ui-text-subtle)]">
            专注模式 · 按 Esc 退出
          </span>
          <button
            type="button"
            onClick={onToggleZen}
            className="ui-button-secondary h-8"
          >
            <Minimize2 size={14} /> 退出
          </button>
        </div>
      )}
      <div className="journal-header" hidden={zen}>
        <header className="journal-nav">
          {isMobile && returnTo && onReturn && (
            <Button variant="ghost" size="small" className="journal-back" onClick={() => void requestReturn()}>
              <ChevronLeft size={16} />返回{returnLabel}
            </Button>
          )}
          <div className="journal-date">
            <button aria-label="前一天" onClick={() => requestDateChange(shiftDate(date,-1))}><ChevronLeft size={17}/></button>
            <DatePickerPopover value={date} onChange={requestDateChange}/>
            <button aria-label="后一天" onClick={() => requestDateChange(shiftDate(date,1))}><ChevronRight size={17}/></button>
          </div>
          {!isMobile && <span className="journal-weekday">{weekday}</span>}
          {date !== todayDate() && <button className="journal-tool journal-today" onClick={() => requestDateChange(todayDate())}>今天</button>}
          <div className="journal-tools" inert={removing}>
            {isMobile ? <>
              <Button variant="primary" aria-label={mobilePane === "preview" ? "补记" : "返回阅读"} disabled={loading} onClick={() => {
                if (mobilePane === "preview") setMobilePane("edit");
                else { setMobilePane("preview"); if (initialEditing) onRead?.(); }
              }}>{mobilePane === "preview" ? <><PenLine size={15}/>补记</> : <><Eye size={15}/>阅读</>}</Button>
              <ReadingActions label="今日记录操作" actions={[
                ...(date !== todayDate() ? [{id:"today",label:"回到今天",onSelect:()=>requestDateChange(todayDate())}] : []),
                ...(returnTo && onReturn ? [{id:"return",label:`返回${returnLabel}`,icon:<ChevronLeft size={16}/>,onSelect:()=>void requestReturn()}] : []),
                {id:"save",label:"立即保存",icon:<Save size={16}/>,disabled:saveDisabled,onSelect:handleManualSave},
                {id:"summary",label:"AI 总结",icon:<Sparkles size={16}/>,disabled:loading || !hasContent,onSelect:origin=>{aiTriggerRef.current=origin;setAiMode("summary");}},
                {id:"knowledge",label:"提取知识",icon:<BookMarked size={16}/>,disabled:loading || !hasContent,onSelect:origin=>{aiTriggerRef.current=origin;setAiMode("knowledge");}},
                {id:"meta",label:"心情与标签",icon:<Smile size={16}/>,disabled:loading,onSelect:()=>setMetaExpanded(value=>!value)},
                {id:"focus",label:"专注编辑",icon:<Maximize2 size={16}/>,disabled:loading,onSelect:()=>{setMobilePane("edit");onToggleZen?.();}},
                ...TEMPLATES.map(template=>({id:`template:${template.name}`,label:`使用模板：${template.name}`,disabled:loading,onSelect:()=>void applyTemplate(template)})),
                ...(article ? [{id:"trash",label:"移入回收站",disabled:!!removingId,variant:"danger" as const,icon:<Trash2 size={16}/>,onSelect:()=>void handleDelete()}] : []),
              ]}/>

            </> : <>
              {returnTo && onReturn && <button className="journal-tool" onClick={() => void requestReturn()}>
                <ChevronLeft size={15}/> 返回{returnLabel}
              </button>}
              <span role="status" className="journal-status" data-error={!!loadError || saveStatus === "error"}>
                {saveStatus === "saving" ? <LoaderCircle size={16} className="animate-spin"/> :
                  saveStatus === "error" || loadError ? <AlertTriangle size={16}/> :
                  article && !dirty && !loading ? <CloudCheck size={17}/> : null}
                {status}
              </span>
            {/* Template picker */}
            <DropdownMenu>
              <DropdownMenuTrigger disabled={loading} className="journal-tool">
                <ClipboardList size={14} /> 模板 <ChevronDown size={13}/>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[calc(100vw-1.5rem)] max-w-[360px] p-2"
              >
                {TEMPLATES.map((t) => (
                  <DropdownMenuItem
                    key={t.name}
                    onSelect={() => applyTemplate(t)}
                    className="flex-col items-start gap-1 px-3 py-2.5"
                  >
                    <div className="flex w-full items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-[var(--ui-text)]">
                        {t.name}
                      </span>
                      {t.autoTitle && (
                        <span className="ui-status-accent rounded-full px-2 py-0.5 text-[10px] font-medium">
                          自动标题
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs leading-5 text-[var(--ui-text-subtle)]">
                      {t.description}
                    </p>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>


              <button className="journal-tool journal-ai" disabled={loading || !hasContent}
                onClick={event => { aiTriggerRef.current = event.currentTarget; setAiMode("summary"); }}>
                <Sparkles size={16}/> AI 总结
              </button>
              <button className="journal-tool" title="专注编辑" aria-label="专注编辑"
                onClick={() => { setMobilePane("edit"); onToggleZen?.(); }}><Maximize2 size={16}/></button>
              <button className="ui-button-primary" title="保存（Ctrl / ⌘ + S）" onClick={handleManualSave}
                disabled={saveDisabled}><Save size={15}/> 保存</button>
              <DropdownMenu>
                <DropdownMenuTrigger ref={moreTriggerRef} className="journal-tool" aria-label="更多操作"><MoreHorizontal size={19}/></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem disabled={loading || !hasContent} onSelect={() => { aiTriggerRef.current = moreTriggerRef.current; setAiMode("knowledge"); }}>
                    <BookMarked size={16}/> 提取知识
                  </DropdownMenuItem>
                  {article && <DropdownMenuItem disabled={!!removingId} className="text-[var(--ui-danger-text)]" onSelect={() => void handleDelete()}>
                    <Trash2 size={16}/> 移入回收站
                  </DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            </>}
          </div>
        </header>
        {aiMode && aiPanel.isPending && <p className="ui-loading" role="status">正在打开 AI 工具…</p>}
        {aiMode && aiPanel.isError && <InlineError message="AI 工具加载失败，记录仍可编辑。"
          onRetry={() => void aiPanel.refetch()} retrying={aiPanel.isFetching} />}
        {aiPanel.data && <aiPanel.data.default
          key={date}
          mode={aiMode}
          date={date}
          title={title}
          content={content}
          onMode={setAiMode}
          returnFocusRef={aiTriggerRef}
          onKnowledge={() => {
            setAiMode(null);
            onNavigate?.("knowledge");
          }}
          ensureSource={async () => {
            if (!dirty && articleRef.current?.content === content)
              return articleRef.current;
            const sourceDate = date;
            const saved = await doSave(title, content, mood, tags, spaces);
            return saved && selectedDateRef.current === sourceDate
              ? articleRef.current
              : null;
          }}
        />}

        {/* Save error banner */}
        {saveError && (!isMobile || !loadError || dirty) && (
          <div className="ui-alert-bad journal-save-error" role="alert">
            {saveError}
            <button
              type="button"
              disabled={loading || removing}
              onClick={unavailable ? () => setLoadAttempt(value => value + 1) : handleManualSave}
              className="ml-2 underline"
            >
              {unavailable ? "重试读取" : "重试保存"}
            </button>
            <button
              type="button"
              onClick={() => setSaveError("")}
              className="ml-2 underline"
            >
              关闭
            </button>
          </div>
        )}
      </div>

      {incoming !== undefined && <div className="ui-alert-warn mx-3 my-1 flex flex-wrap items-center justify-between gap-2 text-sm" role="alert">
        {incoming ? <><span>服务器记录已更新，草稿已保留，自动保存已暂停。</span>
          <Button size="small" onClick={()=>setComparing(true)}>核对记录</Button></> :
          <><span>服务器上已无此记录。草稿仍在本机，请检查回收站后重试。</span>
          <Button size="small" onClick={()=>setLoadAttempt(n=>n+1)}>重新读取</Button></>}
      </div>}
      {comparing && incoming && <ConflictDialog local={{title,content,mood,tags,spaces}} server={incoming}
        base={recordSession.article} onClose={()=>setComparing(false)} onUse={()=>adopt(incoming)}
        onMerge={text=>{
          const mergedTags=[...new Set([...tags,...incoming.tags])];
          const mergedSpaces=[...new Set([...spaces,...(incoming.spaces??[])])];
          recordSession.begin(date,incoming);
          setArticle(incoming);
          articleRef.current=incoming;
          setIncoming(undefined);
          blocked.current=false;
          setComparing(false);
          setContent(text);
          setTags(mergedTags);
          setSpaces(mergedSpaces);
          void doSave(title,text,mood,mergedTags,mergedSpaces);
        }}/>}
      <section className="journal-cover" hidden={zen}>
        <h1>{dateContext === "今天" ? "今日记录" : dateContext === date ? "每日记录" : dateContext + "的记录"}
          <span>·</span>{isMobile && weekday + " · "}{loading || (loadError && !dirty) ? "—" : wordCount.toLocaleString()} 字
          <span className="journal-compact-status" role="status" data-error={!!loadError || saveStatus === "error"}>· {status}</span>
        </h1>
        {isMobile && mobilePane === "preview" ?
          <h2 className="today-reading-title">{title || (loading ? "正在读取…" : article ? "无标题" : "写下今天的收获")}</h2> :
          null}
        {(!isMobile || mobilePane === "edit") && !zen && titleInput}
        <button className="journal-meta" aria-label="心情与标签" aria-expanded={metaExpanded}
          aria-controls="today-metadata" disabled={loading || removing} onClick={() => setMetaExpanded(value => !value)}>
          <span>{mood || <Smile size={15}/>} {moods.find(item => item.emoji === mood)?.label || "心情"}</span>
          {tags.length ? tags.slice(0,3).map(tag => <span key={tag}>#{tag}</span>) : <span><Tag size={14}/>添加标签</span>}
          {tags.length > 3 && <span>+{tags.length-3}</span>}
          {metaExpanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
        </button>
      </section>
      {zen && <div className="mx-auto w-full max-w-2xl px-4">{titleInput}</div>}
      <div id="today-metadata" inert={removing} hidden={!metaExpanded || zen}>
        {metaExpanded && <>
        <div className="today-meta-panel ui-panel-muted grid gap-3 p-2.5 lg:grid-cols-[minmax(260px,0.9fr)_1.1fr]">
          <div className="min-w-0">
            <div className="ui-section-kicker mb-2 flex items-center gap-2 px-1">
              <Smile size={13} /> 心情
            </div>
            <div className="flex flex-wrap gap-1.5 pb-0.5">
              {moods.map((m) => (
                <button
                  key={m.emoji}
                  type="button"
                  onClick={() => handleMoodChange(m.emoji)}
                  aria-pressed={mood === m.emoji}
                  className={
                    mood === m.emoji
                      ? "ui-filter-button ui-filter-button-active h-8 shrink-0 gap-1.5 px-2 text-sm"
                      : "ui-filter-button h-8 shrink-0 gap-1.5 border-transparent px-2 text-sm"
                  }
                  title={m.label}
                >
                  <span>{m.emoji}</span>
                  <span className="text-xs font-medium">{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="min-w-0">
            <div className="ui-section-kicker mb-2 flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-2">
                <Tag size={13} /> 标签
              </span>
              <span className="font-normal tabular-nums" role="status">
                {tags.length >= MAX_TAGS ? "已达上限，移除后可添加" : `${tags.length} / ${MAX_TAGS}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="ui-status-accent ui-chip border-[var(--ui-selected-border)] bg-[var(--ui-surface-selected)] text-[var(--ui-accent-text)] hover:bg-[var(--ui-surface-hover)]"
                  title="点击移除标签" aria-label={`移除标签 ${tag}`}
                >
                  #{tag} <X size={12} />
                </button>
              ))}
              <Input
                value={tagInput}
                disabled={tags.length >= MAX_TAGS}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                  if (e.key === "Backspace" && !tagInput && tags.length) {
                    removeTag(tags[tags.length - 1]);
                  }
                }}
                onBlur={() => addTag()}
                placeholder="添加标签"
                aria-label="添加标签"
                className="ui-field h-8 min-w-[120px] flex-1 rounded-lg px-3 py-0 text-xs"
              />
              {quickTags.slice(0, 6).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  disabled={tags.length >= MAX_TAGS}
                  onClick={() => addTag(tag)}
                  className="ui-filter-button h-7 min-h-7 rounded-full px-2.5 text-xs"
                >
                  #{tag}
                </button>
              ))}
            </div>
          </div>
        </div>
        {suggestions.isError && <InlineError message="常用标签暂时无法读取，仍可手动添加。"
          onRetry={() => void suggestions.refetch()} retrying={suggestions.isFetching} />}
        </>}
      </div>

      {!isMobile && !wide && !zen && (
        <div className="today-narrow-tabs" role="group" aria-label="今日记录视图">
          <Button aria-pressed={mobilePane === "edit"} onClick={() => setMobilePane("edit")}>编辑记录</Button>
          <Button aria-pressed={mobilePane === "preview"} onClick={() => setMobilePane("preview")}>阅读预览</Button>
        </div>
      )}
      <div inert={removing} aria-busy={removing} className="today-workspace flex-1 min-h-0" data-pane={mobilePane} data-single={single} data-wide={wide} data-zen={zen}>
        {readingOnly ? previewPane : (
          <ResponsiveSplit workspace="today" single={single} first={editorPane} second={previewPane}/>
        )}
      </div>
      {dialog}
    </div>
  );
}

function TodayMarkdownPreview({
  scroll,
  value,
  live,
  isMobile,
  onWikiLink,
  onRepairContent,
  children,
}: {
  scroll: ReturnType<typeof useReadingScroll>;
  value: string;
  live: boolean;
  isMobile: boolean;
  onWikiLink?: (title: string) => void;
  onRepairContent: (fixedContent: string) => void;
  children: ReactNode;
}) {
  // The editor, draft and save command always see the current value. Only the
  // side-by-side preview of a long document waits for a pause in typing.
  const batch = live && value.length >= 4096;
  const [snapshot, setSnapshot] = useState(batch ? value : null);
  const started = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!batch || snapshot === null || value === snapshot) {
      started.current = null;
      if (batch && snapshot === null) setSnapshot(value);
      if (!batch && snapshot !== null) setSnapshot(null);
      return;
    }
    const now = performance.now();
    started.current ??= now;
    const timer = window.setTimeout(() => {
      started.current = null;
      setSnapshot(value);
    }, Math.min(120, Math.max(0, started.current + 600 - now)));
    return () => window.clearTimeout(timer);
  }, [batch, value, snapshot]);
  const content = useDeferredValue(batch ? snapshot ?? value : value);
  const pending = content !== value;
  return (
    <>
      <div className="today-preview-toolbar" data-updating={pending || undefined}>
        <span className="today-preview-label"><Eye size={16} aria-hidden="true" /> {isMobile ? "正文" : "实时预览"}</span>
        {pending && <span className="today-preview-pending">排版中</span>}
        {ready && <MarkdownOutline surface={scroll.ref} content={content} scrollSurface={!isMobile}/>}
      </div>
      <div ref={scroll.attach} onScroll={scroll.onScroll} className="today-preview-surface ui-editor-surface min-h-0 overflow-y-auto md:flex-1">
        <ReadingSurface className="today-reading-document mx-auto" aria-busy={pending}>
          {content.trim() ? <DeferredMarkdown
            onReady={setReady}
            content={content}
            onWikiLink={onWikiLink}
            onRepairContent={onRepairContent}
            pending={pending}
          /> : children}
        </ReadingSurface>
      </div>
    </>
  );
}
