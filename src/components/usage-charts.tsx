import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { JOURNEYS, usageLabels, type Journey } from "@/lib/usage-schema";
import type { UsageMetrics } from "@/lib/usage-aggregate";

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

export function UsageCharts({ metrics }: { metrics: UsageMetrics }) {
  const [scope, setScope] = useState<"all" | Journey>("all");
  const scopeLabel = scope === "all" ? "tous les parcours" : usageLabels[scope];
  const daily = metrics.daily.map((d) => ({
    label: `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`,
    ...d.scopes[scope],
  }));
  const source = scope === "all" ? metrics.summary : metrics.journeys.find((j) => j.origin === scope)!;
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
            Volumes observés par jour (heure de Paris). Les chiffres détaillés restent dans les
            tableaux ci-dessous.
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
        title={`Évolution quotidienne — ${scopeLabel}`}
        description="Sessions, démarrages, fins de test, rapports IA et téléchargements, jour par jour."
      >
        <div className="h-72" role="img" aria-label={`Courbes quotidiennes pour ${scopeLabel}`}>
          {empty ? (
            <p className="flex h-full items-center justify-center text-sm text-slate-500">
              Aucun événement observé sur cette période.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={daily} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.35} />
                <XAxis dataKey="label" tick={axis} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={axis} width={32} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {series.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={2.5}
                    dot={{ r: 2.5 }}
                    activeDot={{ r: 5 }}
                  />
                ))}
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
