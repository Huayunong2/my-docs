import { memo, useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DailyReviewCount, MonthDayStats } from "../lib/api";
import type { recordStats } from "../lib/recordStats";

type Month = ReturnType<typeof recordStats>;
const format = (n: number) => n.toLocaleString("zh-CN");
const axis = new Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 1 });
const dayLabel = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(-2))}日`;

function ChartTooltip({
  active,
  payload,
  label,
  unit,
}: {
  active?: boolean;
  payload?: Array<{ value?: number | string; name?: string; color?: string }>;
  label?: string | number;
  unit: string;
}) {
  const date = active && typeof label === "string" ? label : null;
  const series = payload?.[0];
  if (!date || !series) return null;
  return (
    <div className="ui-modal-surface stats-tooltip" role="status">
      <time dateTime={date}>{Number(date.slice(0, 4)) + "年" + dayLabel(date)}</time>
      <div><span>{series.name}</span><strong>{series.value?.toLocaleString()} {unit}</strong></div>
    </div>
  );
}

export function ReviewChart({ data }: { data: DailyReviewCount[] }) {
  const label = "评分次数";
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
              tickFormatter={(value: number) => axis.format(value)}
            />
            <Tooltip
              content={<ChartTooltip unit="次" />}
              cursor={{ fill: "var(--ui-surface-selected)", radius: 4 }}
              isAnimationActive={false}
            />
            <Bar
              dataKey="count"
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
        <span>{dayLabel(data[0]?.date || "")}</span>
        <span>{dayLabel(data.at(-1)?.date || "")}</span>
      </div>
    </div>
  );
}

function TrendTooltip({ day, cumulative, label, onHighlight }: {
  day?: Month["trend"][number];
  cumulative: boolean;
  label: string;
  onHighlight: (date: string | null) => void;
}) {
  // Recharts drives the same tooltip for pointer, touch and keyboard navigation.
  useEffect(() => {
    onHighlight(day?.date ?? null);
    return () => onHighlight(null);
  }, [day?.date, onHighlight]);
  return day ? <div className="ui-modal-surface stats-tooltip" role="status">
    <time dateTime={day.date}>{dayLabel(day.date)} {day.mood}</time>
    <div>{label}<strong>{format(cumulative ? day.total : day.word_count)} 字</strong></div>
    <p>{day.has_article ? day.title : day.exemption?.reason ?? "未记录"}</p>
  </div> : null;
}

export const WritingTrend = memo(function WritingTrend({ month, average, onHighlight, onOpen }: {
  month: Month;
  average: number;
  onHighlight: (date: string | null) => void;
  onOpen: (day: MonthDayStats, origin: HTMLButtonElement) => void;
}) {
  const gradient = useId();
  const highlight = useRef<string | null>(null);
  const highlightDate = useCallback((date: string | null) => {
    highlight.current = date;
    onHighlight(date);
  }, [onHighlight]);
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
        <div className="stats-trend-plot" onKeyDown={event => {
          if (event.key === "Enter" && highlight.current) {
            event.preventDefault();
            setPicked(highlight.current);
          }
          if (event.key === "Escape") setPicked(undefined);
        }}>
          <span id={gradient + "-instructions"} className="sr-only">方向键浏览日期，回车选中日期，Esc 返回峰值。</span>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trend} title={label} accessibilityLayer margin={{ left: 0, top: 8, right: 15, bottom: 0 }}
              aria-describedby={gradient + "-instructions"}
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
                content={({ active, payload }) => (
                  <TrendTooltip day={active ? payload?.[0]?.payload : undefined} cumulative={cumulative}
                    label={label} onHighlight={highlightDate} />
                )} />
              {!cumulative && <ReferenceLine y={average} stroke="var(--stats-mint)" strokeWidth={1.6} strokeDasharray="5 4" />}
              {picked && <ReferenceLine x={picked} stroke="var(--stats-ink)" strokeDasharray="3 3" />}
              <Area key={label} type="monotone" dataKey={cumulative ? "total" : "word_count"} name={label}
                fill={`url(#${gradient})`} fillOpacity={1} stroke="var(--stats-ink)" strokeWidth={3}
                dot={trend.length < 17 ? { r: 3.5, strokeWidth: 2, fill: "var(--ui-surface)" } : false}
                activeDot={{ r: 6, fill: "var(--stats-ink)", strokeWidth: 3, stroke: "var(--ui-surface)" }}
                isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="stats-peak" aria-live="polite">
          <span>{selected.date === peak?.date ? "单日最高" : "选中日期"}</span>
          <button type="button" aria-label={`打开${dayLabel(selected.date)}的日期操作 ${selected.title}`}
            onClick={e => onOpen(selected, e.currentTarget)}>
            <time dateTime={selected.date}>{dayLabel(selected.date)}</time>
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
});
