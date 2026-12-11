import { useMobileLayout } from "../lib/useMobileLayout";
import { SelectField, SelectItem } from "./ui/select";
import { Textarea } from "./ui/reading-surface";
import WeeklyReuse from "./knowledge/WeeklyReuse";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReactNode } from "react";
import MonthPicker from "./workspace/MonthPicker";
import WorkspaceHeader from "./workspace/WorkspaceHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { Button, IconButton } from "./ui/button";
import { InlineError, LoadingState } from "./ui/Feedback";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BarChart3,
  BookMarked,
  Brain,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Coffee,
  FileText,
  Folder,
  HeartPulse,
  LineChart,
  PencilLine,
  Plane,
  ShieldCheck,
  Sparkles,
  Tags,
  Umbrella,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import * as api from "../lib/api";
import type {
  MonthDayStats,
  Review,
  ReviewKind,
  StatsOverview,
  WeekReview,
} from "../lib/api";
import type { Page } from "../App";
import { reviewPreview } from "../lib/reviewContent";
import {
  generateReviewVersion,
  selectLatestReview,
  upsertReviewVersion,
} from "../lib/reviewGeneration";
import type { ReviewGenerationStep } from "../lib/reviewGeneration";
import { loadStatsSnapshot } from "../lib/statsSnapshot";
import { ReviewStatusPill } from "./reviews/ReviewShared";
import DatePickerPopover from "./ui/date-picker";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import "./stats.css";

function ChartTooltip({
  active,
  payload,
  label,
  unit,
  onDateChange,
}: {
  active?: boolean;
  payload?: Array<{ value?: number | string; name?: string; color?: string }>;
  label?: string | number;
  unit: string;
  onDateChange?: (date: string | null) => void;
}) {
  const date = active && typeof label === "string" ? label : null;
  useEffect(() => {
    onDateChange?.(date);
    return () => onDateChange?.(null);
  }, [date, onDateChange]);

  const series = payload?.[0];
  if (!date || !series) return null;
  return (
    <div className="ui-modal-surface stats-tooltip" role="status">
      <time dateTime={date}>{formatDateLabel(date)}</time>
      <div><span>{series.name}</span><strong>{series.value?.toLocaleString()} {unit}</strong></div>
    </div>
  );
}

function StatsChart({
  data,
  dataKey,
  label,
  unit,
  onDateChange,
}: {
  data: Array<{ date: string }>;
  dataKey: "word_count" | "count";
  label: string;
  unit: string;
  onDateChange?: (date: string | null) => void;
}) {
  return (
    <div className="stats-chart">
      <div className="stats-chart-plot">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            title={label}
            accessibilityLayer
            margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--ui-border)" strokeDasharray="3 4" />
            <XAxis dataKey="date" hide />
            <YAxis
              width={34}
              tickCount={4}
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              tick={{ fill: "var(--ui-text-muted)", fontSize: 10 }}
              tickFormatter={(value: number) => chartNumber.format(value)}
            />
            <Tooltip
              content={<ChartTooltip unit={unit} onDateChange={onDateChange} />}
              cursor={{ fill: "var(--ui-surface-selected)", radius: 4 }}
              isAnimationActive={false}
            />
            <Bar
              dataKey={dataKey}
              name={label}
              fill="var(--ui-accent-solid)"
              activeBar={{ fill: "var(--ui-accent-solid)" }}
              radius={[4, 4, 0, 0]}
              maxBarSize={36}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="stats-chart-axis" aria-hidden="true">
        <span>{formatMonthDay(data[0]?.date || "")}</span>
        <span>{formatMonthDay(data.at(-1)?.date || "")}</span>
      </div>
    </div>
  );
}

function formatDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatMonthLabel(year: number, month: number): string {
  return `${year} 年 ${month} 月`;
}

function dateParts(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatDateLabel(value: string): string {
  const parts = dateParts(value);
  return parts ? `${parts.year}年${parts.month}月${parts.day}日` : value;
}

function formatMonthDay(value: string): string {
  const parts = dateParts(value);
  return parts ? `${parts.month}月${parts.day}日` : value;
}

function formatDateRange(from: string, to: string): string {
  const start = dateParts(from);
  const end = dateParts(to);
  if (!start || !end) return `${from} 至 ${to}`;
  if (start.year === end.year && start.month === end.month) {
    return `${start.year}年${start.month}月${start.day}—${end.day}日`;
  }
  if (start.year === end.year) {
    return `${start.year}年${start.month}月${start.day}日—${end.month}月${end.day}日`;
  }
  return `${formatDateLabel(from)}—${formatDateLabel(to)}`;
}

function monthBounds(year: number, month: number) {
  const first = new Date(year, month - 1, 1);
  const next = new Date(year, month, 1);
  const last = new Date(next);
  last.setDate(last.getDate() - 1);
  return {
    first: formatDate(first),
    last: formatDate(last),
    offset: first.getDay(),
    daysInMonth: last.getDate(),
  };
}

function weekBounds(date: string) {
  const anchor = new Date(`${date}T12:00:00`);
  const day = anchor.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const first = new Date(anchor);
  first.setDate(anchor.getDate() + mondayOffset);
  const last = new Date(first);
  last.setDate(first.getDate() + 6);
  return { first: formatDate(first), last: formatDate(last) };
}

function todayDate(): string {
  return formatDate(new Date());
}

function parseMonthParam(value?: string) {
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const chartNumber = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const exemptionReasons = ["休息", "放假", "请假", "生病", "出差", "其他"];
const statsViews = [
  { key: "records", label: "记录概览", icon: CalendarRange },
  { key: "memory", label: "记忆复习", icon: Brain },
  { key: "knowledge", label: "知识整理", icon: BookMarked },
  { key: "generate", label: "生成复盘", icon: Sparkles },
];

const knowledgeQualityOptions: Array<{
  key: api.KnowledgeCardQuality;
  label: string;
  icon: LucideIcon;
}> = [
  {
    key: "missing_source",
    label: "未关联来源",
    icon: FileText,
  },
  {
    key: "missing_project",
    label: "未归入空间",
    icon: Folder,
  },
  {
    key: "missing_tags",
    label: "缺少标签",
    icon: Tags,
  },
  {
    key: "short_content",
    label: "内容过短",
    icon: BookMarked,
  },
];

const STEP_LABELS: Record<Exclude<ReviewGenerationStep, "idle">, string> = {
  collecting: "收集记录",
  requesting: "请求 AI",
  saving: "生成草稿",
};

function chooseCurrentReview(reviews: Review[]): Review | null {
  return selectLatestReview(reviews);
}

export default function StatsPage({
  onEditDate,
  onSearchTerm,
  onNavigate,
  onOpenKnowledgeQuality,
  initialMonth,
  onMonthChange,
}: {
  onEditDate: (date: string) => void;
  onSearchTerm: (term: string) => void;
  onNavigate: (page: Page) => void;
  onOpenKnowledgeQuality: (quality: api.KnowledgeCardQuality) => void;
  initialMonth?: string;
  onMonthChange?: (month: string) => void;
}) {
  const mobile = useMobileLayout();
  const [statsTab, setStatsTab] = useState("records");
  const [chartDate, setChartDate] = useState<string | null>(null);
  const generationHeading = useRef<HTMLElement>(null);
  const focusGeneration = useRef(false);
  const now = new Date();
  const initialMonthParts = parseMonthParam(initialMonth);
  const initialIsCurrentMonth = Boolean(
    initialMonthParts &&
    initialMonthParts.year === now.getFullYear() &&
    initialMonthParts.month === now.getMonth() + 1,
  );
  const [year, setYear] = useState(
    initialMonthParts?.year ?? now.getFullYear(),
  );
  const [month, setMonth] = useState(
    initialMonthParts?.month ?? now.getMonth() + 1,
  );
  const lastInitialMonth = useRef(initialMonth);
  const [overview, setOverview] = useState<StatsOverview | null>(null);
  const [days, setDays] = useState<MonthDayStats[]>([]);
  const [reviewStats, setReviewStats] =
    useState<api.ReviewStatsResponse | null>(null);
  const [heatmap, setHeatmap] = useState<api.DailyReviewCount[]>([]);
  const [heatmapLoaded, setHeatmapLoaded] = useState(false);
  const [weekReview, setWeekReview] = useState<WeekReview | null>(null);
  const [weeklyReviews, setWeeklyReviews] = useState<Review[]>([]);
  const [monthlyReviews, setMonthlyReviews] = useState<Review[]>([]);
  const [reviewWeekDate, setReviewWeekDate] = useState(() =>
    initialMonthParts && !initialIsCurrentMonth
      ? `${initialMonthParts.year}-${String(initialMonthParts.month).padStart(2, "0")}-15`
      : todayDate(),
  );
  const [reviewError, setReviewError] = useState("");
  const [generatingKind, setGeneratingKind] = useState<ReviewKind | null>(null);
  const [generationStep, setGenerationStep] =
    useState<ReviewGenerationStep>("idle");
  const [dayActionTarget, setDayActionTarget] = useState<MonthDayStats | null>(
    null,
  );
  const [exemptionTarget, setExemptionTarget] = useState<MonthDayStats | null>(
    null,
  );
  const [exemptionNote, setExemptionNote] = useState("");
  const [exemptionError, setExemptionError] = useState("");
  const [savingExemption, setSavingExemption] = useState(false);
  const calendarDialogOpener = useRef<HTMLButtonElement | null>(null);
  const pendingExemption = useRef<MonthDayStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reviewStatsError, setReviewStatsError] = useState("");
  const [heatmapError, setHeatmapError] = useState("");
  const loadRevision = useRef(0);
  const generationInFlight = useRef(false);
  const loadedMonthKey = useRef<string | null>(null);
  const loadedWeekDate = useRef<string | null>(null);
  const knowledgeSummaryQuery = useQuery({
    queryKey: api.knowledgeQueryKeys.summary(),
    queryFn: ({ signal }) => api.getKnowledgeSummary("", { signal }),
    staleTime: 30_000,
  });

  const bounds = useMemo(() => monthBounds(year, month), [year, month]);
  const selectedWeekBounds = useMemo(
    () => weekBounds(reviewWeekDate),
    [reviewWeekDate],
  );
  const generationAnchors = useRef({
    weekly: reviewWeekDate,
    monthly: bounds.first,
  });
  generationAnchors.current = { weekly: reviewWeekDate, monthly: bounds.first };
  const selectedMonthKey = `${year}-${String(month).padStart(2, "0")}`;
  const monthDataChanged = loadedMonthKey.current !== selectedMonthKey;
  const weekReady = Boolean(
    weekReview && loadedWeekDate.current === reviewWeekDate,
  );
  const writtenDays = overview?.days_written || 0;
  const exemptedDays = overview?.exempted_days || 0;
  const coveredDays = writtenDays + exemptedDays;
  const completion = bounds.daysInMonth
    ? Math.round((coveredDays / bounds.daysInMonth) * 100)
    : 0;
  const coreLoading =
    (loading && !overview) || (monthDataChanged && Boolean(overview));
  const coreError = !overview && !loading && Boolean(error);
  const today = todayDate();
  const selectedWeeklyReview = chooseCurrentReview(weeklyReviews);
  const selectedMonthlyReview = chooseCurrentReview(monthlyReviews);
  const activeDays = useMemo(
    () => days.filter((day) => day.has_article),
    [days],
  );
  const longestDay = useMemo(
    () =>
      activeDays.reduce<MonthDayStats | null>(
        (best, day) => (!best || day.word_count > best.word_count ? day : best),
        null,
      ),
    [activeDays],
  );
  const moodEntries = Object.entries(overview?.mood_counts || {}).sort(
    (a, b) => b[1] - a[1],
  );
  const knowledgeSummary = knowledgeSummaryQuery.data;
  const missingDays = weekReady ? weekReview?.missing_days || [] : [];
  const hasReviewActivity = reviewStats?.daily.some((day) => day.count > 0) ?? false;
  const hasUpcomingReviews =
    reviewStats?.upcoming.some((day) => day.count > 0) ?? false;
  const hasMemoryReviewData = Boolean(
    reviewStats &&
      (reviewStats.total_reviews > 0 ||
        reviewStats.streak_days > 0 ||
        reviewStats.reviewed_today > 0 ||
        hasReviewActivity ||
        hasUpcomingReviews),
  );
  const calendarCells = useMemo(() => {
    const leading = Array.from({ length: bounds.offset }, () => null);
    const totalCells = Math.ceil((leading.length + days.length) / 7) * 7;
    const trailingCount = totalCells - leading.length - days.length;
    return [
      ...leading,
      ...days,
      ...Array.from({ length: trailingCount }, () => null),
    ];
  }, [bounds.offset, days]);

  const loadStats = useCallback(
    async (showLoading = true) => {
      const revision = ++loadRevision.current;
      const monthKey = `${year}-${String(month).padStart(2, "0")}`;
      const monthChanged = loadedMonthKey.current !== monthKey;
      const weekChanged = loadedWeekDate.current !== reviewWeekDate;
      if (showLoading) setLoading(true);
      setError("");
      setReviewError("");
      if (showLoading && monthChanged) {
        setOverview(null);
        setDays([]);
        setMonthlyReviews([]);
      }
      if (showLoading && weekChanged) {
        setWeekReview(null);
        setWeeklyReviews([]);
      }
      try {
        const snapshot = await loadStatsSnapshot(api, {
          year,
          month,
          monthFrom: bounds.first,
          monthTo: bounds.last,
          weekDate: reviewWeekDate,
          weekFrom: selectedWeekBounds.first,
          weekTo: selectedWeekBounds.last,
        });
        if (revision !== loadRevision.current) return;
        setOverview(snapshot.overview);
        setDays(snapshot.days);
        setWeekReview(snapshot.week);
        setWeeklyReviews(snapshot.weeklyReviews);
        setMonthlyReviews(snapshot.monthlyReviews);
        loadedMonthKey.current = monthKey;
        loadedWeekDate.current = reviewWeekDate;

        if (snapshot.reviewError) {
          const reviewLoadError = snapshot.reviewError;
          if (
            reviewLoadError instanceof api.ApiError &&
            reviewLoadError.status === 404
          ) {
            setReviewError(
              "AI 复盘接口不存在：服务端可能还在运行旧版本。基础统计仍可使用，请更新并重启服务端。",
            );
          } else {
            setReviewError(api.getErrorMessage(reviewLoadError));
          }
        }
      } catch (e: any) {
        if (revision !== loadRevision.current) return;
        setError(api.getErrorMessage(e) || "加载统计失败");
      } finally {
        if (showLoading && revision === loadRevision.current) setLoading(false);
      }
    },
    [
      bounds.first,
      bounds.last,
      selectedWeekBounds.first,
      selectedWeekBounds.last,
      year,
      month,
      reviewWeekDate,
    ],
  );

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (initialMonth === lastInitialMonth.current) return;
    lastInitialMonth.current = initialMonth;
    const next = parseMonthParam(initialMonth);
    if (!next) return;
    if (next.year === year && next.month === month) return;
    setYear(next.year);
    setMonth(next.month);
    setReviewWeekDate(`${next.year}-${String(next.month).padStart(2, "0")}-15`);
  }, [initialMonth, month, year]);

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
    setReviewWeekDate(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-15`,
    );
    onMonthChange?.(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
    );
  };

  const goCurrentMonth = () => {
    setYear(now.getFullYear());
    setMonth(now.getMonth() + 1);
    setReviewWeekDate(today);
    onMonthChange?.(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
    );
  };

  const openExemptionMenu = (day: MonthDayStats, origin: HTMLButtonElement | null) => {
    calendarDialogOpener.current = origin;
    setExemptionTarget(day);
    setExemptionNote(day.exemption?.note || "");
    setExemptionError("");
  };

  const openDayActions = (day: MonthDayStats, origin: HTMLButtonElement) => {
    calendarDialogOpener.current = origin;
    setDayActionTarget(day);
  };

  const restoreCalendarFocus = (event: Event) => {
    const trigger = calendarDialogOpener.current;
    calendarDialogOpener.current = null;
    if (trigger?.isConnected && trigger.getClientRects().length) {
      event.preventDefault();
      trigger.focus({ preventScroll: true });
    }
  };

  const openGeneration = () => {
    focusGeneration.current = true;
    setStatsTab("generate");
  };

  useEffect(() => {
    if (statsTab === "generate" && focusGeneration.current) {
      focusGeneration.current = false;
      generationHeading.current?.focus();
    }
  }, [statsTab]);

  const saveExemption = async (reason: string) => {
    if (!exemptionTarget) return;
    setSavingExemption(true);
    setExemptionError("");
    try {
      await api.setDayExemption(exemptionTarget.date, {
        reason,
        note: exemptionNote.trim(),
      });
      toast.success(`${exemptionTarget.date} 已设置为「${reason}」`);
      setExemptionTarget(null);
      await loadStats(false);
    } catch (e: any) {
      const message = e.message || "保存日期状态失败";
      setExemptionError(message);
      toast.error(message);
    } finally {
      setSavingExemption(false);
    }
  };

  const clearExemption = async () => {
    if (!exemptionTarget) return;
    setSavingExemption(true);
    setExemptionError("");
    try {
      await api.deleteDayExemption(exemptionTarget.date);
      toast.success(`${exemptionTarget.date} 已恢复为普通日期`);
      setExemptionTarget(null);
      await loadStats(false);
    } catch (e: any) {
      const message = e.message || "清除日期状态失败";
      setExemptionError(message);
      toast.error(message);
    } finally {
      setSavingExemption(false);
    }
  };

  const openMissingExemption = (date: string, origin: HTMLButtonElement) => {
    openExemptionMenu({
      date,
      has_article: false,
      word_count: 0,
      mood: "",
      title: "",
      id: null,
      exemption: null,
    }, origin);
  };

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 统计快照一次读取统计和热力图；旧服务端或请求失败时保留原有独立降级路径。
  const loadMemoryStats = useCallback(() => {
    setReviewStatsError("");
    setHeatmapError("");
    const loadLegacy = () => {
      api
        .getReviewStats()
        .then((stats) => {
          if (mountedRef.current) setReviewStats(stats);
        })
        .catch((e) => {
          if (!mountedRef.current) return;
          setReviewStats(null);
          setReviewStatsError(api.getErrorMessage(e) || "复习统计暂时不可用");
        });
      api
        .getReviewHeatmap(365)
        .then((data) => {
          if (!mountedRef.current) return;
          setHeatmap(data);
          setHeatmapLoaded(true);
        })
        .catch((e) => {
          if (!mountedRef.current) return;
          setHeatmap([]);
          setHeatmapLoaded(true);
          setHeatmapError(api.getErrorMessage(e) || "复习热力图暂时不可用");
        });
    };
    api
      .getReviewStatsSnapshot(365)
      .then(({ stats, heatmap: data }) => {
        if (!mountedRef.current) return;
        setReviewStats(stats);
        setHeatmap(data);
        setHeatmapLoaded(true);
      })
      .catch(() => {
        if (mountedRef.current) loadLegacy();
      });
  }, []);

  useEffect(loadMemoryStats, [loadMemoryStats]);

  const generateAiReview = async (kind: ReviewKind) => {
    if (!mountedRef.current || generationInFlight.current) return;
    generationInFlight.current = true;
    const anchorDate = kind === "weekly" ? reviewWeekDate : bounds.first;
    setGeneratingKind(kind);
    setReviewError("");
    try {
      const generated = await generateReviewVersion(
        api,
        { kind, date: anchorDate },
        () =>
          mountedRef.current && generationAnchors.current[kind] === anchorDate,
        setGenerationStep,
      );
      if (!generated) return;
      if (kind === "weekly") {
        setWeeklyReviews((reviews) => upsertReviewVersion(reviews, generated));
      } else {
        setMonthlyReviews((reviews) => upsertReviewVersion(reviews, generated));
      }
    } catch (e) {
      const message = api.getErrorMessage(e);
      setReviewError(message);
      toast.error(message);
    } finally {
      generationInFlight.current = false;
      if (mountedRef.current) {
        setGeneratingKind(null);
        setGenerationStep("idle");
      }
    }
  };

  return (
    <div className="ft-page ft-stats">
      <WorkspaceHeader
        icon={BarChart3}
        title="统计"
        actionsLabel="月份"
        actions={
          <div className="stats-month-controls">
            <IconButton variant="ghost" label="上个月" onClick={() => shiftMonth(-1)}>
              <ChevronLeft size={18} />
            </IconButton>
            <MonthPicker
              year={year}
              month={month}
              onChange={(nextYear, nextMonth) =>
                shiftMonth((nextYear - year) * 12 + nextMonth - month)
              }
            />
            <IconButton variant="ghost" label="下个月" onClick={() => shiftMonth(1)}>
              <ChevronRight size={18} />
            </IconButton>
            <Button onClick={goCurrentMonth}>本月</Button>
          </div>
        }
      />
      <Tabs value={statsTab} onValueChange={setStatsTab}>
        <div className="stats-toolbar">
          {mobile ? (
            <>
              <SelectField aria-label="统计分类" value={statsTab} onValueChange={setStatsTab}>
                {statsViews.map(({ key, label }) => (
                  <SelectItem key={key} value={key}>{label}</SelectItem>
                ))}
              </SelectField>
              <time dateTime={selectedMonthKey}>{formatMonthLabel(year, month)}</time>
            </>
          ) : (
            <TabsList aria-label="统计分类">
              {statsViews.map(({ key, label, icon: Icon }) => (
                <TabsTrigger key={key} value={key}>
                  <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          )}
        </div>
        <TabsContent
          key={statsTab}
          value={statsTab}
          className="stats-view"
          {...(mobile ? {
            role: "region",
            "aria-label": statsViews.find(({ key }) => key === statsTab)?.label,
            "aria-labelledby": undefined,
          } : {})}
        >
          {coreLoading ? (
            <StatsLoadingState monthLabel={formatMonthLabel(year, month)} />
          ) : coreError ? (
            <StatsErrorState
              message={error}
              onRetry={() => loadStats()}
              onOpenSettings={() => onNavigate("settings")}
            />
          ) : (
            <>
              {error && (
                <InlineError message={`当前显示上次读取的统计。${error}`} onRetry={() => loadStats()} />
              )}
              {statsTab === "records" && (
                <div className="stats-records stats-grid">
                  <section className="stats-panel stats-hero stats-coverage" aria-labelledby="stats-coverage-title">
                    <header className="stats-heading">
                      <h2 id="stats-coverage-title">记录覆盖率</h2>
                      <CalendarRange size={19} strokeWidth={1.75} aria-hidden="true" />
                    </header>
                    <div className="stats-hero-value">
                      <strong>{completion}<small>%</small></strong>
                      <span>{coveredDays} / {bounds.daysInMonth} 天</span>
                    </div>
                    <div className="stats-meter" aria-hidden="true">
                      <i style={{ width: `${writtenDays / bounds.daysInMonth * 100}%` }} />
                      <i style={{ width: `${exemptedDays / bounds.daysInMonth * 100}%` }} />
                    </div>
                    <div className="stats-coverage-legend">
                      <Metric label="有记录" value={writtenDays} unit="天" />
                      <Metric label="已设日期状态" value={exemptedDays} unit="天" />
                    </div>
                    <div className="stats-metric-strip">
                      <Metric label="累计字数" value={overview?.total_words || 0} unit="字" />
                      <Metric
                        label="连续覆盖"
                        value={overview?.current_streak || 0}
                        unit="天"
                        note={overview?.streak_exempted_days ? `含 ${overview.streak_exempted_days} 天日期状态` : undefined}
                      />
                    </div>
                  </section>

                  <section className="stats-panel stats-calendar" aria-labelledby="stats-calendar-title">
                    <header className="stats-heading">
                      <h2 id="stats-calendar-title">记录月历</h2>
                      <span className="stats-caption">{formatMonthLabel(year, month)}</span>
                    </header>
                    <div className="stats-calendar-weekdays" aria-hidden="true">
                      {weekdays.map((day) => <span key={day}>{day}</span>)}
                    </div>
                    <div className="stats-calendar-grid" data-calendar-grid="month">
                      {calendarCells.map((day, index) =>
                        day ? (
                          <CalendarDay
                            key={day.date}
                            day={day}
                            isToday={day.date === today}
                            highlighted={day.date === chartDate}
                            mobile={mobile}
                            onEditDate={onEditDate}
                            onOpenDayActions={openDayActions}
                            onManageExemption={openExemptionMenu}
                          />
                        ) : (
                          <div key={index} data-calendar-cell="blank" />
                        ),
                      )}
                    </div>
                    <footer className="stats-calendar-legend">
                      <span><i data-kind="record" />有记录</span>
                      <span><ShieldCheck size={13} aria-hidden="true" />已设日期状态</span>
                      <span><i />未记录</span>
                    </footer>
                    {moodEntries.length > 0 && (
                      <div className="stats-moods">
                        <span>心情记录</span>
                        <ul>
                          {moodEntries.map(([mood, count]) => (
                            <li key={mood}>{mood}<b>{count}</b></li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>

                  <section className="stats-panel stats-daily" aria-labelledby="stats-daily-title">
                    <header className="stats-heading">
                      <h2 id="stats-daily-title">每日字数</h2>
                      {longestDay && (
                        <span className="stats-caption">
                          峰值 · {formatMonthDay(longestDay.date)} · {longestDay.word_count.toLocaleString()} 字
                        </span>
                      )}
                    </header>
                    {longestDay ? (
                      <StatsChart
                        data={days}
                        dataKey="word_count"
                        label="每日字数"
                        unit="字"
                        onDateChange={setChartDate}
                      />
                    ) : (
                      <p className="stats-empty">这个月还没有今日记录。</p>
                    )}
                    {longestDay && (
                      <div className="stats-average">
                        <span>有记录日平均</span>
                        <strong>{Math.round(overview?.avg_words || 0).toLocaleString()} 字</strong>
                      </div>
                    )}
                  </section>

                  <section className="stats-panel stats-review-entry" aria-labelledby="stats-review-entry-title">
                    <h2 id="stats-review-entry-title"><Sparkles size={17} strokeWidth={1.75} aria-hidden="true" />周期回顾</h2>
                    <div className="stats-actions">
                      <Button variant="primary" onClick={openGeneration}>
                        生成周期复盘 <ChevronRight size={16} aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" onClick={() => onNavigate("reviews")}>复盘库</Button>
                    </div>
                  </section>
                </div>
              )}

              {statsTab === "memory" && (
                <>
                  {reviewStatsError ? (
                    <InlineError message={reviewStatsError} onRetry={loadMemoryStats} />
                  ) : !reviewStats ? (
                    <LoadingState label="正在读取复习统计…" rows={2} />
                  ) : (
                    <div className="stats-memory stats-grid">
                      <section className="stats-panel stats-hero stats-due" aria-labelledby="stats-due-title">
                        <header className="stats-heading">
                          <h2 id="stats-due-title">当前待复习</h2>
                          <Brain size={19} strokeWidth={1.75} aria-hidden="true" />
                        </header>
                        <div className="stats-hero-value">
                          <strong>{reviewStats.due.toLocaleString()}<small>题</small></strong>
                          <Button variant="primary" onClick={() => onNavigate("review")}>
                            前往复习 <ChevronRight size={16} aria-hidden="true" />
                          </Button>
                        </div>
                        <div className="stats-metric-strip">
                          <Metric label="今日评分" value={reviewStats.reviewed_today} unit="次" />
                          <Metric label="连续复习" value={reviewStats.streak_days} unit="天" />
                          <Metric label="累计评分" value={reviewStats.total_reviews} unit="次" />
                        </div>
                      </section>

                      <section className="stats-panel stats-activity" aria-labelledby="stats-activity-title">
                        <h2 id="stats-activity-title">近 30 天复习</h2>
                        {hasReviewActivity ? (
                          <StatsChart data={reviewStats.daily} dataKey="count" label="评分次数" unit="次" />
                        ) : (
                          <p className="stats-empty">
                            {hasMemoryReviewData ? "近 30 天暂无记忆复习。" : "开始复习后即可查看趋势。"}
                          </p>
                        )}
                      </section>

                      <section className="stats-panel stats-upcoming" aria-labelledby="stats-upcoming-title">
                        <h2 id="stats-upcoming-title">接下来 7 天</h2>
                        {hasUpcomingReviews ? (
                          <ul>
                            {reviewStats.upcoming.map((day) => (
                              <li key={day.date}>
                                <time dateTime={day.date} title={formatDateLabel(day.date)}>
                                  {formatMonthDay(day.date).replace("月", "/").replace("日", "")}
                                </time>
                                <strong>{day.count}<small>题</small></strong>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="stats-empty">未来 7 天暂无待复习题。</p>
                        )}
                      </section>

                      <details className="stats-panel stats-disclosure stats-heatmap">
                        <summary>
                          <CalendarRange size={16} aria-hidden="true" />
                          一年复习热力图
                          <ChevronRight size={16} aria-hidden="true" />
                        </summary>
                        {heatmapError ? (
                          <InlineError message={heatmapError} onRetry={loadMemoryStats} />
                        ) : !heatmapLoaded ? (
                          <p className="stats-empty" role="status">正在读取年度热力图…</p>
                        ) : !heatmap.some((day) => day.count > 0) ? (
                          <p className="stats-empty">首次记忆复习后开始记录。</p>
                        ) : (
                          <div className="stats-heatmap-scroll" role="region" aria-label="每日复习次数" tabIndex={0}>
                            <div className="stats-heatmap-cells" role="list">
                              {heatmap.map((day) => (
                                <span
                                  key={day.date}
                                  role="listitem"
                                  aria-label={`${formatDateLabel(day.date)}，${day.count} 次`}
                                  title={`${formatDateLabel(day.date)} · ${day.count} 次`}
                                  style={day.count ? {
                                    background: `color-mix(in srgb, var(--ui-accent-solid) ${Math.min(100, 25 + day.count * 12)}%, var(--ui-surface-inset))`,
                                  } : undefined}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </details>
                    </div>
                  )}
                </>
              )}

              {statsTab === "knowledge" && (
                <div className="stats-knowledge stats-grid">
                  <section className="stats-panel stats-hero stats-library" aria-labelledby="stats-library-title">
                    <header className="stats-heading">
                      <h2 id="stats-library-title">知识条目</h2>
                      <BookMarked size={19} strokeWidth={1.75} aria-hidden="true" />
                    </header>
                    <div className="stats-hero-value">
                      {knowledgeSummary && <strong>{knowledgeSummary.total.toLocaleString()}<small>条</small></strong>}
                      <Button variant="primary" onClick={() => onNavigate("knowledge")}>
                        打开知识库 <ChevronRight size={16} aria-hidden="true" />
                      </Button>
                    </div>
                    {knowledgeSummaryQuery.isError && (
                      <InlineError
                        message={knowledgeSummary ? "当前显示上次读取的知识统计。" : "知识统计读取失败。"}
                        onRetry={() => knowledgeSummaryQuery.refetch()}
                      />
                    )}
                    {knowledgeSummary ? (
                      <div className="stats-metric-strip">
                        <Metric label="待确认" value={knowledgeSummary.draft} />
                        <Metric label="已沉淀" value={knowledgeSummary.confirmed} />
                        <Metric label="已过时" value={knowledgeSummary.outdated} />
                      </div>
                    ) : knowledgeSummaryQuery.isPending ? (
                      <LoadingState label="正在读取知识统计…" rows={1} />
                    ) : null}
                  </section>
                  {knowledgeSummary && (
                    <section className="stats-panel stats-quality" aria-labelledby="stats-quality-title">
                      <header className="stats-heading">
                        <h2 id="stats-quality-title">按需完善</h2>
                        <span className="stats-caption">以下条件可能重叠</span>
                      </header>
                      <div className="stats-quality-list">
                        {knowledgeQualityOptions.map(({ key, label, icon: Icon }) => (
                          <Button key={key} variant="ghost" onClick={() => onOpenKnowledgeQuality(key)}>
                            <Icon size={17} strokeWidth={1.75} aria-hidden="true" />
                            <span>{label}{key === "missing_source" ? "（来源可选）" : ""}</span>
                            <strong>{knowledgeSummary[key].toLocaleString()}</strong>
                            <ChevronRight size={16} aria-hidden="true" />
                          </Button>
                        ))}
                      </div>
                    </section>
                  )}
                  <WeeklyReuse />
                </div>
              )}

              {statsTab === "generate" && (
                <>
                  <header className="stats-heading stats-generation-heading" tabIndex={-1} ref={generationHeading}>
                    <div>
                      <h2>周期回顾</h2>
                      <p>根据所选周期生成独立草稿，保留原始记录。</p>
                    </div>
                    <Button onClick={() => onNavigate("reviews")}>
                      复盘库 <ChevronRight size={16} aria-hidden="true" />
                    </Button>
                  </header>
                  <InlineError message={reviewError} />
                  <div className="stats-generation stats-grid">
                    <ReviewPanel
                      title="周复盘"
                      kind="weekly"
                      periodLabel={formatDateRange(selectedWeekBounds.first, selectedWeekBounds.last)}
                      periodControls={
                        <DatePickerPopover
                          className="stats-week-picker"
                          value={reviewWeekDate}
                          onChange={setReviewWeekDate}
                          label="选择一周"
                        />
                      }
                      sourceSummary={weekReady && weekReview
                        ? `${weekReview.days_written} 天记录 · ${weekReview.total_words.toLocaleString()} 字`
                        : reviewError ? "本周记录暂不可用" : "正在读取本周记录…"}
                      reviews={weeklyReviews}
                      selectedReview={selectedWeeklyReview}
                      generating={generatingKind === "weekly"}
                      generationDisabled={generatingKind !== null || !weekReady}
                      generationStep={generationStep}
                      onGenerate={() => generateAiReview("weekly")}
                    />
                    <ReviewPanel
                      title="月复盘"
                      kind="monthly"
                      periodLabel={formatMonthLabel(year, month)}
                      sourceSummary="优先使用已确认的周复盘，并补充未覆盖的记录。"
                      reviews={monthlyReviews}
                      selectedReview={selectedMonthlyReview}
                      generating={generatingKind === "monthly"}
                      generationDisabled={generatingKind !== null}
                      generationStep={generationStep}
                      onGenerate={() => generateAiReview("monthly")}
                    />
                    {weekReady && weekReview && (missingDays.length > 0 || weekReview.top_terms.length > 0) && (
                      <div className="stats-panel stats-week-details">
                        {missingDays.length > 0 && (
                          <details className="stats-disclosure stats-missing-days">
                            <summary>本周未记录 · {missingDays.length} 天<ChevronRight size={16} aria-hidden="true" /></summary>
                            <ul>
                              {missingDays.map((date) => (
                                <li key={date}>
                                  <time dateTime={date}>{formatDateLabel(date)}</time>
                                  <Button variant="ghost" onClick={() => onEditDate(date)}>补写</Button>
                                  <Button variant="ghost" onClick={(event) => openMissingExemption(date, event.currentTarget)}>
                                    日期状态
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        {weekReview.top_terms.length > 0 && (
                          <div className="stats-week-terms">
                            <h3>本周关键词</h3>
                            <div>
                              {weekReview.top_terms.slice(0, 10).map((item) => (
                                <Button key={item.term} onClick={() => onSearchTerm(item.term)}>
                                  {item.term}<small>{item.count}</small>
                                </Button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </TabsContent>
      </Tabs>
      <Dialog.Root
        open={!!dayActionTarget}
        onOpenChange={(open) => {
          if (!open) setDayActionTarget(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
          {dayActionTarget && (
            <Dialog.Content
              className="ui-modal-surface stats-dialog stats-day-sheet"
              onCloseAutoFocus={(event) => {
                const target = pendingExemption.current;
                pendingExemption.current = null;
                if (target) {
                  event.preventDefault();
                  openExemptionMenu(target, calendarDialogOpener.current);
                } else {
                  restoreCalendarFocus(event);
                }
              }}
            >
              <div
                className="ui-sheet-grabber mx-auto mb-3 h-1 w-10 rounded-full"
                aria-hidden="true"
              />
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <Dialog.Title className="text-base font-semibold text-[var(--ui-text)]">
                    日期操作
                  </Dialog.Title>
                  <Dialog.Description className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">
                    {formatDateLabel(dayActionTarget.date)}
                  </Dialog.Description>
                </div>
                <Dialog.Close asChild>
                  <IconButton variant="ghost" label="关闭日期操作">
                    <X size={18} aria-hidden="true" />
                  </IconButton>
                </Dialog.Close>
              </div>
              <div className="grid gap-2">
                <Button
                  onClick={() => {
                    const target = dayActionTarget;
                    calendarDialogOpener.current = null;
                    setDayActionTarget(null);
                    onEditDate(target.date);
                  }}
                  className="justify-start"
                >
                  <PencilLine
                    size={17}
                    className="text-[var(--ui-accent-text)]"
                  />
                  {dayActionTarget.has_article ? "编辑记录" : "补写记录"}
                </Button>
                {!dayActionTarget.has_article && (
                  <Button
                    onClick={() => {
                      pendingExemption.current = dayActionTarget;
                      setDayActionTarget(null);
                    }}
                    className="justify-start"
                  >
                    <ShieldCheck
                      size={17}
                      className="text-[var(--ui-warning-text)]"
                    />
                    {dayActionTarget.exemption ? "编辑日期状态" : "设置日期状态"}
                  </Button>
                )}
              </div>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={!!exemptionTarget}
        onOpenChange={(open) => {
          if (!open && !savingExemption) setExemptionTarget(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="ui-overlay fixed inset-0 z-50 data-[state=open]:animate-fade-in" />
          {exemptionTarget && (
            <Dialog.Content
              className="ui-modal-surface stats-dialog"
              onCloseAutoFocus={restoreCalendarFocus}
            >
              <div className="mb-3">
                <Dialog.Title className="text-base font-semibold text-[var(--ui-text)]">
                  日期状态
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-sm text-[var(--ui-text-muted)]">
                  {formatDateLabel(exemptionTarget.date)} · 设置状态后计入连续覆盖。
                </Dialog.Description>
              </div>
              <label
                htmlFor="exemption-note"
                className="mb-1.5 block text-xs font-medium text-[var(--ui-text-muted)]"
              >
                状态备注{" "}
                <span className="font-normal text-[var(--ui-text-subtle)]">
                  （可选）
                </span>
              </label>
              <Textarea
                id="exemption-note"
                value={exemptionNote}
                onChange={(e) => setExemptionNote(e.target.value)}
                rows={2}
                placeholder="补充原因或安排"
                className="ui-textarea mb-3"
              />
              <div
                className="grid grid-cols-2 gap-2"
                role="group"
                aria-label="日期状态选项"
              >
                {exemptionReasons.map((reason) => {
                  const tone = getExemptionTone(reason);
                  const ReasonIcon = getExemptionIcon(reason);
                  const selected = exemptionTarget.exemption?.reason === reason;
                  return (
                    <Button
                      key={reason}
                      disabled={savingExemption}
                      onClick={() => saveExemption(reason)}
                      aria-pressed={selected}
                      className={`stats-reason ${selected ? tone.solid : tone.option}`}
                    >
                      <ReasonIcon size={15} />
                      {reason}
                    </Button>
                  );
                })}
              </div>
              {exemptionError && (
                <p role="alert" className="ui-alert-bad mt-3 text-xs">
                  {exemptionError}
                </p>
              )}
              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Dialog.Close asChild>
                  <Button disabled={savingExemption}>取消</Button>
                </Dialog.Close>
                {exemptionTarget.exemption && (
                  <Button
                    variant="danger"
                    onClick={clearExemption}
                    disabled={savingExemption}
                  >
                    清除原因
                  </Button>
                )}
              </div>
            </Dialog.Content>
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}


function StatsLoadingState({ monthLabel }: { monthLabel: string }) {
  return (
    <div role="status" aria-live="polite">
      <p className="stats-caption">正在读取 {monthLabel} 的统计…</p>
      <div className="stats-loading-grid stats-grid" aria-hidden="true">
        <div className="stats-panel">
          <span className="ui-skeleton h-4 w-24 rounded-full" />
          <span className="ui-skeleton h-12 w-32 rounded-lg" />
          <span className="ui-skeleton h-2 w-full rounded-full" />
        </div>
        <div className="stats-panel">
          <span className="ui-skeleton h-4 w-24 rounded-full" />
          <div className="stats-skeleton-calendar">
            {Array.from({ length: 28 }, (_, index) => (
              <span key={index} className="ui-skeleton rounded-md" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatsErrorState({
  message,
  onRetry,
  onOpenSettings,
}: {
  message: string;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div
      className="ui-alert-bad flex flex-col gap-4 rounded-2xl p-4 sm:p-5"
      role="alert"
      aria-live="assertive"
    >
      <div className="flex items-start gap-3">
        <span
          className="ui-status-danger flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          aria-hidden="true"
        >
          <CircleHelp size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--ui-text)]">
            统计暂时无法加载
          </h2>
          <p className="mt-1 text-xs leading-5 text-[var(--ui-text-muted)]">
            {message || "请检查连接设置后重试。"}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onRetry}
          className="ui-button-primary min-h-11 px-4 text-sm sm:min-h-10"
        >
          重试
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="ui-button-secondary min-h-11 px-4 text-sm sm:min-h-10"
        >
          打开连接设置
        </button>
      </div>
    </div>
  );
}

function CalendarDay({
  day,
  isToday,
  highlighted,
  mobile,
  onEditDate,
  onOpenDayActions,
  onManageExemption,
}: {
  day: MonthDayStats;
  isToday: boolean;
  highlighted: boolean;
  mobile: boolean;
  onEditDate: (date: string) => void;
  onOpenDayActions: (day: MonthDayStats, origin: HTMLButtonElement) => void;
  onManageExemption: (day: MonthDayStats, origin: HTMLButtonElement | null) => void;
}) {
  const dayButton = useRef<HTMLButtonElement>(null);
  const label = formatDateLabel(day.date);
  const exemption = !day.has_article ? day.exemption : null;
  const tone = getExemptionTone(exemption?.reason);
  const StatusIcon = getExemptionIcon(exemption?.reason);
  const status = day.has_article
    ? `已记录，${day.word_count.toLocaleString()} 字${day.title ? `，${day.title}` : ""}${day.mood ? `，${day.mood}` : ""}`
    : exemption ? exemption.reason : "未记录";
  const action = mobile ? "打开日期操作"
    : day.has_article ? "编辑记录"
    : exemption ? `编辑${exemption.reason}状态` : "补写记录";

  return (
    <div
      className={`stats-day ${exemption ? tone.option : ""}`}
      data-calendar-cell="day"
      data-date={day.date}
      data-written={day.has_article || undefined}
      data-exempt={Boolean(exemption) || undefined}
      data-today={isToday || undefined}
      data-highlighted={highlighted || undefined}
      onContextMenu={day.has_article ? undefined : (event) => {
        event.preventDefault();
        onManageExemption(day, dayButton.current);
      }}
    >
      <button
        ref={dayButton}
        type="button"
        className="stats-day-main"
        aria-current={isToday ? "date" : undefined}
        aria-label={`${label}，${action}，${status}`}
        title={`${label} · ${status}`}
        onClick={(event) => {
          if (mobile) onOpenDayActions(day, event.currentTarget);
          else if (exemption) onManageExemption(day, event.currentTarget);
          else onEditDate(day.date);
        }}
      >
        <span className="stats-day-number" aria-hidden="true">{Number(day.date.slice(-2))}</span>
        {day.has_article && (
          <>
            <FileText className="stats-day-icon" size={14} strokeWidth={1.75} aria-hidden="true" />
            <span className="stats-day-meta" aria-hidden="true">
              <span>{day.word_count.toLocaleString()} 字</span>
              {day.mood && <span>{day.mood}</span>}
            </span>
          </>
        )}
        {exemption && (
          <span className="stats-day-exemption" aria-hidden="true">
            <StatusIcon size={13} strokeWidth={1.75} />{exemption.reason}
          </span>
        )}
      </button>
      {!day.has_article && !mobile && (
        <IconButton
          className="stats-day-action"
          variant="ghost"
          label={`${label} ${exemption ? "编辑" : "设置"}日期状态`}
          onClick={(event) => onManageExemption(day, event.currentTarget)}
        >
          <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}

function getExemptionTone(reason?: string) {
  if (reason === "休息" || reason === "放假") {
    return { option: "ui-status-success", solid: "ui-status-success-solid" };
  }
  if (reason === "生病") {
    return { option: "ui-status-danger", solid: "ui-status-danger-solid" };
  }
  if (reason === "出差") {
    return { option: "ui-status-info", solid: "ui-status-info-solid" };
  }
  return { option: "ui-status-warning", solid: "ui-status-warning-solid" };
}

function getExemptionIcon(reason?: string): LucideIcon {
  if (reason === "休息" || reason === "放假") return Coffee;
  if (reason === "生病") return HeartPulse;
  if (reason === "出差") return Plane;
  if (reason === "请假") return Umbrella;
  return CircleHelp;
}

function ReviewPanel({
  title,
  kind,
  periodLabel,
  periodControls,
  sourceSummary,
  reviews,
  selectedReview,
  generating,
  generationDisabled,
  generationStep,
  onGenerate,
}: {
  title: string;
  kind: ReviewKind;
  periodLabel: string;
  periodControls?: ReactNode;
  sourceSummary: string;
  reviews: Review[];
  selectedReview: Review | null;
  generating: boolean;
  generationDisabled: boolean;
  generationStep: ReviewGenerationStep;
  onGenerate: () => void;
}) {
  const Icon = kind === "weekly" ? CalendarRange : LineChart;
  return (
    <section className="stats-panel stats-review-panel" data-kind={kind} aria-labelledby={`stats-${kind}-title`}>
      <header className="stats-heading">
        <h3 id={`stats-${kind}-title`}><Icon size={18} strokeWidth={1.75} aria-hidden="true" />{title}</h3>
        {periodControls}
      </header>
      <div className="stats-period">
        <strong>{periodLabel}</strong>
        <p>{sourceSummary}</p>
      </div>
      <div className="stats-review-preview">
        {selectedReview ? (
          <>
            <div className="stats-heading">
              <h4>{selectedReview.title}</h4>
              <ReviewStatusPill status={selectedReview.status} />
            </div>
            <span className="stats-caption">当前版本 v{selectedReview.version} · 共 {reviews.length} 版</span>
            <p>{reviewPreview(selectedReview.kind, selectedReview.title, selectedReview.content, 360)}</p>
          </>
        ) : (
          <p className="stats-empty">{reviews.length ? "历史版本可在复盘库查看。" : "这个周期还没有 AI 复盘。"}</p>
        )}
      </div>
      <div className="stats-actions">
        <Button variant="primary" loading={generating} disabled={generationDisabled} onClick={onGenerate}>
          {!generating && <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />}
          {generating ? "生成中…" : kind === "weekly" ? "AI 周复盘" : "AI 月复盘"}
        </Button>
        {generating && (
          <div className="stats-generation-progress" role="status">
            <span>{generationStep === "idle" ? "准备生成" : STEP_LABELS[generationStep]}</span>
            <div className="stats-meter" aria-hidden="true">
              <i style={{ width: generationStep === "saving" ? "100%" : generationStep === "requesting" ? "66%" : "33%" }} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Metric({ label, value, unit, note }: { label: string; value: number; unit?: string; note?: string }) {
  return (
    <div className="stats-metric">
      <span>{label}</span>
      <strong>{value.toLocaleString()}{unit && <small>{unit}</small>}</strong>
      {note && <p>{note}</p>}
    </div>
  );
}
