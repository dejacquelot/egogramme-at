begin;
create table public.usage_config (
  id boolean primary key default true check (id),
  activated_at timestamptz not null default now()
);
insert into public.usage_config(id) values (true);
create table public.usage_events (
  id uuid primary key,
  version integer not null check (version = 2),
  created_at timestamptz not null default now(),
  navigation_id uuid not null,
  page text not null check (page in ('solo','duo','apel','scout','orientation','equipe','espace','admin','stats','playbook','confidentialite','other')),
  internal boolean not null,
  audience text not null check (audience in ('public','internal')),
  kind text not null check (kind in ('page_view','started','resumed','block_completed','test_completed','ai_requested','ai_completed','ai_failed','download')),
  journey_id uuid,
  origin text not null check (origin in ('solo','duo','apel','scout','orientation','equipe','unknown')),
  participants integer check (participants between 1 and 20),
  block integer check (block between 1 and 6),
  report_id uuid,
  report_kind text check (report_kind in ('individual','collective','notebook')),
  format text check (format in ('pdf','png')),
  attempt_id uuid,
  duration_ms integer check (duration_ms >= 0)
);
create index usage_events_time_idx on public.usage_events(created_at, id);
create index usage_events_journey_idx on public.usage_events(journey_id, created_at);
alter table public.usage_config enable row level security;
alter table public.usage_events enable row level security;
revoke all on public.usage_config, public.usage_events from public, anon, authenticated;
grant select on public.usage_config to service_role;
grant select, insert on public.usage_events to service_role;

-- This schedule enforces retention even when the site receives no traffic.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('usage-v2-retention', '23 3 * * *',
  $$delete from public.usage_events where created_at < now() - interval '90 days'$$);
commit;
