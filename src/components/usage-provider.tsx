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
  const refused = choice === "no";
  return (
    <aside aria-label="Mesure d'audience" className="border-t bg-white px-4 py-3 text-sm text-slate-600">
      {open ? (
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3">
          <p className="max-w-2xl">
            Mesure d'audience anonyme : nous comptons les pages, la progression et les exports, sans
            noms, réponses, scores ni adresse IP. Conservation de 90 jours.{" "}
            {refused ? "Vous l'avez refusée sur ce navigateur." : "Elle est active."}
          </p>
          <button
            className="rounded border px-4 py-2"
            onClick={() => {
              setUsageChoice(refused);
              setOpen(false);
            }}
          >
            {refused ? "Réactiver la mesure" : "Refuser la mesure d'audience"}
          </button>
          <a className="underline" href="/confidentialite">
            Détails
          </a>
        </div>
      ) : (
        <button className="underline" onClick={() => setOpen(true)}>
          Mesure d'audience
        </button>
      )}
    </aside>
  );
}
