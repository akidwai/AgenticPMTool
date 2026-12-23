-- Team sign-in STEP 2 of 2: lock the board's tables to signed-in team members.
-- Run only after you have signed in to the new board and see your data.
-- Only the tables the board uses are changed. Tables that already deny all browser access
-- (agent_*, customers, transactions, users, workflows, ...) are left exactly as they are.
-- The ticket API and PR check use the server key and are unaffected. Undo: team_sign_in_rollback.sql.
do $$
declare t text; p record;
begin
  foreach t in array array['tasks','members','projects','pm_settings','pm_stakeholders','pm_tickets'] loop
    execute format('alter table public.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy "team members only" on public.%I for all to authenticated using (public.hfh_is_team()) with check (public.hfh_is_team())', t);
  end loop;
  -- events was readable by any signed-in account; limit it to the team as well.
  drop policy if exists "authenticated read" on public.events;
  drop policy if exists "team members read" on public.events;
  create policy "team members read" on public.events for select to authenticated using (public.hfh_is_team());
end $$;

-- Check
select tablename, policyname, roles::text, cmd from pg_policies where schemaname = 'public' order by tablename, policyname;
