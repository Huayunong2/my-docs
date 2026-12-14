import { useId } from "react";
import { CalendarCheck2, ChartNoAxesColumn, Flame, PenLine } from "lucide-react";
import type { StatsOverview } from "../lib/api";
import type { recordStats } from "../lib/recordStats";
import { moods } from "../lib/moods";

type Month = ReturnType<typeof recordStats>;
const format = (n: number) => n.toLocaleString("zh-CN");

export function RecordMetrics({ overview, trend }: { overview: StatsOverview; trend: Month["trend"] }) {
  const id = useId();
  const words = trend.map(d => d.word_count);
  const peak = Math.max(...words, 1);
  const points = trend.map((d, i) =>
    `${i * 92 / Math.max(1, trend.length - 1)},${36 - d.total * 32 / Math.max(overview.total_words, 1)}`).join(" ");
  return (
    <section className="stats-numbers" aria-label="当月记录概览">
      <div className="stats-panel" data-long={overview.total_words >= 100000}>
        <span><PenLine />累计字数</span>
        <strong>{format(overview.total_words)}<small>字</small></strong>
        {trend.length > 1 && <svg viewBox="0 0 92 40" aria-hidden="true">
          <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".28" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient></defs>
          <polygon fill={`url(#${id})`} points={`0,40 ${points} 92,40`} />
          <polyline points={points} stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none" />
        </svg>}
      </div>
      <div className="stats-panel" data-long={overview.avg_words >= 100000}>
        <span><ChartNoAxesColumn />有记录日均</span>
        <strong>{format(Math.round(overview.avg_words))}<small>字</small></strong>
        <div className="stats-bars" aria-hidden="true">
          {words.slice(-12).map((n, i) => <i key={i} style={{ height: `${n / peak * 100}%`, opacity: .32 + .68 * n / peak }} />)}
        </div>
      </div>
      <div className="stats-panel">
        <span><CalendarCheck2 />记录天数</span>
        <strong>{overview.days_written}<small>天</small></strong>
        <div className="stats-dots" aria-hidden="true">
          {trend.slice(-21).map(d => <i key={d.date} data-filled={d.has_article} />)}
        </div>
      </div>
      <div className="stats-panel" title={`含 ${overview.streak_exempted_days} 天日期状态`}>
        <span><Flame />连续覆盖</span>
        <strong>{overview.current_streak}<small>天</small></strong>
        <div className="stats-streak" aria-hidden="true">
          {trend.slice(-7).map(d => <i key={d.date} data-filled={d.has_article || !!d.exemption} />)}
        </div>
      </div>
    </section>
  );
}

export function Coverage({ counts }: { counts: Month["counts"] }) {
  const covered = counts.written + counts.exempt;
  const total = covered + counts.missed + counts.future;
  const segments = [
    { label: "有记录", n: counts.written, color: "var(--stats-ink)" },
    { label: "已设日期状态", n: counts.exempt, color: "var(--stats-mint)" },
    { label: "未记录", n: counts.missed, color: "var(--stats-gold)" },
    { label: "未来未安排", n: counts.future, color: "var(--stats-track)" },
  ];
  return (
    <section className="stats-panel stats-ring-panel" aria-labelledby="stats-coverage-title">
      <header className="stats-heading">
        <h2 id="stats-coverage-title">整月覆盖率</h2>
        <span className="stats-caption">{covered} / {total} 天</span>
      </header>
      <div className="stats-ring-body">
        <div className="stats-ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {segments.map(({ n, color, label }, i) => {
              if (!n) return null;
              const before = segments.slice(0, i).reduce((sum, s) => sum + s.n, 0);
              const gap = n === total ? 0 : .08;
              return <circle key={label} cx="60" cy="60" r="51" fill="none" strokeWidth="13"
                stroke={color} pathLength={total} strokeDasharray={`${n - gap} ${total}`} strokeDashoffset={-before - gap / 2} />;
            })}
          </svg>
          <strong>{total ? Math.round(100 * covered / total) : 0}<small>%</small></strong>
        </div>
        <ul>{segments.map(({ label, n, color }) =>
          <li key={label}><i style={{ background: color }} />{label}<b>{n} 天</b></li>)}</ul>
      </div>
    </section>
  );
}

export function MoodChart({ counts }: { counts: StatsOverview["mood_counts"] }) {
  const items = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = items.reduce((sum, [, n]) => sum + n, 0);
  return (
    <section className="stats-panel stats-moods" aria-labelledby="stats-moods-title">
      <header className="stats-heading">
        <h2 id="stats-moods-title">心情分布</h2>
        <span className="stats-caption">共 {total} 次</span>
      </header>
      {total ? <ul>{items.map(([mood, count]) => (
        <li key={mood}>
          <span>{mood} {moods.find(item => item.emoji === mood)?.label}</span>
          <div><i style={{ width: `${100 * count / total}%` }} /></div>
          <b>{count} 次</b>
        </li>
      ))}</ul> : <p className="stats-empty">写记录时选个心情，就能在这里回顾。</p>}
    </section>
  );
}
