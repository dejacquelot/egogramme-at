import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { usageEventSchema } from "@/lib/usage-schema";
import { isAdminEmail } from "@/lib/admin-config";

export const Route = createFileRoute("/api/public/usage")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const headers = { "Cache-Control": "no-store" };
        if (
          request.headers.get("origin") &&
          request.headers.get("origin") !== new URL(request.url).origin
        )
          return new Response(null, { status: 403, headers });
        const text = await request.text();
        if (text.length > 24000) return new Response(null, { status: 413, headers });
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return new Response(null, { status: 400, headers });
        }
        const batch = z.array(usageEventSchema).min(1).max(20).safeParse(parsed);
        if (!batch.success) return new Response(null, { status: 400, headers });
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
          let admin = false;
          if (token) {
            const { data, error } = await supabaseAdmin.auth.getUser(token);
            if (error || !data.user) return new Response(null, { status: 401, headers });
            admin = !!data.user.email_confirmed_at && isAdminEmail(data.user.email);
          }
          const { error } = await supabaseAdmin.from("usage_events").upsert(
            batch.data.map((event) => ({
              ...event,
              audience:
                admin || event.internal || ["admin", "stats"].includes(event.page)
                  ? "internal"
                  : "public",
            })),
            { onConflict: "id", ignoreDuplicates: true },
          );
          if (error) throw error;
          return new Response(null, { status: 204, headers });
        } catch (error) {
          console.error("usage-v2 write unavailable", error);
          return new Response(null, { status: 503, headers });
        }
      },
    },
  },
});
