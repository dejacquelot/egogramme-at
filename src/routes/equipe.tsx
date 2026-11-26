import { createFileRoute } from "@tanstack/react-router";
import { ApelWorkshop } from "@/components/apel-workshop";
import workshopCss from "@/styles/apel.css?url";

export const Route = createFileRoute("/equipe")({
  head: () => ({
    meta: [
      { title: "Notre équipe : mieux travailler ensemble" },
      {
        name: "description",
        content:
          "Un test partagé pour les équipes de travail, avec des pauses de discussion et des débriefs professionnels individuels et collectif.",
      },
    ],
    links: [{ rel: "stylesheet", href: workshopCss }],
  }),
  component: () => <ApelWorkshop equipe />,
});
