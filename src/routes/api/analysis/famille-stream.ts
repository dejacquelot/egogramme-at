import { createFileRoute } from "@tanstack/react-router";
import { familyBriefSchema } from "@/lib/famille-workshop";
import { streamGeminiText } from "@/lib/gemini-stream.server";

export const Route = createFileRoute("/api/analysis/famille-stream")({
  server: { handlers: { POST: async ({ request }) => {
    const body = familyBriefSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return new Response("Résumé familial ou accord invalide.", { status: 400 });
    return streamGeminiText(
      "Anime une conversation familiale en français simple, lisible par des enfants. Tu disposes uniquement des moyennes des six états du moi en analyse transactionnelle, sur dix. Une moyenne ne décrit personne et ne prouve ni accord ni conflit. Ne déduis aucun profil individuel, rôle familial, âge ou diagnostic. Sans classement, jargon ni chiffres, propose une hypothèse à vérifier, une question ouverte liée au quotidien puis une petite expérience concrète sous le titre « À essayer cette semaine ». Chacun peut passer son tour.",
      JSON.stringify(body.data.average),
      { completionMarker: "À essayer cette semaine" },
    );
  } } },
});
