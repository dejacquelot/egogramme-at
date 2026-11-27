import { readStatsPages } from "@/lib/stats-pagination";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { isAdminEmail } from "@/lib/admin-config";
import { NavBar } from "@/components/nav-bar";
import { TRACKED_PAGES } from "@/lib/track-page";
import { downloadLabels, type DownloadCount } from "@/lib/report-downloads";
import { OrientationStatistics } from "@/components/orientation-statistics";
import {
  EMPTY_STATS,
  buildParentMap,
  computeVirality,
  formatPercent,
  kVerdict,
  loadStats,
  type StatsPayload,
} from "@/lib/virality";

type Period = "hour" | "day" | "week" | "month" | "quarter" | "year";

const PERIODS: {
  key: Period;
  label: string;
  days: number;
  buckets: number;
}[] = [
  { key: "hour", label: "Aujourd'hui (heure par heure)", days: 1, buckets: 24 },
  { key: "day", label: "Par jour (30 j)", days: 30, buckets: 30 },
  { key: "week", label: "Par semaine (12 sem.)", days: 7 * 12, buckets: 12 },
  { key: "month", label: "Par mois (12 mois)", days: 31 * 12, buckets: 12 },
  { key: "quarter", label: "Par trimestre (8 trim.)", days: 92 * 8, buckets: 8 },
  { key: "year", label: "Par année (5 ans)", days: 366 * 5, buckets: 5 },
];

const PERIOD_LABELS: Record<Period, string> = {
  hour: "aujourd'hui",
  day: "sur 30 jours",
  week: "sur 12 semaines",
  month: "sur 12 mois",
  quarter: "sur 8 trimestres",
  year: "sur 5 ans",
};

/** Début de la fenêtre d'observation correspondant à la période choisie. */
function periodSince(period: Period): Date {
  const cfg = PERIODS.find((p) => p.key === period)!;
  const now = new Date();
  const since = period === "hour"
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (period === "day") since.setUTCDate(since.getUTCDate() - cfg.days);
  else if (period === "week") since.setUTCDate(since.getUTCDate() - cfg.days);
  else if (period === "month") since.setUTCMonth(since.getUTCMonth() - cfg.buckets);
  else if (period === "quarter") since.setUTCMonth(since.getUTCMonth() - cfg.buckets * 3);
  else if (period === "year") since.setUTCFullYear(since.getUTCFullYear() - cfg.buckets);
  return since;
}

function bucketKey(date: Date, period: Period): string {
  if (period === "hour") {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    const h = String(date.getHours()).padStart(2, "0");
    return `${y}-${m}-${d}-${h}`;
  }
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  if (period === "day") {
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  if (period === "week") {
    const tmp = new Date(Date.UTC(y, m, d));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() - dayNum + 1);
    return `${tmp.getUTCFullYear()}-${String(tmp.getUTCMonth() + 1).padStart(2, "0")}-${String(tmp.getUTCDate()).padStart(2, "0")}`;
  }
  if (period === "month") return `${y}-${String(m + 1).padStart(2, "0")}`;
  if (period === "quarter") return `${y}-T${Math.floor(m / 3) + 1}`;
  return `${y}`;
}

function bucketLabel(key: string, period: Period): string {
  if (period === "hour") return `${key.slice(-2)}h`;
  if (period === "day") {
    const [, m, d] = key.split("-");
    return `${d}/${m}`;
  }
  if (period === "week") {
    const [, m, d] = key.split("-");
    return `${d}/${m}`;
  }
  if (period === "month") {
    const [y, m] = key.split("-");
    return `${m}/${y.slice(2)}`;
  }
  return key;
}

function buildBuckets(period: Period, count: number): string[] {
  const now = new Date();
  const keys: string[] = [];
  if (period === "hour") {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    for (let hour = 0; hour < count; hour++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour);
      keys.push(bucketKey(d, period));
    }
    return keys;
  }
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    if (period === "day") d.setUTCDate(d.getUTCDate() - i);
    else if (period === "week") d.setUTCDate(d.getUTCDate() - i * 7);
    else if (period === "month") d.setUTCMonth(d.getUTCMonth() - i);
    else if (period === "quarter") d.setUTCMonth(d.getUTCMonth() - i * 3);
    else if (period === "year") d.setUTCFullYear(d.getUTCFullYear() - i);
    keys.push(bucketKey(d, period));
  }
  return keys;
}

export default function LegacyStatistics() {
  const [authOk, setAuthOk] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setAuthOk(!!data.user && isAdminEmail(data.user.email));
    });
  }, []);

  if (authOk === null) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">Chargement…</div>;
  if (!authOk) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 text-center">
      <p className="text-lg font-medium">Accès réservé à l'administrateur.</p>
      <a href="/"><Button variant="outline">← Retour au test</Button></a>
    </div>
  );

  return <StatsContent />;
}

function StatsContent() {
  const [userName, setUserName] = useState("");

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        const meta = data.user.user_metadata ?? {};
        setUserName((meta.full_name as string) ?? data.user.email ?? "");
      }
    });
  }, []);
  const [period, setPeriod] = useState<Period>("hour");
  const [rows, setRows] = useState<{ visit_date: string; created_at: string }[]>([]);
  const [resultRows, setResultRows] = useState<{ created_at: string; ip_hash: string }[]>([]);
  const [accountRows, setAccountRows] = useState<{ created_at: string }[]>([]);
  const [invitationRows, setInvitationRows] = useState<{ created_at: string }[]>([]);
  const [teamRows, setTeamRows] = useState<{ created_at: string }[]>([]);
  const [teamByUsersRows, setTeamByUsersRows] = useState<{ created_at: string }[]>([]);
  const [binomeClickRows, setBinomeClickRows] = useState<{ created_at: string }[]>([]);
  const [duoReportRows, setDuoReportRows] = useState<{ created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalResults, setTotalResults] = useState<number | null>(null);
  const [totalAccounts, setTotalAccounts] = useState<number | null>(null);
  const [totalInvitations, setTotalInvitations] = useState<number | null>(null);
  const [totalTeams, setTotalTeams] = useState<number | null>(null);
  const [stats, setStats] = useState<StatsPayload>(EMPTY_STATS);
  const [statsError, setStatsError] = useState<string | null>(null);

  const since = useMemo(() => periodSince(period), [period]);
  const [downloads, setDownloads] = useState<DownloadCount[] | "error" | null>(null);
  useEffect(() => {
    let active = true;
    setDownloads(null);
    async function load() {
      const { data } = await supabase.auth.getSession();
      const res = await fetch(`/api/admin/report-downloads?since=${encodeURIComponent(since.toISOString())}`, {
        cache: "no-store", headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const counts: DownloadCount[] = await res.json();
      if (active) setDownloads(counts);
    }
    void load().catch(error => {
      console.error("Chargement des téléchargements impossible", error);
      if (active) setDownloads("error");
    });
    return () => { active = false; };
  }, [since]);
  const downloadCount = (source?: string, format?: string) => Array.isArray(downloads)
    ? downloads.reduce((sum, r) => (!source || r.source === source) && (!format || r.format === format) ? sum + r.total : sum, 0)
    : "—";
  const orientationBuckets = useMemo(() => {
    const config = PERIODS.find((item) => item.key === period)!;
    const keys = new Set(buildBuckets(period, config.buckets));
    if (period !== "hour") {
      // Include the partial first bucket and months skipped by calendar-day overflow.
      const now = new Date();
      for (const date = new Date(since); date <= now; date.setUTCDate(date.getUTCDate() + 1)) {
        keys.add(bucketKey(date, period));
      }
    }
    return [...keys].sort().map((key) => ({ key, label: bucketLabel(key, period) }));
  }, [period, since]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const isoDate = since.toISOString();

      try {
      const [visitsRes, resultsRes, resultsCountRes] = await Promise.all([
        readStatsPages((from, to) => supabase
          .from("visits")
          .select("visit_date, created_at")
          .gte(
            period === "hour" ? "created_at" : "visit_date",
            period === "hour" ? isoDate : isoDate.slice(0, 10),
          )
          .order(period === "hour" ? "created_at" : "visit_date", { ascending: true }).order("id").range(from, to)),
        readStatsPages((from, to) => supabase
          .from("results")
          .select("created_at, ip_hash")
          .gte("created_at", isoDate)
          .not("ip_hash", "like", "manual-invitation-%")
          .order("created_at", { ascending: true }).order("id").range(from, to)),
        supabase.from("results").select("id", { count: "exact", head: true })
          .not("ip_hash", "like", "manual-invitation-%"),
      ]);

      // Ces requêtes peuvent échouer si les tables n'existent pas encore — sans bloquer la page
      const [statsRes, teamsCountRes, teamsRes] = await Promise.all([
        loadStats().then(
          (r) => ({ payload: r, error: null as string | null }),
          (e: unknown) => ({
            payload: EMPTY_STATS,
            error: e instanceof Error ? e.message : String(e),
          }),
        ),
        supabase.from("team_analyses").select("id", { count: "exact", head: true }),
        readStatsPages((from, to) => supabase.from("team_analyses").select("created_at").gte("created_at", isoDate)
          .order("created_at", { ascending: true }).order("id").range(from, to)),
      ]);
      if (resultsCountRes.error || teamsCountRes.error) throw resultsCountRes.error ?? teamsCountRes.error;
      if (statsRes.error) throw new Error(statsRes.error);
      if (cancelled) return;
      const payload = statsRes.payload;
      setStats(payload);
      setStatsError(statsRes.error);
      setRows((visitsRes.data as { visit_date: string; created_at: string }[] | null) ?? []);
      setResultRows((resultsRes.data as { created_at: string; ip_hash: string }[] | null) ?? []);
      setTotalResults(resultsCountRes.count ?? 0);
      setTotalAccounts(payload.users.length);
      setTotalInvitations(payload.invitations.length);
      setTotalTeams((teamsCountRes as { count: number | null }).count ?? 0);
      setAccountRows(payload.users.filter((user) => new Date(user.created_at) >= since));
      setInvitationRows(
        payload.invitations.filter((invitation) => new Date(invitation.created_at) >= since),
      );
      setTeamByUsersRows(
        payload.teamAnalyses
          .filter((row) => Boolean(row.creator_user_id))
          .filter((row) => new Date(row.created_at) >= since),
      );
      setBinomeClickRows(payload.binomeInfoClicks.filter((row) => new Date(row.created_at) >= since));
      setDuoReportRows(payload.duoReportsGenerated.filter((row) => new Date(row.created_at) >= since));
      setTeamRows(((teamsRes as { data: { created_at: string }[] | null }).data) ?? []);
      setLoading(false);
      } catch (error) {
        console.error("Lecture historique incomplète", error);
        if (!cancelled) {
          setStatsError(error instanceof Error ? error.message : "Historique indisponible.");
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period, since]);

  const chartData = useMemo(() => {
    const cfg = PERIODS.find((p) => p.key === period)!;
    const keys = buildBuckets(period, cfg.buckets);
    const visitorsMap = new Map<string, number>();
    const completedMap = new Map<string, number>();
    const accountsMap = new Map<string, number>();
    const invitationsMap = new Map<string, number>();
    const teamsMap = new Map<string, number>();
    const teamsByUsersMap = new Map<string, number>();
    const binomeClicksMap = new Map<string, number>();
    const duoReportsMap = new Map<string, number>();
    keys.forEach((k) => {
      visitorsMap.set(k, 0);
      completedMap.set(k, 0);
      accountsMap.set(k, 0);
      invitationsMap.set(k, 0);
      teamsMap.set(k, 0);
      teamsByUsersMap.set(k, 0);
      binomeClicksMap.set(k, 0);
      duoReportsMap.set(k, 0);
    });
    rows.forEach((r) => {
      const d = period === "hour" ? new Date(r.created_at) : new Date(r.visit_date + "T00:00:00Z");
      const key = bucketKey(d, period);
      if (visitorsMap.has(key)) visitorsMap.set(key, (visitorsMap.get(key) ?? 0) + 1);
    });
    resultRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (completedMap.has(key)) completedMap.set(key, (completedMap.get(key) ?? 0) + 1);
    });
    accountRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (accountsMap.has(key)) accountsMap.set(key, (accountsMap.get(key) ?? 0) + 1);
    });
    invitationRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (invitationsMap.has(key)) invitationsMap.set(key, (invitationsMap.get(key) ?? 0) + 1);
    });
    teamRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (teamsMap.has(key)) teamsMap.set(key, (teamsMap.get(key) ?? 0) + 1);
    });
    teamByUsersRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (teamsByUsersMap.has(key)) teamsByUsersMap.set(key, (teamsByUsersMap.get(key) ?? 0) + 1);
    });
    binomeClickRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (binomeClicksMap.has(key)) binomeClicksMap.set(key, (binomeClicksMap.get(key) ?? 0) + 1);
    });
    duoReportRows.forEach((r) => {
      const d = new Date(r.created_at);
      const key = bucketKey(d, period);
      if (duoReportsMap.has(key)) duoReportsMap.set(key, (duoReportsMap.get(key) ?? 0) + 1);
    });
    return keys.map((k) => ({
      label: bucketLabel(k, period),
      visitors: visitorsMap.get(k) ?? 0,
      completed: completedMap.get(k) ?? 0,
      accounts: accountsMap.get(k) ?? 0,
      invitations: invitationsMap.get(k) ?? 0,
      teams: teamsMap.get(k) ?? 0,
      teamsByUsers: teamsByUsersMap.get(k) ?? 0,
      binomeClicks: binomeClicksMap.get(k) ?? 0,
      duoReports: duoReportsMap.get(k) ?? 0,
    }));
  }, [
    rows,
    resultRows,
    accountRows,
    invitationRows,
    teamRows,
    teamByUsersRows,
    binomeClickRows,
    duoReportRows,
    period,
  ]);

  const pageData = useMemo(() => {
    const cfg = PERIODS.find((p) => p.key === period)!;
    const keys = buildBuckets(period, cfg.buckets);
    const maps = new Map<string, Map<string, number>>();
    for (const page of TRACKED_PAGES) {
      for (const kind of ["visit", "start", "report"]) {
        maps.set(`${page}:${kind}`, new Map(keys.map((k) => [k, 0])));
      }
    }
    const totals = new Map<string, number>();
    stats.pageEvents.forEach((e) => {
      const d = new Date(e.created_at);
      if (d < since) return;
      const id = `${e.page}:${e.kind}`;
      totals.set(id, (totals.get(id) ?? 0) + 1);
      const map = maps.get(id);
      const key = bucketKey(d, period);
      if (map?.has(key)) map.set(key, (map.get(key) ?? 0) + 1);
    });
    const series = keys.map((k) => ({
      label: bucketLabel(k, period),
      duoVisit: maps.get("duo:visit")!.get(k) ?? 0,
      duoStart: maps.get("duo:start")!.get(k) ?? 0,
      duoReport: maps.get("duo:report")!.get(k) ?? 0,
      apelVisit: maps.get("apel:visit")!.get(k) ?? 0,
      apelStart: maps.get("apel:start")!.get(k) ?? 0,
      apelReport: maps.get("apel:report")!.get(k) ?? 0,
      scoutVisit: maps.get("scout:visit")!.get(k) ?? 0,
      scoutStart: maps.get("scout:start")!.get(k) ?? 0,
      scoutReport: maps.get("scout:report")!.get(k) ?? 0,
    }));
    return { series, totals };
  }, [stats.pageEvents, since, period]);

  const totalVisitors = chartData.reduce((a, b) => a + b.visitors, 0);
  const totalCompleted = chartData.reduce((a, b) => a + b.completed, 0);
  const periodAccounts = chartData.reduce((a, b) => a + b.accounts, 0);
  const periodInvitations = chartData.reduce((a, b) => a + b.invitations, 0);
  const periodTeamsByUsers = chartData.reduce((a, b) => a + b.teamsByUsers, 0);

  const parentMap = useMemo(() => buildParentMap(stats), [stats]);
  const viral = useMemo(
    () => computeVirality(stats, since, parentMap),
    [stats, since, parentMap],
  );
  const viralAllTime = useMemo(
    () => computeVirality(stats, new Date(0), parentMap),
    [stats, parentMap],
  );
  const verdict = kVerdict(viral.k);

  const funnel = useMemo(() => {
    const steps = [
      { label: "Visiteurs uniques", value: totalVisitors },
      { label: "Tests terminés", value: viral.completed },
      { label: "Invitations émises", value: viral.invitationsSent },
      { label: "Invitations acceptées", value: viral.invitationsAccepted },
      { label: "Analyses collectives", value: viral.teamAnalyses },
    ];
    return steps.map((step, i) => {
      const previous = i === 0 ? null : steps[i - 1].value;
      const rate = previous && previous > 0 ? step.value / previous : null;
      const width = totalVisitors > 0 ? Math.max(step.value / totalVisitors, 0.02) : 0;
      return { ...step, rate, width };
    });
  }, [totalVisitors, viral]);

  if (statsError) return <p role="alert" className="rounded border border-red-300 bg-red-50 p-4">Historique indisponible : {statsError}. Aucun compteur incomplet n'est affiché.</p>;
  return (
    <div className="min-h-screen bg-background">
      <NavBar />
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-muted-foreground">
              Statistiques
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              Fréquentation du site
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{userName}</span>
            <a href="/">
              <Button variant="outline" size="sm">
                ← Retour au test
              </Button>
            </a>
            <Button variant="outline" size="sm" onClick={async () => {
              await supabase.auth.signOut();
              window.location.href = "/";
            }}>
              Déconnexion
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            {PERIODS.map((p) => (
              <Button
                key={p.key}
                size="sm"
                variant={period === p.key ? "default" : "outline"}
                onClick={() => setPeriod(p.key)}
              >
                {p.label}
              </Button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-6 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">
                IP-jours enregistrés (période)
              </div>
              <div className="text-2xl font-semibold tabular-nums">{totalVisitors}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Résultats enregistrés (période)
              </div>
              <div className="text-2xl font-semibold tabular-nums text-green-600">
                {totalCompleted}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Tests complétés (total)
              </div>
              <div className="text-2xl font-semibold tabular-nums">
                {totalResults ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Comptes créés (période)
              </div>
              <div className="text-2xl font-semibold tabular-nums text-blue-600">
                {periodAccounts}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Comptes créés (total)
              </div>
              <div className="text-2xl font-semibold tabular-nums">
                {totalAccounts ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Invitations envoyées (période)
              </div>
              <div className="text-2xl font-semibold tabular-nums text-yellow-600">
                {periodInvitations}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Invitations envoyées (total)
              </div>
              <div className="text-2xl font-semibold tabular-nums">
                {totalInvitations ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">
                Tests collectifs générés (période)
              </div>
              <div className="text-2xl font-semibold tabular-nums text-fuchsia-600">
                {periodTeamsByUsers}
              </div>
            </div>
          </div>

          <div className="mt-6 h-80 w-full">
            {loading ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Chargement…
              </div>
            ) : chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Aucune visite enregistrée sur cette période.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartData}
                  margin={{ top: 10, right: 20, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11 }}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11 }}
                    width={30}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="visitors"
                    stroke="oklch(0.55 0.15 250)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Visiteurs uniques"
                  />
                  <Line
                    type="monotone"
                    dataKey="completed"
                    stroke="oklch(0.55 0.18 145)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Tests complétés"
                  />
                  <Line
                    type="monotone"
                    dataKey="accounts"
                    stroke="oklch(0.58 0.18 230)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Comptes créés"
                  />
                  <Line
                    type="monotone"
                    dataKey="invitations"
                    stroke="oklch(0.65 0.18 85)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Invitations envoyées"
                  />
                  <Line
                    type="monotone"
                    dataKey="teamsByUsers"
                    stroke="oklch(0.62 0.22 340)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Tests collectifs générés (Mon Espace)"
                  />
                  <Line
                    type="monotone"
                    dataKey="binomeClicks"
                    stroke="oklch(0.6 0.2 25)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Clics « Comment ça marche avec un binôme »"
                  />
                  <Line
                    type="monotone"
                    dataKey="duoReports"
                    stroke="oklch(0.55 0.2 300)"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    name="Rapports de binôme générés (sans compte)"
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-semibold">Téléchargements de rapports</h2>
          <p className="text-sm text-muted-foreground">PDF et images · {PERIOD_LABELS[period]}. Chaque téléchargement déclenché compte, même pour un rapport déjà téléchargé.</p>
          {downloads === "error" ? <p role="alert">Compteurs indisponibles. Vérifiez la connexion et la migration Supabase 20261119160000_report_downloads.sql.</p>
            : !downloads ? <p role="status">Chargement…</p>
            : <table className="mt-4 w-full text-left text-sm tabular-nums">
                <thead><tr><th>Page de téléchargement</th><th>PDF</th><th>Images</th><th>Total</th></tr></thead>
                <tbody>{Object.entries(downloadLabels).map(([source, label]) => (
                  <tr key={source}><th scope="row" className="py-1 font-normal">{label}</th>
                    <td>{downloadCount(source, "pdf")}</td><td>{downloadCount(source, "png")}</td><td>{downloadCount(source)}</td></tr>
                ))}</tbody>
                <tfoot className="border-t font-semibold"><tr><th scope="row">Toutes les pages</th>
                  <td>{downloadCount(undefined, "pdf")}</td><td>{downloadCount(undefined, "png")}</td><td>{downloadCount()}</td></tr></tfoot>
              </table>}
        </Card>
        {(
          [
            { page: "duo", title: "Page /duo (test à deux)", prefix: "duo", color: "oklch(0.55 0.2 300)" },
            { page: "apel", title: "Page /apel (bureau APEL)", prefix: "apel", color: "oklch(0.5 0.1 195)" },
            { page: "scout", title: "Scouts : fréquentation du parcours", prefix: "scout", color: "oklch(0.45 0.12 245)" },
          ] as const
        ).map((p) => (
          <Card key={p.page} className="p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold tracking-tight">{p.title}</h2>
              <span className="text-xs text-muted-foreground">
                Visiteurs uniques par jour · {PERIOD_LABELS[period]}
              </span>
            </div>
            {!stats.pageEventsReady && (
              <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                La table de suivi des pages n'existe pas encore : appliquez la migration
                20260920090000_page_events.sql dans Supabase.
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {(
                [
                  ["visit", "Visites"],
                  ["start", "Tests démarrés"],
                  ["report", p.page === "scout" ? "Rapports de maîtrise générés" : "Rapports générés"],
                ] as const
              ).map(([kind, label]) => {
                const n = pageData.totals.get(`${p.page}:${kind}`) ?? 0;
                const visits = pageData.totals.get(`${p.page}:visit`) ?? 0;
                return (
                  <div key={kind}>
                    <div className="text-xs text-muted-foreground">{label}</div>
                    <div className="text-2xl font-semibold tabular-nums">{n}</div>
                    {kind !== "visit" && visits > 0 && (
                      <div className="text-xs text-muted-foreground">
                        {Math.round((n / visits) * 100)} % des visites
                      </div>
                    )}
                  </div>
                );
              })}
              <div>
                <div className="text-xs text-muted-foreground">Rapports téléchargés</div>
                <div className="text-2xl font-semibold tabular-nums">{downloadCount(p.page)}</div>
              </div>
            </div>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={pageData.series} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={30} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey={`${p.prefix}Visit`} name="Visites" stroke={p.color} strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey={`${p.prefix}Start`} name="Tests démarrés" stroke="oklch(0.6 0.17 60)" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey={`${p.prefix}Report`} name={p.page === "scout" ? "Rapports de maîtrise générés" : "Rapports générés"} stroke="oklch(0.55 0.18 145)" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Card>
        ))}

        <OrientationStatistics
          since={since}
          periodLabel={PERIOD_LABELS[period]}
          buckets={orientationBuckets}
          bucket={(date) => bucketKey(date, period)}
        />

        <Card className="p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Viralité</h2>
            <span className="text-xs text-muted-foreground">
              Période sélectionnée : {PERIOD_LABELS[period]} · comparatif depuis le début
            </span>
          </div>

          {statsError && (
            <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Les données de viralité n'ont pas pu être chargées ({statsError}). Les valeurs
              ci-dessous sont à 0 et ne reflètent pas la réalité.
            </div>
          )}

          <div
            className={`mt-4 rounded-lg border p-4 ${
              verdict.tone === "viral"
                ? "border-green-300 bg-green-50"
                : verdict.tone === "near"
                  ? "border-yellow-300 bg-yellow-50"
                  : verdict.tone === "low"
                    ? "border-orange-300 bg-orange-50"
                    : "border-border bg-muted/40"
            }`}
          >
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <div>
                <div className="text-xs uppercase tracking-widest text-muted-foreground">
                  Coefficient viral K
                </div>
                <div className="text-4xl font-semibold tabular-nums">
                  {viral.k.toFixed(2)}
                </div>
              </div>
              <div className="pb-1 text-sm">
                <div className="font-medium">{verdict.label}</div>
                <div className="text-xs text-muted-foreground">
                  K = invitations par participant × taux d'acceptation. La propagation
                  s'auto-entretient à partir de K = 1.
                </div>
              </div>
              <div className="pb-1 text-xs text-muted-foreground">
                Depuis le début : <span className="tabular-nums">{viralAllTime.k.toFixed(2)}</span>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-8">
            {[
              {
                label: "Invitations par participant",
                value: viral.invitationsPerParticipant.toFixed(2),
                all: viralAllTime.invitationsPerParticipant.toFixed(2),
              },
              {
                label: "Taux d'acceptation",
                value: formatPercent(viral.acceptanceRate),
                all: formatPercent(viralAllTime.acceptanceRate),
              },
              {
                label: "Inviteurs distincts",
                value: String(viral.distinctInviters),
                all: String(viralAllTime.distinctInviters),
              },
              {
                label: "Tests de 2ᵉ génération",
                value: String(viral.secondGeneration),
                all: String(viralAllTime.secondGeneration),
              },
              {
                label: "Liens partagés",
                value: String(viral.shares),
                all: String(viralAllTime.shares),
              },
              {
                label: "Clics « Comment ça marche avec un binôme »",
                value: String(viral.binomeInfoClicks),
                all: String(viralAllTime.binomeInfoClicks),
              },
              {
                label: "Rapports de binôme générés (sans compte)",
                value: String(viral.duoReportsGenerated),
                all: String(viralAllTime.duoReportsGenerated),
              },
              {
                label: "Arrivées via un lien",
                value: String(viral.arrivalsFromLink),
                all: String(viralAllTime.arrivalsFromLink),
              },
            ].map((tile) => (
              <div key={tile.label}>
                <div className="text-xs text-muted-foreground">{tile.label}</div>
                <div className="text-2xl font-semibold tabular-nums">{tile.value}</div>
                <div className="text-[11px] text-muted-foreground">
                  total {tile.all}
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs text-muted-foreground">
            Un test de 2ᵉ génération est un test passé par quelqu'un qu'une personne
            elle-même invitée a fait venir. C'est le seul signal qui prouve que la
            propagation dépasse le cercle initial.
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold tracking-tight">Entonnoir de conversion</h2>
            <span className="text-xs text-muted-foreground">{PERIOD_LABELS[period]}</span>
          </div>

          <div className="mt-4 space-y-3">
            {funnel.map((step) => (
              <div key={step.label}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span>{step.label}</span>
                  <span className="tabular-nums">
                    <span className="font-semibold">{step.value}</span>
                    {step.rate !== null && (
                      <span
                        className={`ml-2 text-xs ${
                          step.rate < 0.1 ? "text-red-600" : "text-muted-foreground"
                        }`}
                      >
                        {formatPercent(step.rate)} de l'étape précédente
                      </span>
                    )}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full rounded-full bg-muted">
                  <div
                    className="h-2 rounded-full bg-primary"
                    style={{ width: `${Math.min(step.width * 100, 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <p className="mt-4 text-xs text-muted-foreground">
            La marche la plus basse indique où l'effort produit le plus d'effet. Un
            pourcentage en rouge signale une étape qui perd plus de neuf personnes sur dix.
          </p>
        </Card>

        <Card className="p-5 text-xs text-muted-foreground">
          <p>
            Comptage anonymisé : chaque adresse IP est hachée (SHA-256 + sel)
            avant stockage, ce qui permet d'identifier un visiteur unique par
            jour sans conserver son IP réelle. Les résultats de test sont
            également associés à ce hash.
          </p>
        </Card>

        <div className="flex justify-center pt-2">
          <Link to="/admin">
            <Button variant="outline" size="sm">
              Page d'administration →
            </Button>
          </Link>
        </div>
      </main>
    </div>
  );
}
