import { useId, useState } from "react";
import { ArrowUpRight, CalendarCheck2, ChartNoAxesColumn, Flame, PenLine } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MonthDayStats, StatsOverview } from "../lib/api";
import type { recordStats } from "../lib/recordStats";
import { moods } from "../lib/moods";

type Month = ReturnType<typeof recordStats>;
const format = (n: number) => n.toLocaleString("zh-CN");
const axis = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const dayLabel = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(-2))}日`;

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

export function WritingTrend({ month, average, onHighlight, onOpen }: {
  month: Month;
  average: number;
  onHighlight: (date: string | null) => void;
  onOpen: (day: MonthDayStats, origin: HTMLButtonElement) => void;
}) {
  const gradient = useId();
  const [cumulative, setCumulative] = useState(false);
  const [picked, setPicked] = useState<string>();
  const { trend, peak } = month;
  const selected = trend.find(d => d.date === picked) ?? peak;
  const label = cumulative ? "累计字数" : "每日字数";
  return (
    <section className="stats-panel stats-trend" aria-labelledby="stats-trend-title">
      <header className="stats-heading">
        <h2 id="stats-trend-title">书写趋势</h2>
        <div className="stats-switch" role="group" aria-label="字数统计方式">
          {["每日", "累计"].map((name, i) =>
            <button key={name} type="button" aria-pressed={cumulative === !!i} onClick={() => setCumulative(!!i)}>{name}</button>)}
        </div>
      </header>
      {selected ? <>
        <div className="stats-chart-key">
          <span>{label}</span>{!cumulative && <span>日均 {format(Math.round(average))} 字</span>}
        </div>
        <div className="stats-trend-plot">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} title={label} accessibilityLayer margin={{ left: 0, top: 8, right: 15, bottom: 0 }}
              onMouseMove={({ activeLabel }) => onHighlight(typeof activeLabel === "string" ? activeLabel : null)}
              onMouseLeave={() => onHighlight(null)}
              onClick={({ activeLabel }) => { if (typeof activeLabel === "string") setPicked(activeLabel); }}>
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="var(--stats-ink)" stopOpacity=".32" />
                  <stop offset="1" stopColor="var(--stats-ink)" stopOpacity=".015" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--stats-line)" strokeDasharray="4 4" />
              <XAxis dataKey="date" tickFormatter={v => `${Number(v.slice(-2))}日`} interval="preserveStartEnd"
                tickLine={false} axisLine={false} tickMargin={9} minTickGap={18} tick={{ fontSize: 11, fill: "var(--ui-text-muted)" }} />
              <YAxis width={42} allowDecimals={false} tickFormatter={v => axis.format(v)}
                tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "var(--ui-text-muted)" }} />
              <Tooltip cursor={{ stroke: "var(--stats-ink)", strokeDasharray: "3 3" }} isAnimationActive={false}
                content={({ active, payload }) => {
                  const d = payload?.[0]?.payload as Month["trend"][number] | undefined;
                  return active && d ? <div className="ui-modal-surface stats-tooltip" role="status">
                    <time>{dayLabel(d.date)} {d.mood}</time>
                    <div>{label}<strong>{format(cumulative ? d.total : d.word_count)} 字</strong></div>
                    <p>{d.has_article ? d.title : d.exemption?.reason ?? "未记录"}</p>
                  </div> : null;
                }} />
              {!cumulative && <ReferenceLine y={average} stroke="var(--stats-mint)" strokeWidth={1.6} strokeDasharray="5 4" />}
              {picked && <ReferenceLine x={picked} stroke="var(--stats-ink)" strokeDasharray="3 3" />}
              <Area key={label} type="monotone" dataKey={cumulative ? "total" : "word_count"} name={label}
                fill={`url(#${gradient})`} fillOpacity={1} stroke="var(--stats-ink)" strokeWidth={3}
                dot={trend.length < 17 ? { r: 3.5, strokeWidth: 2, fill: "var(--ui-surface)" } : false}
                activeDot={{ r: 6, fill: "var(--stats-ink)", strokeWidth: 3, stroke: "var(--ui-surface)" }}
                animationDuration={480} animationEasing="ease-out" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="stats-peak">
          <span>{selected.date === peak?.date ? "单日最高" : "选中日期"}</span>
          <button type="button" aria-label={`打开${dayLabel(selected.date)}的日期操作 ${selected.title}`}
            onClick={e => onOpen(selected, e.currentTarget)}>
            <time>{dayLabel(selected.date)}</time>
            <b>{selected.has_article ? `${format(selected.word_count)} 字` : selected.exemption?.reason ?? "补写记录"}</b>
            <span>{selected.title}</span>
            <ArrowUpRight size={16} />
          </button>
          {picked && <button type="button" onClick={() => setPicked(undefined)}>回到峰值</button>}
        </div>
      </> : <div className="stats-blank">
        <ChartNoAxesColumn size={36} />
        <p>{trend.length ? "这个月还没有记录" : "这个月还没开始"}</p>
        {!!trend.length && <button type="button" onClick={e => onOpen(trend[trend.length - 1], e.currentTarget)}>
          去写记录 <ArrowUpRight size={15} />
        </button>}
      </div>}
    </section>
  );
}
