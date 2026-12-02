export const TIMELINE_METRICS = ["sessions", "starts", "completed", "reports", "downloads"] as const;
export type TimelineMetric = (typeof TIMELINE_METRICS)[number];
export type TimelinePoint = { t: number; metric: TimelineMetric; scope: string; id: string };
export type TimelineUnit = "minute" | "hour" | "day";
export type TimelineRow = { t: number } & Record<TimelineMetric, number>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const UNIT_MS: Record<TimelineUnit, number> = { minute: MINUTE, hour: HOUR, day: 24 * HOUR };
export const MAX_BUCKETS = 1500;
const parisDay = new Intl.DateTimeFormat("fr-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// Paris offsets are whole hours, so minute and hour buckets align on UTC; days follow Paris dates.
const keyOf = (t: number, unit: TimelineUnit) =>
  unit === "day" ? parisDay.format(new Date(t)) : String(Math.floor(t / UNIT_MS[unit]));

export function autoUnit(span: number): TimelineUnit {
  if (span <= 6 * HOUR) return "minute";
  if (span <= 4 * UNIT_MS.day) return "hour";
  return "day";
}

export function bucketCount(from: number, to: number, unit: TimelineUnit) {
  return Math.ceil((to - from) / UNIT_MS[unit]) + 1;
}

export function bucketTimeline(
  points: TimelinePoint[],
  scope: string,
  from: number,
  to: number,
  unit: TimelineUnit,
): TimelineRow[] {
  const starts: number[] = [];
  const index = new Map<string, number>();
  const step = unit === "day" ? HOUR : UNIT_MS[unit];
  for (let t = Math.floor(from / step) * step; t < to; t += step) {
    const key = keyOf(t, unit);
    if (index.has(key)) continue;
    index.set(key, starts.length);
    starts.push(t);
  }
  const sets = starts.map(() =>
    Object.fromEntries(TIMELINE_METRICS.map((m) => [m, new Set<string>()])) as Record<
      TimelineMetric,
      Set<string>
    >,
  );
  for (const p of points) {
    if (p.t < from || p.t >= to || (scope !== "all" && p.scope !== scope)) continue;
    const i = index.get(keyOf(p.t, unit));
    if (i !== undefined) sets[i][p.metric].add(p.id);
  }
  return starts.map((t, i) => ({
    t,
    ...(Object.fromEntries(TIMELINE_METRICS.map((m) => [m, sets[i][m].size])) as Record<
      TimelineMetric,
      number
    >),
  }));
}
