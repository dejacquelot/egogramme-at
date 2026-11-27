import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkdownText } from "@/components/markdown-text";
import { streamAnalysis } from "@/lib/stream-client";
import {
  downloadIndividualReportImage,
  downloadIndividualReportPdf,
  buildIndividualReportUploads,
  type CatKey,
} from "@/lib/team-report";
import { storeReportFiles } from "@/lib/report.functions";
import { usageProgress, usageReset, usageRestore, usageStoredDownload } from "@/lib/usage-client";
import { supabase } from "@/integrations/supabase/client";
import { completeInvitation, linkResultToUser } from "@/lib/invitation.functions";
import { NavBar } from "@/components/nav-bar";
import { isAdminEmail } from "@/lib/admin-config";
import { progressApi } from "@/lib/progress-api";
import { EgogramCard } from "@/components/egogram-card";
import { type CategoryKey } from "@/lib/egogram-categories";
import { DuoNextStep, InviteReturnBanner } from "@/components/duo-next-step";
import { DuoLiveTest } from "@/components/duo-live-test";
import {
  QUESTION_VARIANTS,
  QUESTION_VARIANT_LABELS,
  isQuestionVariantKey,
  type QuestionVariantKey,
} from "@/lib/question-variants";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => ({
    ref: (typeof search.ref === "string" ? search.ref : undefined) as string | undefined,
    inv: (typeof search.inv === "string" ? search.inv : undefined) as string | undefined,
    contexte: (typeof search.contexte === "string" ? search.contexte : undefined) as
      | string
      | undefined,
    duo: (search.duo === "1" || search.duo === 1 ? "1" : undefined) as string | undefined,
  }),
  head: () => ({
    meta: [
      { title: "Test de personnalité gratuit — découvrez votre profil en 5 minutes" },
      {
        name: "description",
        content:
          "Et si vous preniez cinq minutes pour vous ? Explorez votre façon de réagir et d'entrer en relation avec 60 affirmations. Gratuit, sans inscription.",
      },
      { property: "og:title", content: "Test de personnalité gratuit — découvrez votre profil en 5 minutes" },
      {
        property: "og:description",
        content:
          "Et si vous preniez cinq minutes pour vous ? Explorez votre façon de réagir et d'entrer en relation avec 60 affirmations. Gratuit, sans inscription.",
      },
      { property: "og:image", content: "https://egogramme-at.vercel.app/test-individuel-reflection.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://egogramme-at.vercel.app/test-individuel-reflection.jpg" },
    ],
  }),
  component: Index,
});

import { QUESTION_MAPPING as MAPPING } from "@/lib/question-mapping";

const INDIVIDUAL_TEST_CONTRACT =
  "<!-- THESIS: Cinq minutes de recul ouvrent une réflexion, pas un verdict. OWN-WORLD: Lin clair, vert pin, ocre et photographie au naturel; surfaces sobres sans ombres lourdes. STORY: Se reconnaître, répondre librement, puis découvrir son égogramme. FIRST VIEWPORT: Sur mobile, accroche et action avant une photographie compacte; sur ordinateur, la photo à gauche regarde vers le texte et l'action à droite. FORM: Accueil persuasif suivi des 60 affirmations existantes; calcul et parcours inchangés. -->";

const ANSWERS_STORAGE_KEY = "egogramme_answers";
const RELAY_KEY = "egogramme_relay";
const RELAY_TTL_MS = 3 * 60 * 60 * 1000;

function Index() {
  // Read search params from router
  const { ref: routerRef, inv: routerInv, contexte: routerContexte, duo: routerDuo } = Route.useSearch();

  // Auth state
  type UserInfo = { id: string; email: string; firstName: string; lastName: string } | null;
  const [user, setUser] = useState<UserInfo>(null);
  const isAdmin = user !== null && isAdminEmail(user.email);

  // Sélecteur de contexte : permet d'adapter les libellés des 60 questions
  // (scoutisme, association de parents d'élèves…) sans changer le scoring.
  // Priorité : lien partagé (?contexte=) > choix précédent en localStorage > standard.
  const [questionVariant, setQuestionVariant] = useState<QuestionVariantKey>(() => {
    if (isQuestionVariantKey(routerContexte)) return routerContexte;
    if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem("egogramme_question_variant");
        if (isQuestionVariantKey(stored)) return stored;
      } catch {
        /* localStorage indisponible */
      }
    }
    return "default";
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("egogramme_question_variant", questionVariant);
    } catch {
      /* quota dépassé ou stockage indisponible */
    }
  }, [questionVariant]);
  const QUESTIONS = QUESTION_VARIANTS[questionVariant];

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        const meta = data.user.user_metadata ?? {};
        setUser({
          id: data.user.id,
          email: data.user.email ?? "",
          firstName: (meta.given_name as string) ?? (meta.full_name as string)?.split(" ")[0] ?? "",
          lastName: (meta.family_name as string) ?? (meta.full_name as string)?.split(" ").slice(1).join(" ") ?? "",
        });
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        const meta = session.user.user_metadata ?? {};
        setUser({
          id: session.user.id,
          email: session.user.email ?? "",
          firstName: (meta.given_name as string) ?? (meta.full_name as string)?.split(" ")[0] ?? "",
          lastName: (meta.family_name as string) ?? (meta.full_name as string)?.split(" ").slice(1).join(" ") ?? "",
        });
      } else {
        setUser(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);


  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  // answers[i] = true (Plutôt vrai) | false (Plutôt faux) | undefined
  const [answers, setAnswers] = useState<(boolean | undefined)[]>(
    () => Array(60).fill(undefined),
  );
  const [answersRestored, setAnswersRestored] = useState(false);

  // Restaure les réponses au montage : changement de page, retour depuis Mon Espace,
  // ou retour de la redirection OAuth après création de compte.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(ANSWERS_STORAGE_KEY);
      if (!raw) usageReset("solo");
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 60) {
          const restored = parsed.map((v) => (typeof v === "boolean" ? v : undefined));
          usageRestore("solo", restored.findIndex(v => v === undefined) < 0 ? 60 : restored.findIndex(v => v === undefined), true);
          setAnswers(restored);
        }
      }
    } catch {
      // localStorage indisponible (navigation privée, cookies bloqués)
    }
    setAnswersRestored(true);
  }, []);

  // Sauvegarde à chaque réponse, une fois la restauration terminée
  useEffect(() => {
    if (!answersRestored) return;
    try {
      window.localStorage.setItem(
        ANSWERS_STORAGE_KEY,
        JSON.stringify(answers.map((v) => (v === undefined ? null : v))),
      );
    } catch {
      // quota dépassé ou stockage indisponible
    }
  }, [answers, answersRestored]);

  // Synchronisation avec le compte : permet de retrouver ses réponses
  // depuis un autre appareil. Best-effort, ne bloque jamais le test.
  const syncedUserId = useRef<string | null>(null);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const [progressSynced, setProgressSynced] = useState(false);
  const [reloading, setReloading] = useState(false);

  const countAnswered = (list: (boolean | undefined)[]) =>
    list.filter((a) => a !== undefined).length;

  useEffect(() => {
    if (!answersRestored) return;
    if (!user) {
      syncedUserId.current = null;
      setProgressSynced(false);
      return;
    }
    if (syncedUserId.current === user.id) return;
    syncedUserId.current = user.id;

    let cancelled = false;
    void (async () => {
      const remote = await progressApi.get(user.id);
      if (cancelled) return;

      // On conserve la version la plus avancée pour ne jamais perdre de réponses
      const local = answersRef.current;
      const merged =
        remote && countAnswered(remote) > countAnswered(local) ? remote : local;
      setAnswers(merged);
      usageRestore("solo", merged.findIndex(v => v === undefined) < 0 ? 60 : merged.findIndex(v => v === undefined), true);
      setProgressSynced(true);

      // Écriture immédiate : garantit qu'une ligne existe pour ce compte même si
      // l'utilisateur quitte la page sans répondre à d'autres questions.
      // On n'écrit jamais un tableau vide : si la lecture a échoué (réseau,
      // serveur), cela écraserait une progression valide déjà enregistrée.
      if (countAnswered(merged) > 0) {
        void progressApi.save(user.id, merged);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, answersRestored]);

  // Rechargement manuel depuis le compte, sans condition de fusion
  const reloadFromAccount = async () => {
    if (!user || reloading) return;
    setReloading(true);
    const remote = await progressApi.get(user.id);
    if (remote) {
      usageRestore("solo", remote.findIndex(v => v === undefined) < 0 ? 60 : remote.findIndex(v => v === undefined), true);
      setAnswers(remote);
    }
    setReloading(false);
  };

  // Envoi différé au serveur, uniquement après la fusion initiale
  useEffect(() => {
    if (!progressSynced || !user) return;
    const timer = setTimeout(() => {
      void progressApi.save(user.id, answers);
    }, 800);
    return () => clearTimeout(timer);
  }, [answers, user, progressSynced]);

  const setAnswer = (index: number, value: boolean) => {
      const next = [...answers];
      const prefix = (list: (boolean | undefined)[]) => list.findIndex(v => v === undefined) < 0 ? 60 : list.findIndex(v => v === undefined);
      usageRestore("solo", prefix(answers));
      next[index] = next[index] === value ? undefined : value;
      if (next[index] !== undefined) usageProgress("solo", prefix(next));
      setAnswers(next);
  };

  const scores = useMemo(() => {
    const s: Record<CategoryKey, number> = {
      PNr: 0,
      PNf: 0,
      A: 0,
      EL: 0,
      EAS: 0,
      EAR: 0,
    };
    (Object.keys(MAPPING) as CategoryKey[]).forEach((key) => {
      MAPPING[key].forEach((qNum) => {
        if (answers[qNum - 1] === true) s[key] += 1;
      });
    });
    return s;
  }, [answers]);

  const answeredCount = answers.filter((a) => a !== undefined).length;
  const total = Object.values(scores).reduce((a, b) => a + b, 0);

  const reset = () => { usageReset("solo"); setAnswers(Array(60).fill(undefined)); };
  const checkAll = () => { usageProgress("solo", 60); setAnswers(Array(60).fill(true)); };

  const maxScore = Math.max(...Object.values(scores), 1);

  // Capture referral and invitation params from URL
  const [referredBy] = useState<string | null>(routerRef ?? null);
  const [invToken, setInvToken] = useState<string | null>(routerInv ?? null);

  // Relais sur un appareil partagé : la personne 1 passe le téléphone, la
  // personne 2 repasse le test via une invitation créée à l'instant. Le jeton
  // est mémorisé quelques heures pour survivre à un rechargement de page.
  const [relayMode, setRelayMode] = useState(false);
  useEffect(() => {
    try {
      if (routerInv) {
        window.localStorage.removeItem(RELAY_KEY);
        return;
      }
      const raw = window.localStorage.getItem(RELAY_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { token?: unknown; ts?: unknown };
      if (
        typeof parsed.token === "string" &&
        typeof parsed.ts === "number" &&
        Date.now() - parsed.ts < RELAY_TTL_MS
      ) {
        setInvToken(parsed.token);
        setRelayMode(true);
      } else {
        window.localStorage.removeItem(RELAY_KEY);
      }
    } catch {
      /* stockage local indisponible : le relais ne sera pas restauré */
    }
  }, []);
  useEffect(() => {
    if (typeof window !== "undefined" && (routerRef || routerInv || routerContexte)) {
      const url = new URL(window.location.href);
      url.searchParams.delete("ref");
      url.searchParams.delete("inv");
      url.searchParams.delete("contexte");
      window.history.replaceState({}, "", url.pathname);
    }
  }, []);

  // Save result only when analysis is generated (not on 60-question completion)
  const [resultId, setResultId] = useState<string | null>(null);

  // Passe le relais : le résultat de la personne 1 est déjà enregistré côté
  // serveur, on repart sur un test vierge rattaché à la nouvelle invitation.
  const handleRelay = (token: string) => {
    try {
      window.localStorage.setItem(RELAY_KEY, JSON.stringify({ token, ts: Date.now() }));
    } catch {
      /* non bloquant */
    }
    setInviteContext(null);
    setInvToken(token);
    setRelayMode(true);
    usageReset("solo");
    setAnswers(Array(60).fill(undefined));
    setResultId(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // J4 : personnalise le haut de page pour la personne invitée — qui l'a
  // invitée et pour qui, avec repli en cascade si l'un des prénoms manque.
  const [inviteContext, setInviteContext] = useState<{
    inviterFirstName: string | null;
    inviteeFirstName: string | null;
  } | null>(null);
  useEffect(() => {
    if (!invToken) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/public/invite?token=${encodeURIComponent(invToken)}`);
        const json = await res.json().catch(() => null);
        if (cancelled || !json?.ok) return;
        // Relais déjà terminé (rechargement après coup) : on ne rejoue pas le
        // parcours invité, le rapport à deux se retrouve via le bandeau de retour.
        if (relayMode && json.invitation.status === "completed") {
          try {
            window.localStorage.removeItem(RELAY_KEY);
          } catch {
            /* non bloquant */
          }
          setInvToken(null);
          setRelayMode(false);
          return;
        }
        setInviteContext({
          inviterFirstName: json.invitation.inviterFirstName ?? null,
          inviteeFirstName: json.invitation.inviteeFirstName ?? null,
        });
      } catch {
        /* pas bloquant : la page reste utilisable sans bandeau personnalisé */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [invToken]);

  // K4 : personnalise le bandeau des liens de partage informel (?ref=) —
  // cite le prénom du partageur quand il est connu, sinon repli générique
  // qui explique la valeur du test sans dépendre d'un nom.
  const [referrerFirstName, setReferrerFirstName] = useState<string | null>(null);
  useEffect(() => {
    if (!referredBy || invToken) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/public/share-context?resultId=${encodeURIComponent(referredBy)}`);
        const json = await res.json().catch(() => null);
        if (cancelled || !json?.ok) return;
        setReferrerFirstName(json.firstName ?? null);
      } catch {
        /* pas bloquant : repli générique déjà prévu dans le rendu */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [referredBy, invToken]);

  // Mode « à deux sur le même écran » : reprend automatiquement une session
  // en cours (réponses déjà saisies) conservée dans le navigateur.
  const [duoLive, setDuoLive] = useState(false);
  useEffect(() => {
    if (routerDuo === "1" && !routerInv) {
      setDuoLive(true);
      return;
    }
    try {
      const raw = window.localStorage.getItem("egogramme_duo_live");
      const saved = raw ? (JSON.parse(raw) as { step?: string }) : null;
      if (!routerInv && (saved?.step === "test" || saved?.step === "pause")) setDuoLive(true);
    } catch {
      /* stockage indisponible */
    }
  }, []);

  // Panneau égogramme accessible pendant le test sur mobile
  const [chartOpen, setChartOpen] = useState(false);

  // M2 : accordéon de réassurance sur l'Analyse Transactionnelle — beaucoup
  // de visiteurs ne savent pas ce que c'est et hésitent par méconnaissance.
  const [atInfoOpen, setAtInfoOpen] = useState(false);

  // CTA d'engagement conscient : fait défiler jusqu'à la première question
  // plutôt que de laisser le test démarrer "en silence" au fil du scroll.
  const scrollToQuestions = () => {
    requestAnimationFrame(() => {
      document.getElementById("questions")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  if (duoLive) {
    return (
      <div className="min-h-screen bg-background">
        <NavBar />
        <DuoLiveTest
          questions={QUESTIONS}
          mapping={MAPPING}
          questionVariant={questionVariant}
          onExit={() => setDuoLive(false)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbfaf6] text-[#28362e]">
      <div dangerouslySetInnerHTML={{ __html: INDIVIDUAL_TEST_CONTRACT }} />
      <NavBar />
      {invToken && (
        <div className="border-b border-violet-200 bg-violet-50">
          <div className="mx-auto max-w-5xl px-4 py-2.5 text-center text-sm font-medium text-violet-900 sm:py-3">
            {relayMode
              ? `👋 ${inviteContext?.inviteeFirstName ?? "À vous"}, c'est votre tour${inviteContext?.inviterFirstName ? ` — ${inviteContext.inviterFirstName} a terminé le sien` : ""}. Répondez à votre rythme : vous aurez votre rapport, puis le rapport à deux.`
              : inviteContext?.inviterFirstName && inviteContext?.inviteeFirstName
              ? `${inviteContext.inviterFirstName} a pensé à vous, ${inviteContext.inviteeFirstName} 👋 — faites le test, vous recevrez chacun votre rapport, plus un 3ᵉ rapport à deux.`
              : inviteContext?.inviterFirstName
                ? `${inviteContext.inviterFirstName} vous invite à découvrir votre profil relationnel — vous recevrez chacun votre rapport, plus un 3ᵉ rapport à deux.`
                : inviteContext?.inviteeFirstName
                  ? `Bonjour ${inviteContext.inviteeFirstName} 👋, quelqu'un vous invite à découvrir votre profil relationnel. Vous recevrez chacun votre rapport, plus un 3ᵉ rapport à deux.`
                  : "👋 Vous avez été invité(e) à faire ce test — vos deux rapports serviront à créer votre rapport de binôme."}
          </div>
        </div>
      )}
      {!invToken && referredBy && (
        <div className="border-b border-violet-200 bg-violet-50">
          <div className="mx-auto max-w-5xl px-4 py-2.5 text-center text-sm font-medium text-violet-900 sm:py-3">
            {referrerFirstName
              ? `${referrerFirstName} vous partage ce test 👋 — 5 minutes pour découvrir votre profil relationnel. Faites-le à deux : un 3ᵉ rapport de binôme se génère en plus.`
              : "👋 Ce test de 5 minutes révèle votre profil relationnel. Faites-le à deux : vous recevrez en plus un rapport de binôme."}
          </div>
        </div>
      )}
      <header>
        <div className="bg-[#f1eee4]">
          <div className="mx-auto grid max-w-6xl items-center gap-7 px-5 py-7 sm:px-8 sm:py-10 md:grid-cols-[1.05fr_0.95fr] md:gap-12 md:py-14">
            <figure className="relative order-2 m-0 overflow-hidden rounded-2xl md:order-1 md:rounded-[1.75rem]">
              <img
                src="/test-individuel-reflection.jpg"
                alt="Une femme prend un moment pour elle avec son carnet, face au paysage au coucher du soleil."
                className="aspect-[3/2] w-full object-cover"
                fetchPriority="high"
              />
              <figcaption className="absolute bottom-3 right-3 rounded-md bg-[#e6bd67] px-3 py-2 text-sm font-semibold text-[#263a2e] sm:bottom-4 sm:right-4 sm:px-4">
                Un moment pour vous
              </figcaption>
            </figure>

            <div className="order-1 md:order-2">
              <h1 className="max-w-[15ch] text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-[#263a2e] [text-wrap:balance] sm:text-5xl lg:text-[3.5rem]">
                Et si vous preniez cinq minutes pour vous ?
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-[#4c5d51] sm:mt-5 sm:text-lg">
                Explorez votre façon de réagir, de communiquer et d’entrer en relation.
                60 affirmations pour ouvrir de nouvelles pistes sur vous-même.
              </p>
              <button
                type="button"
                onClick={scrollToQuestions}
                className="mt-6 flex min-h-12 w-full items-center justify-center rounded-lg bg-[#315d4a] px-7 text-base font-semibold text-white transition-colors hover:bg-[#244b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315d4a] focus-visible:ring-offset-2 sm:mt-7 sm:w-auto"
              >
                Commencer mon test <span aria-hidden="true" className="ml-2">→</span>
              </button>
              <p className="mt-3 text-sm text-[#526458]">
                Gratuit <span aria-hidden="true">·</span> Sans inscription{" "}
                <span aria-hidden="true">·</span> Environ 5 minutes
              </p>
            </div>
          </div>
        </div>

        <div className="border-y border-[#e2ded3] bg-[#f8f6ef]">
          <div className="mx-auto max-w-6xl px-5 py-4 sm:px-8 sm:py-5">
            <button
              type="button"
              onClick={() => setAtInfoOpen((v) => !v)}
              className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[#315d4a] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#315d4a] focus-visible:ring-offset-2"
              aria-expanded={atInfoOpen}
            >
              Comprendre la méthode <span aria-hidden="true">{atInfoOpen ? "−" : "+"}</span>
            </button>
            {atInfoOpen && (
              <div className="mt-3 max-w-2xl space-y-2 text-sm leading-relaxed text-[#4c5d51]">
                <p className="font-semibold text-[#263a2e]">
                  Un éclairage sur vos habitudes relationnelles, pas une étiquette ni un diagnostic.
                </p>
                <p>
                  C'est un modèle de psychologie créé dans les années 1960, aujourd'hui largement
                  utilisé en entreprise, en coaching et en formation, pour mieux comprendre comment
                  on communique et interagit avec les autres.
                </p>
                <p>
                  Concrètement, elle décrit 3 « états du moi » (Parent, Adulte, Enfant) que chacun
                  utilise plus ou moins selon les situations. Votre égogramme montre la répartition
                  qui vous est propre.
                </p>
                <p>
                  Ce n'est ni un diagnostic clinique, ni un test de personnalité figé : c'est une
                  grille de lecture simple pour identifier vos forces et vos points de vigilance
                  dans vos relations — vous seul(e) en avez le contrôle et l'accès.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="bg-[#fbfaf6]">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <InviteReturnBanner user={user} />
          <div className="my-4 flex flex-wrap items-center gap-3 empty:hidden sm:my-5 sm:gap-4">
            {user ? (
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Link to="/mon-espace" className="flex-1 sm:flex-none">
                  <Button variant="outline" size="sm" className="w-full sm:w-auto">
                    👥 Mon Espace
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={reloadFromAccount}
                  disabled={reloading}
                  title="Récupérer les réponses enregistrées sur votre compte"
                  className="flex-1 sm:flex-none"
                >
                  {reloading ? "Chargement…" : "↻ Recharger"}
                </Button>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {user.firstName || user.email}
                </span>
                <Button variant="ghost" size="sm" onClick={signOut} className="hidden sm:inline-flex">
                  Déconnexion
                </Button>
              </div>
            ) : null}
            {isAdmin && (
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <Link to="/stats">
                  <Button variant="outline" size="sm">
                    Statistiques
                  </Button>
                </Link>
                <Link to="/admin">
                  <Button variant="outline" size="sm">
                    Administration
                  </Button>
                </Link>
                <Button variant="outline" size="sm" onClick={checkAll}>
                  Tout cocher ✅
                </Button>
              </div>
            )}
          </div>
          </div>
        </div>
      </header>

      {/* Barre de progression collante : repère permanent pendant le défilement */}
      <div className="sticky top-12 z-40 border-b border-[#e2ded3] bg-[#fbfaf6]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-5 py-2 sm:px-8">
          <div className="flex items-center justify-between text-xs text-[#526458]">
            <span>Progression</span>
            <span className="tabular-nums">{answeredCount} / 60</span>
          </div>
          <Progress
            value={(answeredCount / 60) * 100}
            className="mt-1.5 h-1.5 bg-[#e3dfd4] [&>div]:bg-[#315d4a]"
          />
        </div>
      </div>

      <main className="mx-auto max-w-6xl px-5 py-5 sm:px-8 sm:py-8">
        {/* Sélecteur de contexte : adapte les libellés des 60 questions à
            l'univers du répondant (scoutisme, association de parents…) sans
            changer le scoring ni les catégories. Affiché seulement quand un
            contexte spécifique est actif (?contexte=…), pour permettre le
            retour au mode standard sans encombrer l'accueil. */}
        {questionVariant !== "default" && (
        <div className="mb-4 flex flex-wrap items-center gap-2 sm:mb-5">
          <span className="text-xs font-medium text-muted-foreground">Contexte du test :</span>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(QUESTION_VARIANT_LABELS) as QuestionVariantKey[]).map((key) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant={questionVariant === key ? "default" : "outline"}
                onClick={() => setQuestionVariant(key)}
                className="h-7 px-2.5 text-xs"
              >
                {QUESTION_VARIANT_LABELS[key]}
              </Button>
            ))}
          </div>
        </div>
        )}
        {/* F2 : réassurance RGPD juste avant la première question — le moment
            où l'utilisateur décide réellement de répondre. */}
        <p className="mb-4 flex items-center gap-1.5 text-xs text-[#526458] sm:mb-5">
          🔒 Anonyme, sans inscription obligatoire — vos réponses ne sont liées à un compte
          que si vous en créez un.
        </p>
        <div className="grid gap-8 lg:grid-cols-[1fr_320px] xl:gap-10">
          <section id="questions" aria-label="Questions" className="scroll-mt-28 space-y-2">
            {QUESTIONS.map((q, i) => {
              const val = answers[i];
              return (
                <Card
                  key={i}
                  className="flex flex-col gap-2 rounded-xl border-[#e2ded3] bg-white p-3 shadow-none sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4"
                >
                  <div className="flex gap-2 sm:gap-3">
                    <span className="w-5 shrink-0 text-sm font-semibold text-[#718074] sm:w-6">
                      {i + 1}.
                    </span>
                    <p className="text-sm leading-snug text-[#263a2e]">{q}</p>
                  </div>
                  <div className="flex gap-2 sm:shrink-0">
                    <Button
                      size="sm"
                      variant={val === true ? "default" : "outline"}
                      onClick={() => setAnswer(i, true)}
                      className={[
                        "h-11 flex-1 shadow-none sm:flex-none",
                        val === true
                          ? "border-[#315d4a] bg-[#315d4a] text-white hover:bg-[#244b3a] hover:text-white"
                          : "border-[#d7d4ca] bg-white text-[#34483c] hover:bg-[#f4f1e8] hover:text-[#263a2e]",
                      ].join(" ")}
                    >
                      <span className="sm:hidden">Vrai</span>
                      <span className="hidden sm:inline">Plutôt vrai</span>
                    </Button>
                    <Button
                      size="sm"
                      variant={val === false ? "default" : "outline"}
                      onClick={() => setAnswer(i, false)}
                      className={[
                        "h-11 flex-1 shadow-none sm:flex-none",
                        val === false
                          ? "border-[#315d4a] bg-[#315d4a] text-white hover:bg-[#244b3a] hover:text-white"
                          : "border-[#d7d4ca] bg-white text-[#34483c] hover:bg-[#f4f1e8] hover:text-[#263a2e]",
                      ].join(" ")}
                    >
                      <span className="sm:hidden">Faux</span>
                      <span className="hidden sm:inline">Plutôt faux</span>
                    </Button>
                  </div>
                </Card>
              );
            })}
          </section>

          {/* Colonne latérale : grand écran uniquement */}
          <aside className="hidden lg:sticky lg:top-20 lg:block lg:self-start">
            <EgogramCard
              scores={scores}
              total={total}
              maxScore={maxScore}
              compact
              className="border-[#e2ded3] bg-white p-4 shadow-none"
            />
          </aside>
        </div>
      </main>

      {answeredCount === 60 && (
        <section className="mx-auto max-w-5xl px-4 pb-12">
          <ResultSection scores={scores} answers={answers} resultId={resultId} setResultId={setResultId} onRelay={handleRelay} referredBy={referredBy} invToken={invToken} user={user} userFirstName={user?.firstName} userLastName={user?.lastName} questionVariant={questionVariant} />
        </section>
      )}

      {/* Panneau égogramme mobile : le graphique reste accessible pendant le test */}
      <div className="sticky bottom-0 z-40 lg:hidden">
        {chartOpen && (
          <div className="max-h-[65vh] overflow-y-auto border-t border-[#e2ded3] bg-[#fbfaf6] px-4 pb-3 pt-4">
            <EgogramCard
              scores={scores}
              total={total}
              maxScore={maxScore}
              className="border-[#e2ded3] bg-white p-4 shadow-none"
            />
          </div>
        )}
        <button
          type="button"
          onClick={() => setChartOpen((v) => !v)}
          aria-expanded={chartOpen}
          className="flex w-full items-center justify-between border-t border-[#426452] bg-[#294a3a] px-4 py-2.5 text-sm font-semibold text-white"
        >
          <span>📊 {chartOpen ? "Masquer mon égogramme" : "Voir mon égogramme"}</span>
          <span className="flex items-center gap-2">
            <span className="text-xs font-normal opacity-75 tabular-nums">Σ = {total}</span>
            <span>{chartOpen ? "▼" : "▲"}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

type Scores = Record<CategoryKey, number>;

type UserInfo = { id?: string; email: string; firstName: string; lastName: string } | null;

function ResultSection({
  scores,
  answers,
  resultId,
  setResultId,
  onRelay,
  referredBy,
  invToken,
  user,
  userFirstName,
  userLastName,
  questionVariant,
}: {
  scores: Scores;
  answers: (boolean | undefined)[];
  resultId: string | null;
  setResultId: (id: string) => void;
  onRelay: (token: string) => void;
  referredBy: string | null;
  invToken: string | null;
  user: UserInfo;
  userFirstName?: string;
  userLastName?: string;
  questionVariant: QuestionVariantKey;
}) {
  const [firstName, setFirstName] = useState(userFirstName ?? "");
  const [lastName, setLastName] = useState(userLastName ?? "");

  // Auto-fill from Google profile when user logs in
  useEffect(() => {
    if (userFirstName && !firstName) setFirstName(userFirstName);
    if (userLastName && !lastName) setLastName(userLastName);
  }, [userFirstName, userLastName]);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<"pdf" | "img" | null>(null);
  const [indivUrls, setIndivUrls] = useState<{ pdfUrl: string; imageUrl: string } | null>(null);
  const [storing, setStoring] = useState(false);
  const [shareState, setShareState] = useState<"idle" | "shared" | "copied" | "error">("idle");
  const [elapsed, setElapsed] = useState(0);
  const resultRef = useRef<HTMLDivElement | null>(null);

  // Compteur de secondes pendant l'attente, pour matérialiser la progression.
  useEffect(() => {
    if (!loading) return;
    const started = Date.now();
    setElapsed(0);
    const id = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [loading]);



  const dateLabel = useMemo(
    () => new Date().toLocaleDateString("fr-FR", { dateStyle: "long" }),
    [],
  );
  const fullName = [firstName.trim(), lastName.trim()].filter(Boolean).join(" ");

  const persistIdentity = async (id: string) => {
    try {
      await fetch("/api/public/save-contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          contact_requested: false,
          phone: null,
        }),
      });
    } catch {
      /* non-blocking */
    }
  };

  const handleGenerate = async () => {
    setError(null);
    if (!firstName.trim() || !lastName.trim()) {
      setError("Merci d'indiquer votre prénom et votre nom.");
      return;
    }
    setLoading(true);
    setIndivUrls(null);
    // Fait apparaître la zone de résultat tout de suite, puis défile dessus :
    // sans cela l'utilisateur fixe un bouton grisé sans rien voir se passer.
    setTimeout(() => {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
    try {
      // L'analyse ne dépend pas de l'enregistrement : on lance les deux en
      // parallèle pour ne pas ajouter l'attente de la base à celle de l'IA.
      const savePromise = fetch("/api/public/save-result", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scores,
          resultId,
          referred_by: referredBy,
          answers: answers.map((v) => (v === undefined ? null : v)),
          userId: user?.id ?? null,
          questionVariant,
        }),
      })
        .then((r) => r.json())
        .catch(() => null);

      const analysisPromise = streamAnalysis(
        "/api/analysis/individual-stream",
        { scores, firstName: firstName.trim(), questionVariant },
        (partial) => setAnalysis(partial),
      );
      // Marque la promesse comme gérée : sans cela, un échec de l'IA survenant
      // avant la fin de l'enregistrement déclencherait un rejet non intercepté.
      analysisPromise.catch(() => {});

      const saveRes = await savePromise;
      const savedId = (saveRes?.ok && saveRes?.id) ? saveRes.id as string : resultId;
      if (savedId) {
        setResultId(savedId);
        persistIdentity(savedId);

        // Complete invitation if arrived via ?inv= link
        if (invToken) {
          completeInvitation({ data: { token: invToken, resultId: savedId } }).catch(() => {});
        }

        // Link result to user if already logged in
        if (user?.id) {
          linkResultToUser({ data: { resultId: savedId, userId: user.id } }).catch(() => {});
        }
      }

      const analysisText = await analysisPromise;

      // Store the generated PDF + image in the background (non-blocking)
      if (savedId && analysisText) {
        setStoring(true);
        void (async () => {
          try {
            const uploads = await buildIndividualReportUploads({
              name: fullName || "Résultat individuel",
              date: dateLabel,
              scores: scores as Record<CatKey, number>,
              analysis: analysisText,
            });
            const urls = await storeReportFiles({
              data: { kind: "individual", refId: savedId, ...uploads },
            });
            setIndivUrls(urls);
          } catch (storeErr) {
            console.error("store individual report error:", storeErr);
          } finally {
            setStoring(false);
          }
        })();
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "Analyse indisponible, réessayez dans un instant.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleShare = async () => {
    if (typeof window === "undefined") return;
    const base = window.location.origin;
    // Le paramètre ?ref= est lu par validateSearch et enregistré dans results.referred_by,
    // ce qui rend le partage informel mesurable dans les statistiques.
    const url = resultId ? `${base}/?ref=${resultId}` : `${base}/`;
    const text =
      "Je viens de faire ce test d'égogramme : 5 minutes pour comprendre son profil relationnel, avec une analyse personnalisée à la clé.";
    // Le lien est fusionné dans "text" plutôt que passé séparément : certaines
    // applications reçues via le partage système (Outlook, Gmail…) n'utilisent
    // que l'un des deux champs et font disparaître l'autre selon l'app cible.
    const fullMessage = `${text}\n\n${url}`;

    const nav = navigator as Navigator & {
      share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
    };

    if (nav.share) {
      try {
        await nav.share({ title: "Test égogramme", text: fullMessage });
        setShareState("shared");
        void fetch("/api/public/track-share", { method: "POST" }).catch(() => {});
        return;
      } catch (e) {
        // L'utilisateur a fermé la feuille de partage : ne rien faire.
        if ((e as { name?: string } | null)?.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(fullMessage);
      setShareState("copied");
      void fetch("/api/public/track-share", { method: "POST" }).catch(() => {});
    } catch {
      setShareState("error");
    }
  };

  // Alternative fiable au partage système : mailto: avec sujet et corps
  // toujours corrects, quel que soit le client de messagerie de destination.
  const handleShareByEmail = () => {
    if (typeof window === "undefined") return;
    const base = window.location.origin;
    const url = resultId ? `${base}/?ref=${resultId}` : `${base}/`;
    const text =
      "Je viens de faire ce test d'égogramme : 5 minutes pour comprendre son profil relationnel, avec une analyse personnalisée à la clé.";
    window.open(
      `mailto:?subject=${encodeURIComponent("Découvre ton profil relationnel")}&body=${encodeURIComponent(`${text}\n\n${url}`)}`,
      "_blank",
    );
    void fetch("/api/public/track-share", { method: "POST" }).catch(() => {});
  };


  useEffect(() => {
    if (shareState === "idle") return;
    const t = setTimeout(() => setShareState("idle"), 4000);
    return () => clearTimeout(t);
  }, [shareState]);

  const handleDownload = async (kind: "pdf" | "img") => {
    if (!analysis) return;
    setDownloading(kind);
    try {
      const input = {
        name: fullName || "Résultat individuel",
        date: dateLabel,
        scores: scores as Record<CatKey, number>,
        analysis,
      };
      if (kind === "pdf") await downloadIndividualReportPdf(input);
      else await downloadIndividualReportImage(input);
    } catch {
      setError("Téléchargement impossible. Réessayez.");
    } finally {
      setDownloading(null);
    }
  };



  return (
    <Card className="p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          Votre test est terminé
        </h2>
        <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
          Analyse transactionnelle
        </span>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Indiquez votre prénom et votre nom, puis générez votre analyse
        approfondie. Elle apparaîtra ci-dessous et pourra être téléchargée en
        PDF ou en image.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="report-firstName" className="text-xs">Prénom</Label>
          <Input
            id="report-firstName"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            autoComplete="given-name"
            required
          />
        </div>
        <div>
          <Label htmlFor="report-lastName" className="text-xs">Nom</Label>
          <Input
            id="report-lastName"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            autoComplete="family-name"
            required
          />
        </div>
      </div>
      {/* Réassurance au moment précis de plus haute anxiété : on vient de
          répondre à 60 questions intimes et on demande une identité juste
          avant la récompense. */}
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        🔒 Ce prénom sert uniquement à personnaliser votre rapport — il n'est jamais partagé ni utilisé à d'autres fins.
      </p>

      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={handleGenerate} disabled={loading || analysis !== null}>
          {loading
            ? `Rédaction en cours… ${elapsed}s`
            : analysis
              ? "✅ Analyse générée"
              : "Générer mon analyse"}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        En cliquant, vos réponses sont envoyées à notre IA le temps de rédiger votre rapport, puis supprimées du traitement — rien n'est conservé sans votre accord.
      </p>

      {(analysis || loading) && (
        <div ref={resultRef} className="mt-6 scroll-mt-24 border-t border-border pt-6">
          <h3 className="text-base font-semibold text-foreground">
            Interprétation clinique de votre égogramme
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Lecture indicative, à visée pédagogique — ne remplace pas un
            entretien avec un professionnel.
          </p>

          {loading && !analysis && (
            <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/60 p-4">
              <p className="flex items-center gap-2 text-sm font-medium text-indigo-900">
                <span
                  aria-hidden="true"
                  className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-700"
                />
                {elapsed < 3
                  ? "Lecture de vos 60 réponses…"
                  : elapsed < 8
                    ? "Analyse de vos 6 états du moi…"
                    : "Rédaction de votre portrait…"}
              </p>
              <p className="mt-1 text-xs text-indigo-700">
                Le texte s'affiche au fur et à mesure de sa rédaction. Restez sur
                cette page, comptez environ deux minutes pour le rapport complet.
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs text-indigo-700">
                🔒 Votre analyse est générée pour vous seul·e — elle n'est visible de personne d'autre tant que vous ne la partagez pas.
              </p>
              <div
                aria-hidden="true"
                className="mt-4 space-y-2.5"
              >
                {[
                  "w-2/5", "w-full", "w-11/12", "w-4/5",
                  "w-1/3", "w-full", "w-10/12",
                ].map((w, i) => (
                  <div
                    key={i}
                    className={`h-3 animate-pulse rounded bg-indigo-200/70 ${w}`}
                    style={{ animationDelay: `${i * 120}ms` }}
                  />
                ))}
              </div>
            </div>
          )}

          {analysis && (
            <div className="mt-4">
              <MarkdownText text={analysis} />
              {loading && (
                <span
                  aria-hidden="true"
                  className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-indigo-600 align-text-bottom"
                />
              )}
            </div>
          )}

          {analysis && !loading && (
          <>
          <div className="mt-6 flex flex-wrap gap-2">
            {indivUrls ? (
              <>
                <Button asChild>
                  <a href={indivUrls.pdfUrl} onClick={() => usageStoredDownload(indivUrls.pdfUrl, "individual", "pdf")} target="_blank" rel="noopener noreferrer" download>
                    Télécharger le rapport PDF
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={indivUrls.imageUrl} onClick={() => usageStoredDownload(indivUrls.imageUrl, "individual", "png")} target="_blank" rel="noopener noreferrer" download>
                    Télécharger en image
                  </a>
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => handleDownload("pdf")} disabled={downloading !== null}>
                  {downloading === "pdf" ? "Préparation…" : "Télécharger le rapport PDF"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleDownload("img")}
                  disabled={downloading !== null}
                >
                  {downloading === "img" ? "Préparation…" : "Télécharger en image"}
                </Button>
              </>
            )}
            <Button variant="outline" onClick={handleShare}>
              Partager le test
            </Button>
            <Button variant="outline" onClick={handleShareByEmail}>
              ✉️ Envoyer par email
            </Button>
          </div>
          {shareState !== "idle" && (
            <p
              className={`mt-2 text-xs ${
                shareState === "error" ? "text-red-600" : "text-green-700"
              }`}
            >
              {shareState === "shared"
                ? "Lien partagé ✓"
                : shareState === "copied"
                  ? "Lien copié ✓ — il ne reste qu'à le coller"
                  : "Copie impossible sur ce navigateur. Copiez l'adresse de la page."}
            </p>
          )}
          {storing && !indivUrls && (
            <p className="mt-2 text-xs text-muted-foreground">
              💾 Sauvegarde du rapport en cours…
            </p>
          )}

          <DuoNextStep scores={scores} resultId={resultId} user={user} invToken={invToken} onRelay={onRelay} />
          </>
          )}
        </div>
      )}
    </Card>
  );
}
