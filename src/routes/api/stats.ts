import { createFileRoute } from "@tanstack/react-router";
import { isAdminEmail } from "@/lib/admin-config";
import { readStatsPages as pages } from "@/lib/stats-pagination";

/**
 * Données brutes de la page statistiques, viralité comprise.
 *
 * Route API classique plutôt que server function : la couche `/_serverFn/*`
 * s'est révélée non fiable en production, et `listAdminStatsData` était appelée
 * avec un repli silencieux qui affichait 0 au lieu de signaler l'échec.
 */

const json = (body: unknown, init?: ResponseInit) => {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  return Response.json(body, { ...init, headers });
};

export const Route = createFileRoute("/api/stats")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
        if (!token) return json({ error: "Authentification requise" }, { status: 401 });
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: user, error: userError } = await supabaseAdmin.auth.getUser(token);
          if (userError || !user.user?.email_confirmed_at || !isAdminEmail(user.user.email))
            return json({ error: "Accès réservé" }, { status: 403 });

          const users: { created_at: string }[] = [];
          for (let page = 1; ; page++) {
            const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
            if (error) throw error;
            users.push(...data.users.map(u => ({ created_at: u.created_at })));
            if (data.users.length < 1000) break;
            if (page >= 100) throw new Error("Historique des comptes trop volumineux");
          }

          const [invRes, resRes, taRes, shareRes, binomeInfoRes, duoReportsRes, pageEventsRes] = await Promise.all([
            pages((from, to) => supabaseAdmin
              .from("invitations")
              .select("id, created_at, status, inviter_user_id, inviter_result_id, result_id")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("results")
              .select("id, created_at, referred_by")
              .not("ip_hash", "like", "manual-invitation-%")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("team_analyses")
              .select("id, created_at, creator_user_id")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("share_events")
              .select("id, created_at")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("binome_info_clicks")
              .select("id, created_at")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("duo_reports_generated")
              .select("id, created_at")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
            pages((from, to) => supabaseAdmin
              .from("page_events")
              .select("created_at, page, kind")
              .order("created_at", { ascending: true })
              .order("id").range(from, to)),
          ]);

          return json({
            ok: true,
            // Volontairement sans identifiant ni donnée nominative : seules les
            // dates sont nécessaires aux courbes et au calcul de viralité.
            users,
            invitations: invRes.data ?? [],
            results: resRes.data ?? [],
            teamAnalyses: taRes.data ?? [],
            shareEvents: shareRes.data ?? [],
            binomeInfoClicks: binomeInfoRes.data ?? [],
            duoReportsGenerated: duoReportsRes.data ?? [],
            pageEvents: pageEventsRes.data ?? [],
            pageEventsReady: true,
          });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          console.error("api/stats error", message);
          return json({ ok: false, error: "Historique indisponible ou incomplet. Vérifiez les tables historiques." }, { status: 503 });
        }
      },
    },
  },
});
