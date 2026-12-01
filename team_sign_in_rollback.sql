-- Emergency undo for team_sign_in_step2_lock.sql: reopens every public table to the public page key,
-- as before (anyone with the page can read and change board data). The team list is kept.
do $$
declare t record; p record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'pm_team' loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t.tablename loop
      execute format('drop policy %I on public.%I', p.policyname, t.tablename);
    end loop;
    execute format('create policy "open board" on public.%I for all to anon, authenticated using (true) with check (true)', t.tablename);
  end loop;
end $$;
