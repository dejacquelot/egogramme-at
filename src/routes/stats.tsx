import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isAdminEmail } from "@/lib/admin-config";
import { NavBar } from "@/components/nav-bar";
import { Button } from "@/components/ui/button";
import { UsageCharts } from "@/components/usage-charts";
import { usageLabels } from "@/lib/usage-schema";
import type { UsagePayload } from "@/lib/usage-aggregate";

const Legacy = lazy(() => import("@/components/legacy-statistics"));
export const Route = createFileRoute("/stats")({
  head: () => ({
    meta: [
      { title: "Statistiques des parcours — Égogramme" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Statistics,
});
const count = (n: number) => n.toLocaleString("fr-FR");
const reportLabel = (kind: string | null) =>
  kind === "collective" ? "Collectif" : kind === "notebook" ? "Carnet" : "Individuel";
function DataTable({
  caption,
  headers,
  rows,
}: {
  caption: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-white">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length ? (
            rows.map((row, i) => (
              <tr key={i}>
                {row.map((value, j) =>
                  j === 0 ? (
                    <th scope="row" key={j} className="whitespace-nowrap px-4 py-3 font-medium">
                      {value}
                    </th>
                  ) : (
                    <td key={j} className="px-4 py-3 tabular-nums">
                      {value}
                    </td>
                  ),
                )}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={headers.length} className="px-4 py-6 text-slate-500">
                Aucun événement observé sur cette période.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
function Statistics() {
  const [auth, setAuth] = useState<"loading" | "admin" | "denied">("loading");
  const [days, setDays] = useState("30");
  const [audience, setAudience] = useState("public");
  const [tab, setTab] = useState("current");
  const [payload, setPayload] = useState<UsagePayload | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active)
          setAuth(
            data.user?.email_confirmed_at && isAdminEmail(data.user.email) ? "admin" : "denied",
          );
      })
      .catch(() => {
        if (active) setAuth("denied");
      });
    const { data } = supabase.auth.onAuthStateChange(() => {
      supabase.auth.getUser().then(({ data }) => {
        if (active)
          setAuth(
            data.user?.email_confirmed_at && isAdminEmail(data.user.email) ? "admin" : "denied",
          );
      });
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    if (auth !== "admin" || tab !== "current") return;
    const abort = new AbortController();
    setPayload(null);
    setError("");
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const response = await fetch(`/api/admin/usage?days=${days}&audience=${audience}`, {
          headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
          signal: abort.signal,
        });
        const json = await response.json().catch(() => null);
        if (!response.ok)
          throw new Error(json?.error ?? `Accès aux statistiques impossible (${response.status}).`);
        if (!abort.signal.aborted) setPayload(json);
      } catch (failure) {
        if (!abort.signal.aborted)
          setError(failure instanceof Error ? failure.message : "Statistiques indisponibles.");
      }
    })();
    return () => abort.abort();
  }, [auth, days, audience, tab, refresh]);
  if (auth === "loading")
    return (
      <p className="p-8" role="status">
        Vérification de l'accès…
      </p>
    );
  if (auth === "denied")
    return (
      <main className="p-8">
        <h1 className="text-xl font-semibold">Accès réservé à l'administrateur</h1>
        <a href="/" className="underline">
          Retour au test
        </a>
      </main>
    );
  const metrics = payload?.current;
  const cards = [
    ["sessions", "Sessions de navigation"],
    ["starts", "Séances démarrées"],
    ["completed", "Séances terminées"],
    ["reports", "Rapports IA produits"],
    ["pdf", "Exports PDF"],
  ] as const;
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <NavBar />
      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-8">
        <header className="space-y-3">
          <p className="text-sm font-medium text-slate-500">Administration · Mesure des usages</p>
          <h1 className="text-3xl font-semibold tracking-tight">Du test au rapport</h1>
          <p className="max-w-3xl text-slate-600">
            Où les séances progressent-elles, et quels rapports sont réellement exportés ? Les
            chiffres décrivent les actions observées, pas leurs causes.
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Modèle statistique">
            <Button
              variant={tab === "current" ? "default" : "outline"}
              onClick={() => setTab("current")}
            >
              Parcours unifiés
            </Button>
            <Button
              variant={tab === "legacy" ? "default" : "outline"}
              onClick={() => setTab("legacy")}
            >
              Ancien historique
            </Button>
          </div>
        </header>
        {tab === "legacy" ? (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold">Ancien modèle — non comparable</h2>
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
              Les anciens compteurs par IP et par jour ne sont ni des personnes uniques ni des
              séances. Les résultats sauvegardés ne sont pas des fins de test. Aucun événement
              manquant n'est reconstitué. Les données opérationnelles historiques peuvent encore
              évoluer ; elles ne s'ajoutent jamais aux indicateurs unifiés.
            </p>
            <Suspense fallback={<p>Chargement de l'historique…</p>}>
              <Legacy />
            </Suspense>
          </section>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-4">
              <label className="grid gap-1 text-sm">
                Période
                <select
                  className="rounded border bg-white p-2"
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                >
                  <option value="7">7 derniers jours</option>
                  <option value="30">30 derniers jours</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Population
                <select
                  className="rounded border bg-white p-2"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                >
                  <option value="public">Public (hors administration)</option>
                  <option value="internal">Administration et essais locaux</option>
                </select>
              </label>
              <Button variant="outline" onClick={() => setRefresh((n) => n + 1)}>
                Actualiser
              </Button>
            </div>
            {error ? (
              <div role="alert" className="rounded border border-red-300 bg-red-50 p-4">
                {error} Aucun zéro de remplacement n'est affiché.
              </div>
            ) : !payload || !metrics ? (
              <p role="status">Chargement des événements…</p>
            ) : (
              <>
                <section
                  aria-label="Couverture"
                  className="space-y-2 border-l-4 border-slate-400 pl-4 text-sm text-slate-600"
                >
                  <p>
                    Du {new Date(payload.since).toLocaleString("fr-FR")} au{" "}
                    {new Date(payload.until).toLocaleString("fr-FR")}. Collecte activée le{" "}
                    {new Date(payload.activatedAt).toLocaleString("fr-FR")}.
                  </p>
                  <p>
                    Tous les navigateurs sont comptés par défaut, sauf refus explicite de la mesure
                    d'audience, blocages et échecs réseau. Une session expire après 30 minutes d'inactivité, par
                    onglet ; ce n'est pas une personne unique. Conservation : 90 jours.
                  </p>
                  {!payload.comparisonComplete && (
                    <p className="font-medium text-amber-800">
                      Historique encore insuffisant : la comparaison à la période précédente n'est
                      pas disponible.
                    </p>
                  )}
                </section>
                <section
                  className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"
                  aria-label="Vue d'ensemble"
                >
                  {cards.map(([key, label]) => (
                    <div key={key} className="rounded-lg border bg-white p-5">
                      <h2 className="text-sm text-slate-600">{label}</h2>
                      <p className="mt-2 text-3xl font-semibold tabular-nums">
                        {count(metrics.summary[key])}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        {payload.comparisonComplete
                          ? `Période précédente : ${count(payload.previous.summary[key])} · écart ${metrics.summary[key] - payload.previous.summary[key] > 0 ? "+" : ""}${count(metrics.summary[key] - payload.previous.summary[key])}`
                          : "Comparaison non disponible"}
                      </p>
                    </div>
                  ))}
                </section>
                <UsageCharts metrics={metrics} />
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Les six parcours</h2>
                  <p className="text-sm text-slate-600">
                    Une séance collective compte une fois ; les participants sont les places
                    sélectionnées au départ, pas des personnes identifiées. Les fins de test et
                    rapports ci-dessous sont des volumes sur la période, pas un taux de conversion.
                  </p>
                  <DataTable
                    caption="Volumes par parcours"
                    headers={[
                      "Parcours",
                      "Sessions de page",
                      "Départs",
                      "Participants",
                      "Reprises héritées",
                      "Tests terminés",
                      "Rapports IA",
                      "PDF",
                    ]}
                    rows={metrics.journeys.map((j) => [
                      usageLabels[j.origin],
                      j.sessions,
                      j.starts,
                      j.participants,
                      j.resumed,
                      j.completed,
                      j.reports,
                      j.pdf,
                    ])}
                  />
                </section>
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Progression des mêmes séances</h2>
                  <p className="text-sm text-slate-600">
                    Séances démarrées sur la période, suivies jusqu'à la borne de lecture. Les blocs
                    sont cumulatifs. Les reprises sans démarrage observé sont exclues. Un arrêt
                    observé n'explique pas sa cause.
                  </p>
                  <DataTable
                    caption="Progression par cohorte"
                    headers={[
                      "Parcours",
                      "Départs",
                      "10",
                      "20",
                      "30",
                      "40",
                      "50",
                      "60 réponses",
                      "Avec rapport IA",
                      "Avec export",
                    ]}
                    rows={metrics.journeys.map((j) => [
                      usageLabels[j.origin],
                      j.starts,
                      ...j.blocks,
                      j.cohortReports,
                      j.cohortDownloads,
                    ])}
                  />
                </section>
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Complétion sous sept jours</h2>
                  <p className="text-sm text-slate-600">
                    Le taux ne porte que sur les séances ayant eu sept jours complets pour terminer.
                    Sur une vue de sept jours, cette cohorte n'est pas encore mûre : choisissez
                    trente jours.
                  </p>
                  <DataTable
                    caption="Cohortes mûres"
                    headers={[
                      "Parcours",
                      "Séances mûres",
                      "Terminées sous 7 j",
                      "Taux",
                      "Trop récentes",
                    ]}
                    rows={metrics.journeys.map((j) => [
                      usageLabels[j.origin],
                      j.mature,
                      j.matureCompleted,
                      j.rate === null ? "Non mesuré" : `${(100 * j.rate).toFixed(1)} %`,
                      j.pendingCohort,
                    ])}
                  />
                </section>
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Rapports téléchargés</h2>
                  <p className="text-sm text-slate-600">
                    {count(metrics.identifiedReportsDownloaded)} rapports identifiés distincts
                    exportés · {count(metrics.unidentifiedDownloads)} actions sans identité de
                    rapport (historique ou suivi absent lors de la génération). Les exports répétés
                    comptent chacun ; les identités peuvent se retrouver sur plusieurs lignes, ne
                    pas additionner les distincts. Le navigateur confirme la création locale ou le
                    clic d'un fichier hébergé, pas sa sauvegarde sur disque.
                  </p>
                  <DataTable
                    caption="Origine, type et lieu des exports"
                    headers={[
                      "Origine du rapport",
                      "Type",
                      "Lieu d'export",
                      "PDF",
                      "PNG",
                      "Rapports identifiés",
                      "Sans identité",
                    ]}
                    rows={metrics.downloads.map((d) => [
                      usageLabels[d.origin],
                      reportLabel(d.kind),
                      usageLabels[d.page],
                      d.pdf,
                      d.png,
                      d.identified,
                      d.unidentified,
                    ])}
                  />
                </section>
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Fiabilité des générations IA</h2>
                  <p className="text-sm text-slate-600">
                    Tentatives demandées sur la période, rapprochées par identifiant. Une issue
                    inconnue peut correspondre à un onglet fermé ou à une perte réseau, pas
                    forcément à un échec IA. La médiane porte sur les tentatives réussies.
                  </p>
                  <DataTable
                    caption="Fiabilité IA par parcours"
                    headers={[
                      "Parcours",
                      "Demandes",
                      "Réussies",
                      "Échouées",
                      "Issue inconnue",
                      "Durée médiane",
                    ]}
                    rows={metrics.ai.map((a) => [
                      usageLabels[a.origin],
                      a.requested,
                      a.completed,
                      a.failed,
                      a.pending,
                      a.medianMs === null ? "Non mesurée" : `${(a.medianMs / 1000).toFixed(1)} s`,
                    ])}
                  />
                </section>
                <section className="space-y-3">
                  <h2 className="text-xl font-semibold">Pages consultées</h2>
                  <p className="text-sm text-slate-600">
                    Toutes les navigations du site sont comptées ; les autres routes sont regroupées
                    sans chemin, paramètre, token ou adresse IP.
                  </p>
                  <DataTable
                    caption="Pages vues"
                    headers={["Page", "Vues", "Sessions"]}
                    rows={metrics.pages.map((p) => [usageLabels[p.page], p.views, p.sessions])}
                  />
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
