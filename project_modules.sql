-- Additive migration: per-project module lists for HealthForceHub PM.
-- Apply once in Supabase > SQL Editor. Safe to re-run; no existing data is changed.
-- Until applied, the board keeps module lists on each device and shows a notice.
begin;

alter table public.projects add column if not exists modules jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'projects_modules_array'
    and conrelid = 'public.projects'::regclass) then
    alter table public.projects
      add constraint projects_modules_array check (modules is null or jsonb_typeof(modules) = 'array');
  end if;
end $$;

comment on column public.projects.modules is
  'Ordered list of module names for this project (JSON array of strings). NULL = derive from tasks.';

commit;
