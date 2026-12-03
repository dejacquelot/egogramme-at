import { createFileRoute } from "@tanstack/react-router";
import { ApelWorkshop } from "@/components/apel-workshop";
import workshopCss from "@/styles/apel.css?url";

export const Route = createFileRoute("/famille")({
  head: () => ({
    meta: [
      { title: "Un moment en famille | Égogramme" },
      { name: "description", content: "Un questionnaire partagé, six pauses pour s’écouter et une idée à essayer en famille cette semaine." },
    ],
    links: [{ rel: "stylesheet", href: workshopCss }],
  }),
  component: () => <ApelWorkshop famille />,
});
