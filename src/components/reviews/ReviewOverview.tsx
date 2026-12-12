import { useState, type Ref } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight, ArrowUpRight, BookOpen, Braces, Check, ChevronDown, ChevronRight,
  CircleHelp, Columns2, Flame, Lightbulb, TextCursorInput,
} from "lucide-react";
import type { DailyReviewCount, DueReviewStats, ReviewCard, ReviewItemType, ReviewStatsResponse } from "../../lib/api";
import { knowledgeExcerpt } from "../../lib/knowledgePresentation";
import { Button } from "../ui/button";
import { InlineError, LoadingState } from "../ui/Feedback";

type ReviewOverviewProps = {
  stats: DueReviewStats | null;
  reviewStats?: ReviewStatsResponse;
  statsLoading: boolean;
  loading: boolean;
  error: string;
  batchRemaining: number;
  cards: ReviewCard[];
  paused: boolean;
  startRef: Ref<HTMLButtonElement>;
  completionRef: Ref<HTMLHeadingElement>;
  onRefresh: () => void;
  onRetryStats: () => void;
  onStart: (first: ReviewCard) => void;
  onContinue: () => void;
};

export const reviewItemTypeLabels: Record<ReviewItemType, string> = {
  basic: "基础问答", cloze: "填空", code: "代码题", compare: "对比题", scenario: "场景题",
};
const typeIcons = { basic: CircleHelp, cloze: TextCursorInput, code: Braces, compare: Columns2, scenario: Lightbulb };
const shortDate = (date: string) => date.slice(5).replace("-", "/");
const weekday = (date: string) => "日一二三四五六"[new Date(date + "T12:00:00").getDay()];

export default function ReviewOverview({
  stats, reviewStats, loading, statsLoading, error, batchRemaining, cards, paused,
  startRef, completionRef, onRefresh, onRetryStats, onStart, onContinue,
}: ReviewOverviewProps) {
  if (loading) return <LoadingState label="读取今日复习队列…" rows={3} />;
  if (!stats) return <InlineError message={`无法读取复习队列。 ${error}`} onRetry={onRefresh} />;

  const upcoming = reviewStats?.upcoming?.slice(0, 7) || [];
  const next = upcoming.find(day => day.count > 0);
  const recent = reviewStats?.daily?.slice(-7) || [];
  const ready = cards.length > 0;

  return (
    <div className="rs-overview">
      {error && <InlineError message={`刷新失败，以下是上次读取的队列。 ${error}`} onRetry={onRefresh} />}
      <div className="rs-dashboard" data-ready={ready}>
        <section className="rs-hero" aria-labelledby="review-ready-title">
          {ready ? (
            <>
              <h2 id="review-ready-title">今日待复习</h2>
              <p className="rs-due-count"><strong>{stats.due.toLocaleString()}</strong> 道</p>
              <p className="rs-queue-details">
                <span>到期 {stats.due_reviews} 道</span><span>新题 {stats.new_cards} 道</span>
              </p>
              <Button ref={startRef} className="rs-start" onClick={() => onStart(cards[0])}>
                {paused ? "继续复习" : "开始复习"} <ArrowRight size={17} aria-hidden="true" />
              </Button>
            </>
          ) : (
            <>
              <h2 id="review-ready-title" className="rs-result" ref={completionRef} tabIndex={-1}>
                {batchRemaining ? "本轮已完成" : !stats.total_confirmed ? "创建第一道复习题" :
                  stats.reviewed_today ? "今日复习已完成" : "今天没有待复习题"}
              </h2>
              <p className="rs-completion-copy">
                {batchRemaining ? `今天还剩 ${batchRemaining} 道题` : !stats.total_confirmed
                  ? "先在知识库确认一个条目，再添加复习题。"
                  : next ? `下次复习在 ${shortDate(next.date)}，共 ${next.count} 道题。` :
                  statsLoading ? "正在读取安排…" : reviewStats ? "未来 7 天暂无到期题目。" : "暂时无法读取未来安排。"}
              </p>
              {batchRemaining ? (
                <Button className="rs-start" onClick={onContinue}>继续下一批 <ArrowRight size={17} /></Button>
              ) : (
                <Button className="rs-start" asChild>
                  <Link to="/knowledge">前往知识库 <ArrowRight size={17} /></Link>
                </Button>
              )}
            </>
          )}
        </section>

        {ready && <QuestionList cards={cards} onStart={onStart} />}

        <aside className="rs-rail" aria-label="复习概况">
          <section className="rs-activity">
            <header>
              <h2>复习足迹</h2>
              <Link to="/stats" search={{ tab: "memory" }}>复习统计 <ArrowUpRight size={15} /></Link>
            </header>
            <div className="rs-metrics">
              <div><span>今日已练</span><strong>{stats.reviewed_today}</strong> 道</div>
              <div><span>连续复习</span><strong>{reviewStats?.streak_days ?? "—"}</strong> 天 <Flame size={18} /></div>
            </div>
            {!!recent.length && (
              <ol className="rs-streak" aria-label="最近七天的复习记录">
                {recent.map((day, index) => (
                  <li key={day.date} title={`${day.date} · 评分 ${day.count} 次`}>
                    <span>{index === recent.length - 1 ? "今" : weekday(day.date)}</span>
                    <i data-done={day.count > 0}>{day.count > 0 && <Check size={14} strokeWidth={3}/>}</i>
                    <span className="sr-only">{day.date} 评分 {day.count} 次</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="rs-schedule">
            <header><h2>未来 7 天</h2>
              {!!upcoming.length && <span>共 {upcoming.reduce((sum, d) => sum + d.count, 0)} 道</span>}
            </header>
            {statsLoading ? <LoadingState label="读取复习安排…" rows={1} /> :
              !reviewStats ? <InlineError message="暂时无法读取复习安排。" onRetry={onRetryStats} /> :
              upcoming.length ? <ReviewForecast days={upcoming} /> : <p>暂无复习安排</p>}
          </section>
          <Link to="/knowledge" className="rs-library">
            <BookOpen size={19} /><span>知识库</span>已确认 {stats.total_confirmed} 条<ChevronRight size={16} />
          </Link>
        </aside>
      </div>
    </div>
  );
}

function QuestionList({ cards, onStart }: Pick<ReviewOverviewProps, "cards" | "onStart">) {
  const [filter, setFilter] = useState("全部");
  const [expanded, setExpanded] = useState(false);
  const visible = cards.filter(card => filter === "全部" || (filter === "到期" ? card.next_review_at : !card.next_review_at));
  const previewSize = 5;
  return (
    <section className="rs-list" aria-label="本轮题目">
      <header>
        <h2>本轮题目 <span>{cards.length}</span></h2>
        <div role="group" aria-label="筛选本轮题目">
          {["全部", "到期", "新题"].map(key => (
            <Button key={key} variant="ghost" aria-pressed={filter === key}
              onClick={() => { setFilter(key); setExpanded(false); }}>{key}</Button>
          ))}
        </div>
      </header>
      {!visible.length && <p role="status">本轮没有{filter === "到期" ? "到期题" : "新题"}</p>}
      {(expanded ? visible : visible.slice(0, previewSize)).map(card => {
        const Icon = typeIcons[card.item_type] || CircleHelp;
        return (
          <button type="button" key={card.id} className="rs-row" onClick={() => onStart(card)} title="先复习这道题">
            <span className="rs-type" data-type={card.item_type}><Icon size={19} /></span>
            <span className="rs-row-copy">
              <strong>{card.title}</strong><span>{knowledgeExcerpt(card.prompt, 120) || reviewItemTypeLabels[card.item_type]}</span>
            </span>
            <span className="rs-kind" data-new={!card.next_review_at}>{card.next_review_at ? "到期" : "新题"}</span>
            <ChevronRight size={16} /><span className="sr-only">先复习这道题</span>
          </button>
        );
      })}
      {visible.length > previewSize && (
        <Button className="rs-expand" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起题目" : `查看全部 ${visible.length} 道题`} <ChevronDown size={16} />
        </Button>
      )}
    </section>
  );
}

function ReviewForecast({ days }: { days: DailyReviewCount[] }) {
  const [selectedDate, setSelectedDate] = useState("");
  const [hoveredDate, setHoveredDate] = useState("");
  const [focusedDate, setFocusedDate] = useState("");
  const selected = days.find((day) => day.date === selectedDate) || days.find((day) => day.count > 0) || days[0];
  const visible = days.find((day) => day.date === (hoveredDate || focusedDate)) || selected;
  const peak = Math.max(1, ...days.map((day) => day.count));

  return (
    <div className="rs-forecast">
      <p className="rs-forecast-reading" aria-hidden="true">
        <time dateTime={visible.date}>{shortDate(visible.date)} 周{weekday(visible.date)}</time>
        <strong>{visible.count.toLocaleString()}</strong>
        <span>道到期</span>
      </p>
      <div className="rs-days" role="group" aria-label="每日待复习数量">
        {days.map((day) => (
          <Button
            key={day.date}
            variant="ghost"
            className="rs-day"
            aria-label={`${day.date}，${day.count} 道到期`}
            aria-pressed={day.date === selected.date}
            data-highlighted={day.date === visible.date}
            onPointerEnter={(event) => {
              if (event.pointerType !== "touch") setHoveredDate(day.date);
            }}
            onPointerLeave={() => setHoveredDate("")}
            onFocus={() => {
              setHoveredDate("");
              setFocusedDate(day.date);
            }}
            onBlur={() => setFocusedDate("")}
            onClick={() => setSelectedDate(day.date)}
          >
            <span className="rs-chart-value" aria-hidden="true">{day.count}</span>
            <span className="rs-chart-track" aria-hidden="true">
              <span style={{ height: `${(day.count / peak) * 100}%` }} />
            </span>
            <time dateTime={day.date} aria-hidden="true">{weekday(day.date)}</time>
          </Button>
        ))}
      </div>
    </div>
  );
}
