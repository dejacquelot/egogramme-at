import { z } from "zod";

export const JOURNEYS = ["solo", "duo", "apel", "scout", "orientation", "equipe", "famille"] as const;
export type Journey = (typeof JOURNEYS)[number];
export const usageLabels = {
  solo: "Individuel",
  duo: "Couple",
  apel: "APEL",
  scout: "Scouts",
  orientation: "Orientation",
  equipe: "Équipe",
  famille: "Famille",
  espace: "Mon espace",
  admin: "Administration",
  stats: "Statistiques",
  playbook: "Playbook",
  confidentialite: "Confidentialité",
  other: "Autre page",
  unknown: "Origine non connue",
} as const;
export const pageSchema = z.enum([
  ...JOURNEYS,
  "espace",
  "admin",
  "stats",
  "playbook",
  "confidentialite",
  "other",
]);
export const reportContextSchema = z
  .object({
    origin: z.enum([...JOURNEYS, "unknown"]),
    report_kind: z.enum(["individual", "collective", "notebook"]),
    report_id: z.string().uuid().nullable(),
    journey_id: z.string().uuid().nullable(),
  })
  .strict();
export type ReportContext = z.infer<typeof reportContextSchema>;
export const usageEventSchema = z
  .object({
    id: z.string().uuid(),
    version: z.literal(2),
    navigation_id: z.string().uuid(),
    page: pageSchema,
    internal: z.boolean(),
    kind: z.enum([
      "page_view",
      "started",
      "resumed",
      "block_completed",
      "test_completed",
      "ai_requested",
      "ai_completed",
      "ai_failed",
      "download",
    ]),
    journey_id: z.string().uuid().nullable(),
    origin: z.enum([...JOURNEYS, "unknown"]),
    participants: z.number().int().min(1).max(20).nullable(),
    block: z.number().int().min(1).max(6).nullable(),
    report_id: z.string().uuid().nullable(),
    report_kind: z.enum(["individual", "collective", "notebook"]).nullable(),
    format: z.enum(["pdf", "png"]).nullable(),
    attempt_id: z.string().uuid().nullable(),
    duration_ms: z.number().int().min(0).max(2_147_483_647).nullable(),
  })
  .strict()
  .superRefine((event, ctx) => {
    const test = ["started", "resumed", "block_completed", "test_completed"].includes(event.kind);
    const ai = event.kind.startsWith("ai_");
    const terminal = event.kind === "ai_completed" || event.kind === "ai_failed";
    const invalid =
      (test && (!event.journey_id || event.origin === "unknown" || !event.participants)) ||
      (!test && event.participants !== null) ||
      (event.kind === "block_completed") !== (event.block !== null) ||
      ai !== (event.attempt_id !== null) ||
      terminal !== (event.duration_ms !== null) ||
      (ai || event.kind === "download") !== (event.report_kind !== null) ||
      (ai && !event.report_id) ||
      (!ai && event.kind !== "download" && event.report_id !== null) ||
      (event.kind === "download") !== (event.format !== null) ||
      (event.kind === "page_view" && (event.journey_id !== null || event.origin !== "unknown"));
    if (invalid)
      ctx.addIssue({ code: "custom", message: "Métadonnées incompatibles avec l'événement." });
  });
export type UsageEvent = z.infer<typeof usageEventSchema>;
export type UsageRow = UsageEvent & { created_at: string; audience: "public" | "internal" };
export const DAY = 86400_000;
export const RETENTION_DAYS = 90;
