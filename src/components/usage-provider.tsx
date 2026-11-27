import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  flushUsage,
  setUsageChoice,
  usageAllowed,
  usageEmit,
  USAGE_CHOICE,
} from "@/lib/usage-client";

export function UsageProvider() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [choice, setChoice] = useState<string | null>("loading");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const refresh = () => {
      try {
        setChoice(localStorage.getItem(USAGE_CHOICE));
      } catch {
        setChoice("unavailable");
      }
    };
    refresh();
    window.addEventListener("usage-choice", refresh);
    window.addEventListener("storage", refresh);
    const flush = () => {
      if (document.visibilityState === "hidden") void flushUsage();
    };
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("usage-choice", refresh);
      window.removeEventListener("storage", refresh);
      document.removeEventListener("visibilitychange", flush);
    };
  }, []);
  useEffect(() => {
    if (usageAllowed()) usageEmit("page_view");
  }, [path, choice]);
  if (choice === "loading") return null;
  return (
    <aside
      aria-label="Choix des statistiques"
      className={`border-t bg-white px-4 py-3 text-sm text-slate-700 ${choice === null || open ? "fixed inset-x-0 bottom-0 z-50 shadow-lg" : ""}`}
    >
      {choice === null || open ? (
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <p className="max-w-2xl">
            Statistiques facultatives : nous comptons les pages, la progression et les exports, sans
            noms, réponses ou scores. Conservation de 90 jours. Le refus ne change pas le test. Le
            signal « Ne pas me suivre » est respecté.
          </p>
          <button
            className="rounded border px-4 py-2"
            onClick={() => {
              setUsageChoice(true);
              setOpen(false);
            }}
          >
            Accepter
          </button>
          <button
            className="rounded border px-4 py-2"
            onClick={() => {
              setUsageChoice(false);
              setOpen(false);
            }}
          >
            Refuser
          </button>
          <a className="underline" href="/confidentialite">
            Détails
          </a>
        </div>
      ) : (
        <button className="underline" onClick={() => setOpen(true)}>
          Préférences statistiques
        </button>
      )}
    </aside>
  );
}
