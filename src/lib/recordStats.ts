import type { MonthDayStats } from "./api";

// The monthly endpoint returns one entry per calendar day, including future dates.
export function recordStats(days: MonthDayStats[], today: string) {
  let total = 0;
  let peak: MonthDayStats | undefined;
  const counts = { written: 0, exempt: 0, missed: 0, future: 0 };
  const trend = [];
  for (const day of days) {
    if (day.has_article) {
      counts.written++;
      total += day.word_count;
      if (!peak || day.word_count > peak.word_count) peak = day;
    } else if (day.exemption) counts.exempt++;
    else if (day.date <= today) counts.missed++;
    else counts.future++;

    if (day.date <= today || day.has_article) {
      trend.push({ ...day, total });
    }
  }
  return { counts, peak, trend };
}
