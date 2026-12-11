import { useState, type Ref } from "react";
import { ArrowRight, ArrowUpRight, BarChart3, BookMarked, CalendarClock, CheckCircle2, Layers3 } from "lucide-react";
import type { Page } from "../../App";
import type { DailyReviewCount, DueReviewStats, ReviewStatsResponse } from "../../lib/api";
import { Button } from "../ui/button";
import { InlineError, LoadingState } from "../ui/Feedback";

type ReviewOverviewProps = {
  stats: DueReviewStats | null;
  reviewStats: ReviewStatsResponse | null;
  loading: boolean;
  error: string;
  batchRemaining: number;
  cardCount: number;
  sessionRatings: number;
  startRef: Ref<HTMLButtonElement>;
  completionRef: Ref<HTMLHeadingElement>;
  onRefresh: () => void;
  onStart: () => void;
  onContinue: () => void;
  onNavigate: (page: Page) => void;
};

const shortDate = (date: string) => date.slice(5).replace("-", "/");

export default function ReviewOverview({
  stats, reviewStats, loading, error, batchRemaining, cardCount, sessionRatings,
  startRef, completionRef, onRefresh, onStart, onContinue, onNavigate,
}: ReviewOverviewProps) {
  const initialFailure = error && !stats;
  const hasCards = cardCount > 0;
  const needsKnowledge = !hasCards && stats?.total_confirmed === 0;
  const upcoming = reviewStats?.upcoming?.slice(0, 7) || [];
  const next = upcoming.find((day) => day.count > 0);

  return (
    <div className="rs-overview">
      {error && (
        <InlineError
          message={initialFailure ? `无法读取复习队列。 ${error}` : `刷新失败，以下是上次读取的队列。 ${error}`}
          onRetry={onRefresh}
          retrying={loading}
        />
      )}
      {initialFailure ? null : (
        <div className="rs-dashboard">
          <div className="rs-dashboard-top">
            {loading ? (
              <div className="rs-surface rs-hero rs-loading">
                <LoadingState label="读取今日复习队列…" rows={2} />
              </div>
            ) : hasCards && !batchRemaining ? (
              <section className="rs-surface rs-hero rs-ready" aria-labelledby="review-ready-title">
                <span className="rs-hero-art" aria-hidden="true"><Layers3 size={62} strokeWidth={1.35} /></span>
                <div className="rs-hero-content">
                  <h2 id="review-ready-title">今日队列</h2>
                  <p className="rs-due-count">
                    <strong>{(stats?.due ?? cardCount).toLocaleString()}</strong>
                    <span>道待复习</span>
                  </p>
                  <dl className="rs-queue-details">
                    {typeof stats?.due_reviews === "number" && (
                      <div><dt>已到期</dt><dd>{stats.due_reviews.toLocaleString()}</dd></div>
                    )}
                    {typeof stats?.new_cards === "number" && (
                      <div><dt>可加入新题</dt><dd>{stats.new_cards.toLocaleString()}</dd></div>
                    )}
                    <div><dt>本批</dt><dd>{cardCount.toLocaleString()}</dd></div>
                  </dl>
                  <Button ref={startRef} variant="primary" className="rs-start" onClick={onStart}>
                    {sessionRatings ? "继续复习" : "开始复习"} <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                </div>
              </section>
            ) : (
              <section className="rs-surface rs-hero rs-completion" aria-labelledby="review-completion-title">
                <span className="rs-hero-art" aria-hidden="true">
                  {needsKnowledge ? <Layers3 size={62} strokeWidth={1.35} /> : <CheckCircle2 size={62} strokeWidth={1.35} />}
                </span>
                <div className="rs-hero-content">
                  <h2 id="review-completion-title" ref={completionRef} tabIndex={-1}>
                    {batchRemaining
                      ? "这一批完成了"
                      : needsKnowledge
                        ? "从第一道复习题开始"
                        : stats?.reviewed_today
                          ? "当前队列已完成"
                          : "今天没有待复习题"}
                  </h2>
                  {batchRemaining ? (
                    <p className="rs-due-count"><strong>{batchRemaining.toLocaleString()}</strong><span>道待复习</span></p>
                  ) : (
                    <p className="rs-completion-copy">
                      {needsKnowledge
                        ? "确认一个知识条目，再为它创建复习题。"
                        : next
                          ? <>下一批安排在 <time dateTime={next.date}>{shortDate(next.date)}</time>，共 {next.count.toLocaleString()} 道。</>
                          : reviewStats ? "当前没有新的复习安排。" : "未来安排暂不可用。"}
                    </p>
                  )}
                  <Button variant="primary" className="rs-start" onClick={batchRemaining ? onContinue : () => onNavigate("knowledge")}>
                    {batchRemaining ? "继续下一批" : needsKnowledge ? "去知识页创建复习题" : "查看知识库"}
                    <ArrowRight size={17} aria-hidden="true" />
                  </Button>
                </div>
              </section>
            )}

            <aside className="rs-sidebar rs-surface" aria-labelledby="review-schedule-title">
              <div className="rs-schedule-heading">
                <h2 id="review-schedule-title">未来 7 天</h2>
                <CalendarClock size={18} aria-hidden="true" />
              </div>
              {loading ? (
                <div className="rs-schedule-skeleton" aria-hidden="true">
                  <div className="ui-skeleton h-4 w-32" />
                  <div className="ui-skeleton h-24 w-full" />
                </div>
              ) : upcoming.length ? (
                <ReviewForecast days={upcoming} />
              ) : (
                <p className="rs-schedule-empty">
                  {reviewStats ? "暂无未来复习安排。" : "暂时无法读取复习安排。"}
                </p>
              )}
            </aside>
          </div>

          {!loading && stats && (
            <section className="rs-surface rs-overview-tools" aria-label="今日积累与快捷入口">
              <dl>
                <div><dt>今日已评分</dt><dd>{stats.reviewed_today?.toLocaleString() ?? "—"} <small>次</small></dd></div>
                <div><dt>已确认知识条目</dt><dd>{stats.total_confirmed?.toLocaleString() ?? "—"} <small>个</small></dd></div>
              </dl>
              <div className="rs-overview-links">
                {(hasCards || batchRemaining > 0) && (
                  <Button variant="ghost" onClick={() => onNavigate("knowledge")}>
                    <BookMarked size={17} aria-hidden="true" /> 知识与复习题 <ArrowUpRight size={14} aria-hidden="true" />
                  </Button>
                )}
                <Button variant="ghost" onClick={() => onNavigate("stats")}>
                  <BarChart3 size={17} aria-hidden="true" /> 查看复习统计 <ArrowUpRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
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
        <time dateTime={visible.date}>{shortDate(visible.date)}</time>
        <strong>{visible.count.toLocaleString()}</strong>
        <span>道待复习</span>
      </p>
      <div className="rs-days" role="group" aria-label="每日待复习数量">
        {days.map((day) => (
          <Button
            key={day.date}
            variant="ghost"
            className="rs-day"
            aria-label={`${day.date}，${day.count} 道待复习`}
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
            <span className="rs-chart-track" aria-hidden="true">
              <span style={{ height: `${(day.count / peak) * 100}%` }} />
            </span>
            <time dateTime={day.date} aria-hidden="true">{shortDate(day.date)}</time>
          </Button>
        ))}
      </div>
    </div>
  );
}
