import { useMemo, useState } from "react";
import { ChartDatePicker } from "@/components/chart-date-picker";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { JOURNEYS, usageLabels, type Journey } from "@/lib/usage-schema";
import type { UsageMetrics } from "@/lib/usage-aggregate";
import {
  autoUnit,
  bucketCount,
  bucketTimeline,
  MAX_BUCKETS,
  UNIT_MS,
  type TimelineUnit,
} from "@/lib/usage-timeline";

const series = [
  { key: "sessions", name: "Sessions", color: "oklch(0.55 0.15 250)" },
  { key: "starts", name: "Séances démarrées", color: "oklch(0.65 0.17 70)" },
  { key: "completed", name: "Tests terminés", color: "oklch(0.55 0.16 150)" },
  { key: "reports", name: "Rapports IA", color: "oklch(0.55 0.19 300)" },
  { key: "downloads", name: "Téléchargements", color: "oklch(0.6 0.2 25)" },
] as const;
const tooltipStyle = {
  backgroundColor: "white",
  border: "1px solid rgb(226 232 240)",
  borderRadius: 8,
  fontSize: 12,
};
const axis = { fontSize: 11, fill: "rgb(71 85 105)" };
const paris = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", ...options });
const tickFormat: Record<TimelineUnit, Intl.DateTimeFormat> = {
  day: paris({ day: "2-digit", month: "2-digit" }),
  hour: paris({ day: "2-digit", month: "2-digit", hour: "2-digit" }),
  minute: paris({ hour: "2-digit", minute: "2-digit" }),
};
const fullFormat = paris({ dateStyle: "short", timeStyle: "short" });
const unitLabels: Record<TimelineUnit, string> = { minute: "minute", hour: "heure", day: "jour" };
const toInput = (t: number) => {
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="space-y-3 rounded-lg border bg-white p-5">
      <figcaption className="space-y-1">
        <h3 className="font-semibold">{title}</h3>
        <p className="text-sm text-slate-600">{description}</p>
      </figcaption>
      {children}
    </figure>
  );
}

export function UsageCharts({
  metrics,
  since,
  until,
}: {
  metrics: UsageMetrics;
  since: number;
  until: number;
}) {
  const [scope, setScope] = useState<"all" | Journey>("all");
  const [range, setRange] = useState({ from: since, to: until });
  const [choice, setChoice] = useState<"auto" | TimelineUnit>("auto");
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const scopeLabel = scope === "all" ? "tous les parcours" : usageLabels[scope];
  const span = range.to - range.from;
  const tooFine = choice !== "auto" && bucketCount(range.from, range.to, choice) > MAX_BUCKETS;
  const unit = choice === "auto" || tooFine ? autoUnit(span) : choice;
  const daily = useMemo(
    () => bucketTimeline(metrics.timeline, scope, range.from, range.to, unit),
    [metrics.timeline, scope, range, unit],
  );
  const zoomed = range.from !== since || range.to !== until;
  const applyRange = (from: number, to: number) => {
    const a = Math.max(since, Math.min(from, to));
    const b = Math.min(until, Math.max(from, to));
    if (b - a >= 60_000) setRange({ from: a, to: b });
  };
  const zoomOut = () => {
    const mid = (range.from + range.to) / 2;
    applyRange(mid - span, mid + span);
  };
  const finishDrag = () => {
    if (drag && drag.a !== drag.b)
      applyRange(Math.min(drag.a, drag.b), Math.max(drag.a, drag.b) + UNIT_MS[unit]);
    setDrag(null);
  };
  const source =
    scope === "all" ? metrics.summary : metrics.journeys.find((j) => j.origin === scope)!;
  const funnel = series.map((s) => ({ step: s.name, value: source[s.key], color: s.color }));
  const comparison = metrics.journeys.map((j) => ({
    name: usageLabels[j.origin],
    starts: j.starts,
    completed: j.completed,
    reports: j.reports,
    downloads: j.downloads,
  }));
  const empty = daily.every((d) => series.every((s) => d[s.key] === 0));
  return (
    <section className="space-y-4" aria-labelledby="usage-charts-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h2 id="usage-charts-title" className="text-xl font-semibold">
            Tendances et entonnoir
          </h2>
          <p className="text-sm text-slate-600">
            La sélection de dates modifie uniquement la courbe. Les autres graphiques et tableaux
            conservent la période du tableau de bord.
          </p>
        </div>
        <label className="grid gap-1 text-sm">
          Parcours affiché
          <select
            className="rounded border bg-white p-2"
            value={scope}
            onChange={(e) => setScope(e.target.value as "all" | Journey)}
          >
            <option value="all">Tous les parcours</option>
            {JOURNEYS.map((j) => (
              <option key={j} value={j}>
                {usageLabels[j]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Panel
        title={`Évolution par ${unitLabels[unit]} — ${scopeLabel}`}
        description={`Du ${fullFormat.format(range.from)} au ${fullFormat.format(range.to - 1)} (heure de Paris).`}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {[false, true].map((multiple) => (
            <ChartDatePicker
              key={String(multiple)}
              multiple={multiple}
              since={since}
              until={until}
              {...range}
              onSelect={(from, to) => {
                setRange({ from, to });
                setChoice("auto");
              }}
            />
          ))}
          {zoomed && (
            <button
              className="rounded px-3 py-2 underline"
              onClick={() => {
                setRange({ from: since, to: until });
                setChoice("auto");
              }}
            >
              Toute la période
            </button>
          )}
        </div>
        <details className="text-sm">
          <summary className="w-fit cursor-pointer py-2 text-slate-700">
            Zoom précis à la minute
          </summary>
          <p className="mb-2 text-slate-600">
            Glissez sur la courbe ou saisissez deux horaires (heure locale du navigateur).
          </p>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="grid gap-1">
              Début
              <input
                type="datetime-local"
                step={60}
                className="rounded border bg-white p-2"
                min={toInput(since)}
                max={toInput(until)}
                value={toInput(range.from)}
                onChange={(e) => e.target.value && applyRange(Date.parse(e.target.value), range.to)}
              />
            </label>
            <label className="grid gap-1">
              Fin
              <input
                type="datetime-local"
                step={60}
                className="rounded border bg-white p-2"
                min={toInput(since)}
                max={toInput(until)}
                value={toInput(range.to)}
                onChange={(e) =>
                  e.target.value && applyRange(range.from, Date.parse(e.target.value))
                }
              />
            </label>
            <label className="grid gap-1">
              Pas
              <select
                className="rounded border bg-white p-2"
                value={choice}
                onChange={(e) => setChoice(e.target.value as "auto" | TimelineUnit)}
              >
                <option value="auto">Automatique</option>
                <option value="day">Jour</option>
                <option value="hour">Heure</option>
                <option value="minute">Minute</option>
              </select>
            </label>
            <button className="rounded border px-3 py-2" disabled={!zoomed} onClick={zoomOut}>
              Zoom arrière
            </button>
          </div>
        </details>
        {tooFine && (
          <p className="text-sm text-amber-800">
            Trop de points pour un pas à la {unitLabels[choice as TimelineUnit]} : zoomez davantage.
            Pas affiché : {unitLabels[unit]}.
          </p>
        )}
        <div
          className="h-80 select-none"
          role="img"
          aria-label={`Courbes par ${unitLabels[unit]} pour ${scopeLabel}`}
        >
          {empty ? (
            <p className="flex h-full items-center justify-center text-sm text-slate-500">
              Aucun événement observé sur cette plage.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={daily}
                margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
                onMouseDown={(e) => {
                  if (typeof e?.activeLabel === "number")
                    setDrag({ a: e.activeLabel, b: e.activeLabel });
                }}
                onMouseMove={(e) => {
                  if (drag && typeof e?.activeLabel === "number")
                    setDrag({ ...drag, b: e.activeLabel });
                }}
                onMouseUp={finishDrag}
                onMouseLeave={() => setDrag(null)}
              >
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis
                  dataKey="t"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tick={axis}
                  tickFormatter={(t: number) => tickFormat[unit].format(t)}
                  minTickGap={24}
                />
                <YAxis allowDecimals={false} tick={axis} width={32} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(t: number) =>
                    unit === "day" ? paris({ dateStyle: "full" }).format(t) : fullFormat.format(t)
                  }
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {series.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={2.5}
                    dot={daily.length <= 60 ? { r: 2.5 } : false}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                ))}
                {drag && drag.a !== drag.b && (
                  <ReferenceArea
                    x1={Math.min(drag.a, drag.b)}
                    x2={Math.max(drag.a, drag.b)}
                    fill="oklch(0.55 0.15 250)"
                    fillOpacity={0.12}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title={`Du passage au rapport — ${scopeLabel}`}
          description="Volumes de la période à chaque étape. Ce ne sont pas les mêmes personnes suivies de bout en bout : à lire comme un ordre de grandeur, pas un taux de conversion."
        >
          <div className="h-72" role="img" aria-label={`Entonnoir pour ${scopeLabel}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnel} layout="vertical" margin={{ top: 0, right: 40, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={axis} />
                <YAxis type="category" dataKey="step" tick={axis} width={120} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgb(241 245 249)" }} />
                <Bar dataKey="value" name="Volume" radius={[0, 4, 4, 0]}>
                  {funnel.map((f) => (
                    <Cell key={f.step} fill={f.color} />
                  ))}
                  <LabelList dataKey="value" position="right" style={{ fontSize: 12 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
        <Panel
          title="Comparaison des six parcours"
          description="Démarrages, fins de test, rapports IA et téléchargements sur la période."
        >
          <div className="h-72" role="img" aria-label="Comparaison des parcours">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparison} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} vertical={false} />
                <XAxis dataKey="name" tick={axis} interval={0} />
                <YAxis allowDecimals={false} tick={axis} width={32} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgb(241 245 249)" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {series.slice(1).map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.name}
                    fill={s.color}
                    radius={[3, 3, 0, 0]}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>
    </section>
  );
}
