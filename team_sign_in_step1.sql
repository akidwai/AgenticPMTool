-- Team sign-in: only signed-in people on the team list can read or change board data.
-- STEP 1 of 2 (safe: adds the team list, changes no existing rules). STEP 2 is team_sign_in_step2_lock.sql.
-- Undo STEP 2 with team_sign_in_rollback.sql.

-- ============ STEP 1: team list and access check (safe, changes no existing rules) ============
create table if not exists public.pm_team (
  email text primary key check (email = lower(email)),
  name text not null default '',
  role text not null default 'member' check (role in ('owner','member')),
  added_at timestamptz not null default now()
);
-- No policies: the list can only be read or changed here in the SQL editor (or with the server key).
alter table public.pm_team enable row level security;

-- True when the signed-in person's email is on the team list.
create or replace function public.hfh_is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.pm_team where email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- The board calls this after sign-in to show the person's name, or "not on the team list".
create or replace function public.hfh_team_member() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('email', email, 'name', name, 'role', role)
  from public.pm_team where email = lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

revoke all on function public.hfh_is_team() from public, anon;
revoke all on function public.hfh_team_member() from public, anon;
grant execute on function public.hfh_is_team() to authenticated;
grant execute on function public.hfh_team_member() to authenticated;

-- Add your team (lower-case emails). Names should match the board's Team list, so reviews line up.
-- insert into public.pm_team (email, name, role) values
--   ('you@example.com', 'Your Name', 'owner'),
--   ('dev@example.com', 'Dev Name', 'member')
-- on conflict (email) do update set name = excluded.name, role = excluded.role;
