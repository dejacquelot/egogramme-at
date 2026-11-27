import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/report-download")({
  server: { handlers: { POST: () => new Response("Legacy tracking retired", { status: 410 }) } },
});
