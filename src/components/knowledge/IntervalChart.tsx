import { Line, LineChart, ResponsiveContainer, Tooltip } from "recharts";
import type { ReviewHistoryEntry } from "../../lib/api";

export default function IntervalChart({ history }: { history: ReviewHistoryEntry[] }) {
  if (history.length < 2) return null;
  const data = history.map((entry, index) => ({
    index: index + 1,
    days: entry.interval_days,
  }));
  return (
    <div className="h-16">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <Tooltip
            contentStyle={{ borderRadius: 8, border: "1px solid var(--ui-border)", backgroundColor: "var(--ui-surface-raised)", color: "var(--ui-text)", fontSize: 12 }}
            labelStyle={{ color: "var(--ui-text-muted)" }}
            formatter={(value) => [`${Number(value).toFixed(0)} 天`, "间隔"]}
            labelFormatter={(label) => `第 ${label} 次复习`}
          />
          <Line type="monotone" dataKey="days" stroke="var(--ui-accent-solid)" strokeWidth={1.5} dot={{ r: 2 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
