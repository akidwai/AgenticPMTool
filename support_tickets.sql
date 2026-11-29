-- Additive migration: support tickets and shared settings for HealthForceHub PM.
-- Apply once in Supabase > SQL Editor. Safe to re-run; no existing tables or rows are changed.
-- Until applied, the board keeps tickets on each device and shows a notice.
begin;

-- One row per ticket. The ticket itself is a JSON object (normalized ticket format, see tickets/README.md).
create table if not exists public.pm_tickets (
  id          text primary key,
  ticket      jsonb not null,
  source      text generated always as (ticket->>'source') stored,
  external_id text generated always as (ticket->>'externalId') stored,
  updated_at  timestamptz not null default now(),
  constraint pm_ticket_object check (jsonb_typeof(ticket) = 'object'),
  constraint pm_ticket_title check (length(trim(coalesce(ticket->>'title', ''))) > 0)
);
-- An external system's ticket maps to exactly one board ticket.
create unique index if not exists pm_tickets_source_external
  on public.pm_tickets (source, external_id)
  where external_id is not null and external_id <> '';

-- Small key/value store for board-wide settings (e.g. the ticket scoring rules).
create table if not exists public.pm_settings (
  id         text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.pm_tickets enable row level security;
alter table public.pm_settings enable row level security;
-- Matches the existing internal board's anonymous collaboration policy (no deletes).
drop policy if exists "board read tickets" on public.pm_tickets;
drop policy if exists "board insert tickets" on public.pm_tickets;
drop policy if exists "board update tickets" on public.pm_tickets;
create policy "board read tickets" on public.pm_tickets for select to anon, authenticated using (true);
create policy "board insert tickets" on public.pm_tickets for insert to anon, authenticated with check (true);
create policy "board update tickets" on public.pm_tickets for update to anon, authenticated using (true) with check (true);
drop policy if exists "board read settings" on public.pm_settings;
drop policy if exists "board insert settings" on public.pm_settings;
drop policy if exists "board update settings" on public.pm_settings;
create policy "board read settings" on public.pm_settings for select to anon, authenticated using (true);
create policy "board insert settings" on public.pm_settings for insert to anon, authenticated with check (true);
create policy "board update settings" on public.pm_settings for update to anon, authenticated using (true) with check (true);
grant select, insert, update on public.pm_tickets to anon, authenticated;
grant select, insert, update on public.pm_settings to anon, authenticated;

-- Live updates: new tickets from the intake API appear on open boards without a refresh.
do $$ begin
  alter publication supabase_realtime add table public.pm_tickets;
exception when duplicate_object then null; when undefined_object then null;
end $$;

commit;
