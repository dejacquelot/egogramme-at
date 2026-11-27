import { newUsageReport, rememberUsageReport, usageAllowed, usageEmit, usagePage } from "./usage-client";
import { JOURNEYS, type Journey, type ReportContext } from "./usage-schema";

/**
 * Appelle une route de streaming et invoque `onDelta` avec le texte cumulé
 * à chaque fragment reçu. Renvoie le texte complet à la fin du flux.
 */
export async function streamAnalysis(
  url: string,
  body: unknown,
  onDelta: (fullText: string) => void,
  telemetry?: { origin: ReportContext["origin"]; kind: ReportContext["report_kind"]; completionMarker?: string },
): Promise<string> {
  const page = usagePage();
  const input = body as { mode?: string; workshop?: Journey };
  const origin = telemetry?.origin ?? input?.workshop ?? (JOURNEYS.some(j => j === page) ? page as Journey : "unknown");
  const kind = telemetry?.kind ?? (input?.mode === "collective" || url.includes("team-stream") ? "collective" : "individual");
  const context = newUsageReport(origin, kind);
  const attempt_id = crypto.randomUUID();
  const start = performance.now();
  const observed = usageAllowed();
  if (observed) usageEmit("ai_requested", { ...context, attempt_id });
  try {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok || !res.body) {
    const msg = await res.text().catch(() => "");
    throw new Error(msg || `Erreur ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onDelta(full);
  }
  full += decoder.decode();
  if (full) onDelta(full);
  if (!full.trim() || (telemetry?.completionMarker && !full.trimEnd().endsWith(telemetry.completionMarker)))
    throw new Error("Le rapport IA est incomplet. Réessayez.");
  if (observed) {
    usageEmit("ai_completed", { ...context, attempt_id, duration_ms: Math.round(performance.now() - start) });
    await rememberUsageReport(full, context).catch(error => console.warn("Identité du rapport non sauvegardée", error));
  }
  return full;
  } catch (error) {
    if (observed) usageEmit("ai_failed", { ...context, attempt_id, duration_ms: Math.round(performance.now() - start) });
    throw error;
  }
}
