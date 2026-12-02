import { DAY, JOURNEYS, type UsageRow } from "./usage-schema";

const ids = (events: UsageRow[], key: "navigation_id" | "journey_id" | "report_id") =>
  new Set(events.flatMap((e) => (e[key] ? [e[key]!] : []))).size;
const filter = (events: UsageRow[], kind: UsageRow["kind"]) =>
  events.filter((e) => e.kind === kind);
export function aggregateUsage(input: UsageRow[], since: number, until: number) {
  const all = [
    ...new Map(
      input.filter((e) => Date.parse(e.created_at) < until).map((e) => [e.id, e]),
    ).values(),
  ];
  const period = all.filter(
    (e) => Date.parse(e.created_at) >= since && Date.parse(e.created_at) < until,
  );
  const byJourney = new Map<string, UsageRow[]>();
  for (const e of all) {
    if (!e.journey_id) continue;
    const key = `${e.origin}:${e.journey_id}`;
    const rows = byJourney.get(key) ?? [];
    rows.push(e);
    byJourney.set(key, rows);
  }
  const related = (start: UsageRow) => byJourney.get(`${start.origin}:${start.journey_id}`) ?? [];
  const summary = (events: UsageRow[]) => ({
    views: filter(events, "page_view").length,
    sessions: ids(filter(events, "page_view"), "navigation_id"),
    starts: ids(filter(events, "started"), "journey_id"),
    completed: ids(filter(events, "test_completed"), "journey_id"),
    reports: ids(filter(events, "ai_completed"), "report_id"),
    pdf: events.filter((e) => e.kind === "download" && e.format === "pdf").length,
    downloads: filter(events, "download").length,
  });
  const dayKey = new Intl.DateTimeFormat("fr-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const keyOf = (ms: number) => dayKey.format(new Date(ms));
  const dates: string[] = [];
  for (let t = Math.max(since, until - 92 * DAY); t < until; t += DAY / 4) {
    const key = keyOf(t);
    if (dates[dates.length - 1] !== key) dates.push(key);
  }
  if (until > since && dates[dates.length - 1] !== keyOf(until - 1)) dates.push(keyOf(until - 1));
  const byDay = new Map<string, UsageRow[]>(dates.map((d) => [d, []]));
  for (const e of period) byDay.get(keyOf(Date.parse(e.created_at)))?.push(e);
  const dayCounts = (events: UsageRow[], sessions: UsageRow[]) => ({
    sessions: ids(sessions, "navigation_id"),
    starts: ids(filter(events, "started"), "journey_id"),
    completed: ids(filter(events, "test_completed"), "journey_id"),
    reports: ids(filter(events, "ai_completed"), "report_id"),
    downloads: filter(events, "download").length,
  });
  const daily = dates.map((date) => {
    const events = byDay.get(date) ?? [];
    const views = filter(events, "page_view");
    return {
      date,
      scopes: Object.fromEntries([
        ["all", dayCounts(events, views)],
        ...JOURNEYS.map((origin) => [
          origin,
          dayCounts(
            events.filter((e) => e.origin === origin),
            views.filter((e) => e.page === origin),
          ),
        ]),
      ]) as Record<"all" | (typeof JOURNEYS)[number], ReturnType<typeof dayCounts>>,
    };
  });
  const journeys = JOURNEYS.map((origin) => {
    const events = period.filter((e) => e.origin === origin);
    const starts = [...new Map(filter(events, "started").map((e) => [e.journey_id, e])).values()];
    const mature = starts.filter((e) => Date.parse(e.created_at) + 7 * DAY <= until);
    const complete = mature.filter((start) =>
      related(start).some(
        (e) =>
          e.kind === "test_completed" &&
          e.journey_id === start.journey_id &&
          e.origin === origin &&
          Date.parse(e.created_at) >= Date.parse(start.created_at) &&
          Date.parse(e.created_at) <= Date.parse(start.created_at) + 7 * DAY,
      ),
    );
    const cohort = (kind: UsageRow["kind"], block?: number) =>
      starts.filter((start) =>
        related(start).some(
          (e) =>
            e.journey_id === start.journey_id &&
            e.kind === kind &&
            (block === undefined || e.block === block) &&
            Date.parse(e.created_at) >= Date.parse(start.created_at),
        ),
      ).length;
    return {
      origin,
      ...summary(events),
      sessions: ids(
        period.filter((e) => e.page === origin && e.kind === "page_view"),
        "navigation_id",
      ),
      resumed: ids(filter(events, "resumed"), "journey_id"),
      participants: starts.reduce((sum, e) => sum + (e.participants ?? 0), 0),
      mature: mature.length,
      matureCompleted: complete.length,
      pendingCohort: starts.length - mature.length,
      rate: mature.length ? complete.length / mature.length : null,
      blocks: [1, 2, 3, 4, 5, 6].map((block) => cohort("block_completed", block)),
      cohortReports: cohort("ai_completed"),
      cohortDownloads: cohort("download"),
    };
  });
  const downloads = new Map<
    string,
    {
      origin: UsageRow["origin"];
      page: UsageRow["page"];
      kind: UsageRow["report_kind"];
      pdf: number;
      png: number;
      identified: Set<string>;
      unidentified: number;
    }
  >();
  for (const e of filter(period, "download")) {
    const key = `${e.origin}:${e.page}:${e.report_kind}`;
    const row = downloads.get(key) ?? {
      origin: e.origin,
      page: e.page,
      kind: e.report_kind,
      pdf: 0,
      png: 0,
      identified: new Set<string>(),
      unidentified: 0,
    };
    if (e.format === "pdf") row.pdf++;
    if (e.format === "png") row.png++;
    if (e.report_id) row.identified.add(e.report_id);
    else row.unidentified++;
    downloads.set(key, row);
  }
  const ai = [...JOURNEYS, "unknown" as const].map((origin) => {
    const requests = new Set(
      period
        .filter((e) => e.origin === origin && e.kind === "ai_requested")
        .map((e) => e.attempt_id),
    );
    const outcomes = new Map<string, UsageRow>();
    for (const e of all.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
      if (
        e.attempt_id &&
        requests.has(e.attempt_id) &&
        ["ai_completed", "ai_failed"].includes(e.kind)
      )
        outcomes.set(e.attempt_id, e);
    }
    const completed = [...outcomes.values()].filter((e) => e.kind === "ai_completed");
    const durations = completed.map((e) => e.duration_ms!).sort((a, b) => a - b);
    const n = durations.length;
    return {
      origin,
      requested: requests.size,
      completed: completed.length,
      failed: outcomes.size - completed.length,
      pending: requests.size - outcomes.size,
      medianMs: n ? (durations[Math.floor((n - 1) / 2)] + durations[Math.floor(n / 2)]) / 2 : null,
    };
  });
  const pages = [...new Set(filter(period, "page_view").map((e) => e.page))]
    .map((page) => {
      const events = period.filter((e) => e.page === page && e.kind === "page_view");
      return { page, views: events.length, sessions: ids(events, "navigation_id") };
    })
    .sort((a, b) => b.views - a.views);
  return {
    summary: summary(period),
    daily,
    journeys,
    pages,
    ai,
    downloads: [...downloads.values()].map((row) => ({ ...row, identified: row.identified.size })),
    identifiedReportsDownloaded: ids(filter(period, "download"), "report_id"),
    unidentifiedDownloads: period.filter((e) => e.kind === "download" && !e.report_id).length,
  };
}
export type UsageMetrics = ReturnType<typeof aggregateUsage>;
export type UsagePayload = {
  current: UsageMetrics;
  previous: UsageMetrics;
  activatedAt: string;
  since: string;
  until: string;
  comparisonComplete: boolean;
  audience: "public" | "internal";
};
