import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin-config";
import { aggregateUsage } from "@/lib/usage-aggregate";
import { DAY, type UsageRow } from "@/lib/usage-schema";

export const Route = createFileRoute("/api/admin/usage")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const headers = { "Cache-Control": "private, no-store" };
        const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
        if (!token) return new Response(null, { status: 401, headers });
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error: authError } = await supabaseAdmin.auth.getUser(token);
          if (authError || !data.user?.email_confirmed_at || !isAdminEmail(data.user.email))
            return new Response(null, { status: 403, headers });
          const params = new URL(request.url).searchParams;
          const days = z.enum(["7", "30"]).safeParse(params.get("days") ?? "7");
          const audience = z
            .enum(["public", "internal"])
            .safeParse(params.get("audience") ?? "public");
          if (!days.success || !audience.success)
            return new Response(null, { status: 400, headers });
          const until = Date.now(),
            since = until - Number(days.data) * DAY,
            previous = since - Number(days.data) * DAY;
          const { data: config, error: configError } = await supabaseAdmin
            .from("usage_config")
            .select("activated_at")
            .single();
          if (configError || !config) throw configError ?? new Error("Configuration absente");
          const events: UsageRow[] = [];
          for (let offset = 0; ; offset += 1000) {
            const { data: page, error } = await supabaseAdmin
              .from("usage_events")
              .select("*")
              .eq("audience", audience.data)
              .gte("created_at", new Date(previous).toISOString())
              .lt("created_at", new Date(until).toISOString())
              .order("created_at")
              .order("id")
              .range(offset, offset + 999);
            if (error || !page) throw error ?? new Error("Événements absents");
            events.push(...page);
            if (page.length < 1000) break;
            if (events.length >= 100000)
              return Response.json(
                { error: "Période trop volumineuse : choisissez 7 jours." },
                { status: 422, headers },
              );
          }
          return Response.json(
            {
              current: aggregateUsage(events, since, until),
              previous: aggregateUsage(events, previous, since),
              activatedAt: config.activated_at,
              since: new Date(since).toISOString(),
              until: new Date(until).toISOString(),
              comparisonComplete: Date.parse(config.activated_at) <= previous,
              audience: audience.data,
            },
            { headers },
          );
        } catch (error) {
          console.error("usage-v2 statistics unavailable", error);
          return Response.json(
            {
              error:
                "Statistiques indisponibles. Vérifiez la migration 20261127140000_usage_v2.sql et la connexion Supabase.",
            },
            { status: 503, headers },
          );
        }
      },
    },
  },
});
