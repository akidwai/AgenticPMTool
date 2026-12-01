-- Team sign-in STEP 2 of 2: lock the board to signed-in team members.
-- Run only after you have signed in to the new board and see your data.
-- Replaces every rule on every public table with one rule: signed-in team members only.
-- The public page key (anon) then gets nothing. The ticket API uses the server key and is unaffected.
do $$
declare t record; p record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'pm_team' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t.tablename loop
      execute format('drop policy %I on public.%I', p.policyname, t.tablename);
    end loop;
    execute format('create policy "team members only" on public.%I for all to authenticated using (public.hfh_is_team()) with check (public.hfh_is_team())', t.tablename);
  end loop;
end $$;

-- Check: every table should show one "team members only" rule.
select tablename, policyname, roles, cmd from pg_policies where schemaname = 'public' order by tablename;
