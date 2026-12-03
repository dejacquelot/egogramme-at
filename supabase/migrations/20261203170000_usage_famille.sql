begin;
alter table public.usage_events
  drop constraint usage_events_page_check,
  add constraint usage_events_page_check check (page in ('solo','duo','apel','scout','orientation','equipe','famille','espace','admin','stats','playbook','confidentialite','other')),
  drop constraint usage_events_origin_check,
  add constraint usage_events_origin_check check (origin in ('solo','duo','apel','scout','orientation','equipe','famille','unknown'));
commit;
