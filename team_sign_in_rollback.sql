-- Emergency undo for team_sign_in_step2_lock.sql: puts back the open rules the board had before
-- (anyone with the page key could read and change board data). The team list is kept.
do $$
declare t text;
begin
  foreach t in array array['tasks','members','projects'] loop
    execute format('drop policy if exists "team members only" on public.%I', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "public insert" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "public update" on public.%I for update to anon, authenticated using (true) with check (true)', t);
    execute format('create policy "public delete" on public.%I for delete to anon, authenticated using (true)', t);
  end loop;
  foreach t in array array['pm_settings','pm_stakeholders','pm_tickets'] loop
    execute format('drop policy if exists "team members only" on public.%I', t);
    execute format('create policy "board read" on public.%I for select to anon, authenticated using (true)', t);
    execute format('create policy "board insert" on public.%I for insert to anon, authenticated with check (true)', t);
    execute format('create policy "board update" on public.%I for update to anon, authenticated using (true) with check (true)', t);
  end loop;
  drop policy if exists "team members read" on public.events;
  create policy "authenticated read" on public.events for select to authenticated using (true);
end $$;
