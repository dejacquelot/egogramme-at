import { supabase } from "@/integrations/supabase/client";
import { DAY, JOURNEYS, type Journey, type ReportContext, type UsageEvent } from "./usage-schema";

const PREFIX = "egogramme_usage_v2";
export const USAGE_CHOICE = `${PREFIX}_choice`;
const records = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, UsageEvent>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function usageAllowed() {
  if (typeof window === "undefined" || navigator.doNotTrack === "1") return false;
  try {
    return localStorage.getItem(USAGE_CHOICE) === "yes";
  } catch {
    return false;
  }
}

export function setUsageChoice(allow: boolean) {
  if (allow && usageAllowed()) return;
  pending.clear();
  records.clear();
  navigation = { id: "", last: 0 };
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    sessionStorage.removeItem(PREFIX);
    localStorage.setItem(USAGE_CHOICE, allow ? "yes" : "no");
  } catch (error) {
    console.warn("Choix statistique non sauvegardé", error);
  }
  window.dispatchEvent(new Event("usage-choice"));
}

function read<T>(key: string): T | undefined {
  const cached = records.get(key);
  if (cached && cached.expires > Date.now()) return cached.value as T;
  records.delete(key);
  try {
    const raw = localStorage.getItem(`${PREFIX}_${key}`);
    if (!raw) return;
    const entry = JSON.parse(raw);
    if (entry.expires <= Date.now()) {
      localStorage.removeItem(`${PREFIX}_${key}`);
      return;
    }
    records.set(key, entry);
    return entry.value as T;
  } catch (error) {
    console.warn("Reprise statistique indisponible", error);
  }
}

function write(key: string, value: unknown) {
  const entry = { expires: Date.now() + 90 * DAY, value };
  records.set(key, entry);
  try {
    localStorage.setItem(`${PREFIX}_${key}`, JSON.stringify(entry));
  } catch (error) {
    console.warn("Sauvegarde statistique indisponible", error);
  }
}

export function usagePage(
  path = typeof location === "undefined" ? "/" : location.pathname,
): UsageEvent["page"] {
  const page = path.replace(/^\/|\/$/g, "");
  if (!page) return "solo";
  if (JOURNEYS.some((j) => j === page)) return page as Journey;
  if (page === "mon-espace") return "espace";
  if (["admin", "utilisateurs"].includes(page)) return "admin";
  if (page.startsWith("stats")) return "stats";
  if (page === "playbook" || page === "confidentialite") return page;
  return "other";
}

let navigation = { id: "", last: 0 };
function navigationId() {
  try {
    const raw = sessionStorage.getItem(PREFIX);
    if (raw) navigation = JSON.parse(raw);
  } catch (error) {
    console.warn("Session statistique en mémoire seulement", error);
  }
  if (!navigation.id || Date.now() - navigation.last > 30 * 60_000)
    navigation.id = crypto.randomUUID();
  navigation.last = Date.now();
  try {
    sessionStorage.setItem(PREFIX, JSON.stringify(navigation));
  } catch (error) {
    console.warn("Session statistique non persistée", error);
  }
  return navigation.id;
}

export function usageEmit(kind: UsageEvent["kind"], meta: Partial<UsageEvent> = {}) {
  if (!usageAllowed()) return;
  const page = usagePage();
  const event: UsageEvent = {
    version: 2,
    id: crypto.randomUUID(),
    navigation_id: navigationId(),
    page,
    internal: location.hostname === "localhost" || location.hostname === "127.0.0.1",
    kind,
    journey_id: null,
    origin: "unknown",
    participants: null,
    block: null,
    report_id: null,
    report_kind: null,
    format: null,
    attempt_id: null,
    duration_ms: null,
    ...meta,
  };
  pending.set(event.id, event);
  if (!timer)
    timer = setTimeout(() => {
      timer = undefined;
      void flushUsage();
    }, 150);
}

export async function flushUsage() {
  if (!usageAllowed() || !pending.size) return;
  const batch = [...pending.values()].slice(0, 20);
  batch.forEach((e) => pending.delete(e.id));
  try {
    const { data } = await supabase.auth.getSession();
    if (!usageAllowed()) return;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch("/api/public/usage", {
          method: "POST",
          keepalive: true,
          headers: {
            "Content-Type": "application/json",
            ...(data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}),
          },
          body: JSON.stringify(batch),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        break;
      } catch (error) {
        if (attempt === 1) throw error;
        await new Promise((resolve) => setTimeout(resolve, 600));
        if (!usageAllowed()) return;
      }
    }
  } catch (error) {
    console.warn("Événements statistiques non enregistrés", error);
  }
  if (pending.size) void flushUsage();
}

type JourneyState = {
  id: string;
  started: boolean;
  baseline: number;
  block: number;
  complete: boolean;
};
export function usageRestore(origin: Journey, answered: number, synchronize = false) {
  if (!usageAllowed()) return;
  const previous = read<JourneyState>(`journey_${origin}`);
  if (previous) {
    if (synchronize || !previous.started) {
      previous.block = Math.max(previous.block, Math.floor(answered / 10));
      previous.complete ||= answered === 60;
      if (!previous.started) previous.baseline = Math.max(previous.baseline, answered);
      write(`journey_${origin}`, previous);
    }
    return;
  }
  const state: JourneyState = {
    id: crypto.randomUUID(),
    started: false,
    baseline: answered,
    block: Math.floor(answered / 10),
    complete: answered === 60,
  };
  write(`journey_${origin}`, state);
}
export function usageReset(origin: Journey) {
  if (!usageAllowed()) return;
  write(`journey_${origin}`, {
    id: crypto.randomUUID(),
    started: false,
    baseline: 0,
    block: 0,
    complete: false,
  } satisfies JourneyState);
}
export function usageProgress(origin: Journey, answered: number, participants = 1) {
  if (!usageAllowed()) return;
  usageRestore(origin, 0);
  const state = read<JourneyState>(`journey_${origin}`)!;
  const meta = { origin, journey_id: state.id, participants };
  if (!state.started) {
    usageEmit(state.baseline > 0 ? "resumed" : "started", meta);
    state.started = true;
  }
  const block = Math.floor(answered / 10);
  for (let n = state.block + 1; n <= block; n++)
    usageEmit("block_completed", { ...meta, block: n });
  state.block = Math.max(state.block, block);
  if (answered === 60 && !state.complete) {
    usageEmit("test_completed", meta);
    state.complete = true;
  }
  write(`journey_${origin}`, state);
}

export function newUsageReport(
  origin: ReportContext["origin"],
  kind: ReportContext["report_kind"],
): ReportContext {
  const journey =
    origin !== "unknown" && usageAllowed() ? read<JourneyState>(`journey_${origin}`) : undefined;
  return {
    origin,
    report_kind: kind,
    report_id: crypto.randomUUID(),
    journey_id: journey?.id ?? null,
  };
}

// The digest is a local lookup key only. No text, score, name or digest is sent.
async function reportKey(text: string, kind: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${kind}:${text}`));
  return `report_${Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
export async function rememberUsageReport(text: string, context: ReportContext) {
  if (!usageAllowed()) return;
  const key = await reportKey(text, context.report_kind);
  if (usageAllowed()) write(key, context);
}
export async function findUsageReport(
  text: string,
  kind: ReportContext["report_kind"],
): Promise<ReportContext> {
  if (usageAllowed()) {
    const saved = read<ReportContext>(await reportKey(text, kind));
    if (saved) return saved;
  }
  // Legacy/untracked report: do not invent an origin or a globally distinct identity.
  return { origin: "unknown", report_kind: kind, report_id: null, journey_id: null };
}
export async function usageDownload(
  text: string,
  kind: ReportContext["report_kind"],
  format: "pdf" | "png",
) {
  if (!usageAllowed()) return;
  const page = usagePage();
  try {
    usageEmit("download", { ...(await findUsageReport(text, kind)), format, page });
  } catch (error) {
    console.warn("Suivi du téléchargement non enregistré", error);
  }
}
export function usageStoredDownload(
  url: string,
  kind: ReportContext["report_kind"],
  format: "pdf" | "png",
) {
  const marker = url.match(
    /\/v2-(solo|duo|apel|scout|orientation|equipe|unknown)-(individual|collective|notebook)-([0-9a-f-]{36})\/(?:j-([0-9a-f-]{36})\/)?/,
  );
  usageEmit("download", {
    origin: marker ? (marker[1] as ReportContext["origin"]) : "unknown",
    report_kind: kind,
    report_id: marker?.[3] ?? null,
    journey_id: marker?.[4] ?? null,
    format,
  });
}
