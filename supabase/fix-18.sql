-- fix-18: the shared fight for the Encounter tab.
--
-- One document holds what the whole table sees during play:
--   circle  the Unbroken Circle switch (on by default) and who's out of range
--   foes    the enemies in the current fight, as players name them from the map
--   lore    what the party has learned about each kind of enemy: AC range from hits and misses,
--           damage results, notes. Kept after a fight ends, so a returning enemy starts with what they know.
--   conc    who is concentrating on what
--   buffs   buffs one character gave others (until the session ends, until used, or until someone ends it)
--   conds   conditions each character has marked on themselves
--
-- "fight" is the live one. "fight-test" is a copy for the preview page, so testing never touches play.
-- Players change it through p_fight (no PIN, like their other table actions). The DM's "new session" reset
-- goes through dm_fight with the PIN.
--
-- Run after fix-17. Safe to run more than once.

-- the docs table only allows its original kinds; add the two fight documents
alter table public.docs drop constraint if exists docs_kind_check;
alter table public.docs add constraint docs_kind_check check (kind in ('char', 'stash', 'shop', 'house', 'journal', 'fight', 'fight-test'));

insert into docs(id, kind, data, updated_at) values
  ('fight', 'fight', '{"circle": {"on": true, "out": []}, "foes": [], "lore": {}, "conc": {}, "buffs": [], "conds": {}}'::jsonb, now()),
  ('fight-test', 'fight-test', '{"circle": {"on": true, "out": []}, "foes": [], "lore": {}, "conc": {}, "buffs": [], "conds": {}}'::jsonb, now())
on conflict (id) do nothing;

-- the AC range a list of attack rolls points to: a miss on T means AC is T+1 or more, a hit on T means T or less
create or replace function public._fight_ac(rolls jsonb) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'lo', (select max((r->>'t')::int + 1) from jsonb_array_elements(coalesce(rolls, '[]'::jsonb)) r where not (r->>'hit')::boolean),
    'hi', (select min((r->>'t')::int) from jsonb_array_elements(coalesce(rolls, '[]'::jsonb)) r where (r->>'hit')::boolean)) $$;

create or replace function public._fight_key(nm text) returns text language sql immutable as $$
  select left(lower(regexp_replace(regexp_replace(trim(coalesce(nm, '')), '\s+(#?\d+|[a-z])$', '', 'i'), '\s+', ' ', 'g')), 60) $$;

create or replace function public.p_fight(fid text, actor text, who text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; k text; k2 text; lore jsonb; f jsonb; nm text; n int; t int; txt text; arr jsonb; ids text[];
begin
  if fid not in ('fight', 'fight-test') then raise exception 'Unknown fight.'; end if;
  who := left(coalesce(nullif(who, ''), actor, '?'), 30);
  a := coalesce(a, '{}'::jsonb);
  select data into d from docs where id = fid for update;
  if d is null then raise exception 'Run fix-18 first.'; end if;

  if op = 'circle' then
    ids := array(select left(x, 30) from jsonb_array_elements_text(coalesce(a->'out', '[]'::jsonb)) x limit 7);
    d := jsonb_set(d, '{circle}', jsonb_build_object('on', coalesce((a->>'on')::boolean, true),
      'out', case when coalesce((a->>'on')::boolean, true) then '[]'::jsonb else to_jsonb(ids) end, 'by', who, 'at', now()));

  elsif op = 'foe_add' then
    nm := left(trim(coalesce(a->>'name', '')), 60);
    if nm = '' then raise exception 'Give the enemy a name.'; end if;
    k := _fight_key(nm); if k = '' then k := lower(nm); end if;
    n := greatest(1, least(coalesce((a->>'n')::int, 1), 20));
    if exists (select 1 from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' = k) then
      d := jsonb_set(d, '{foes}', (select jsonb_agg(case when x->>'k' = k then x || jsonb_build_object('n', least(40, (x->>'n')::int + n)) else x end) from jsonb_array_elements(d->'foes') x));
    else
      d := jsonb_set(d, '{foes}', coalesce(d->'foes', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('k', k, 'name', regexp_replace(nm, '\s+(#?\d+|[a-z])$', '', 'i'), 'n', n, 'by', who)));
    end if;
    if d->'lore'->k is null then
      d := jsonb_set(d, array['lore', k], jsonb_build_object('name', regexp_replace(nm, '\s+(#?\d+|[a-z])$', '', 'i'), 'rolls', '[]'::jsonb, 'dmg', '{}'::jsonb, 'notes', '[]'::jsonb));
    end if;

  elsif op = 'foe_set' then
    k := a->>'k';
    nm := nullif(left(trim(coalesce(a->>'name', '')), 60), '');
    d := jsonb_set(d, '{foes}', coalesce((select jsonb_agg(case when x->>'k' = k then x
        || case when nm is not null then jsonb_build_object('name', nm) else '{}'::jsonb end
        || case when a ? 'n' then jsonb_build_object('n', greatest(1, least((a->>'n')::int, 40))) else '{}'::jsonb end else x end)
      from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x), '[]'::jsonb));
    if nm is not null and d->'lore'->k is not null then d := jsonb_set(d, array['lore', k, 'name'], to_jsonb(nm)); end if;

  elsif op = 'foe_del' then
    d := jsonb_set(d, '{foes}', coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' <> a->>'k'), '[]'::jsonb));

  elsif op = 'foe_merge' then
    k := a->>'k'; k2 := a->>'into';
    if k = k2 or d->'lore'->k2 is null then raise exception 'Pick a different enemy to merge into.'; end if;
    lore := d->'lore'->k2;
    lore := lore || jsonb_build_object(
      'rolls', coalesce(lore->'rolls', '[]'::jsonb) || coalesce(d->'lore'->k->'rolls', '[]'::jsonb),
      'dmg', coalesce(d->'lore'->k->'dmg', '{}'::jsonb) || coalesce(lore->'dmg', '{}'::jsonb),
      'notes', coalesce(lore->'notes', '[]'::jsonb) || coalesce(d->'lore'->k->'notes', '[]'::jsonb));
    lore := lore || _fight_ac(lore->'rolls');
    d := jsonb_set(d, array['lore', k2], lore);
    d := jsonb_set(d, '{lore}', (d->'lore') - k);
    n := coalesce((select (x->>'n')::int from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' = k), 0);
    d := jsonb_set(d, '{foes}', coalesce((select jsonb_agg(case when x->>'k' = k2 then x || jsonb_build_object('n', least(40, (x->>'n')::int + n)) else x end)
      from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' <> k), '[]'::jsonb));
    if not exists (select 1 from jsonb_array_elements(d->'foes') x where x->>'k' = k2) and n > 0 then
      d := jsonb_set(d, '{foes}', d->'foes' || jsonb_build_array(jsonb_build_object('k', k2, 'name', lore->>'name', 'n', n, 'by', who)));
    end if;

  elsif op in ('roll', 'roll_undo', 'ac_reset', 'dmg', 'note', 'note_del') then
    k := a->>'k';
    lore := d->'lore'->k;
    if lore is null then raise exception 'That enemy isn’t in the list any more.'; end if;
    if op = 'roll' then
      t := (a->>'t')::int;
      if t is null or t < -5 or t > 60 then raise exception 'Enter the attack total.'; end if;
      arr := coalesce(lore->'rolls', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('by', who, 't', t, 'hit', coalesce((a->>'hit')::boolean, false), 'at', now()));
      if jsonb_array_length(arr) > 60 then arr := arr - 0; end if;
      lore := lore || jsonb_build_object('rolls', arr) || _fight_ac(arr);
    elsif op = 'roll_undo' then
      arr := coalesce(lore->'rolls', '[]'::jsonb);
      if jsonb_array_length(arr) > 0 then arr := arr - (jsonb_array_length(arr) - 1); end if;
      lore := lore || jsonb_build_object('rolls', arr) || _fight_ac(arr);
    elsif op = 'ac_reset' then
      lore := lore || '{"rolls": [], "lo": null, "hi": null}'::jsonb;
    elsif op = 'dmg' then
      txt := lower(coalesce(a->>'type', ''));
      if txt !~ '^[a-z]{3,14}$' then raise exception 'Pick a damage type.'; end if;
      if a->>'res' in ('normal', 'resist', 'immune', 'vuln') then
        lore := jsonb_set(lore, array['dmg', txt], jsonb_build_object('res', a->>'res', 'by', who));
      else
        lore := jsonb_set(lore, '{dmg}', coalesce(lore->'dmg', '{}'::jsonb) - txt);
      end if;
    elsif op = 'note' then
      txt := left(trim(coalesce(a->>'text', '')), 200);
      if txt = '' then raise exception 'Write the note first.'; end if;
      lore := jsonb_set(lore, '{notes}', coalesce(lore->'notes', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('by', who, 'text', txt, 'at', now())));
    else
      n := (a->>'i')::int;
      lore := jsonb_set(lore, '{notes}', coalesce(lore->'notes', '[]'::jsonb) - n);
    end if;
    d := jsonb_set(d, array['lore', k], lore);

  elsif op = 'fight_end' then
    d := jsonb_set(d, '{foes}', '[]'::jsonb);

  elsif op = 'conc' then
    txt := left(trim(coalesce(a->>'spell', '')), 60);
    -- whatever this character was concentrating on ends, and so do the buffs tied to it
    d := jsonb_set(d, '{buffs}', coalesce((select jsonb_agg(b) from jsonb_array_elements(coalesce(d->'buffs', '[]'::jsonb)) b
      where not (b->>'from' = who and coalesce((b->>'conc')::boolean, false))), '[]'::jsonb));
    if txt = '' then
      d := jsonb_set(d, '{conc}', coalesce(d->'conc', '{}'::jsonb) - who);
    else
      d := jsonb_set(d, array['conc', who], jsonb_build_object('spell', txt, 'at', now()));
    end if;

  elsif op = 'buff_add' then
    nm := left(trim(coalesce(a->>'name', '')), 60);
    if nm = '' then raise exception 'Name the buff.'; end if;
    ids := array(select left(x, 30) from jsonb_array_elements_text(coalesce(a->'to', '[]'::jsonb)) x limit 8);
    if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'Pick who gets it.'; end if;
    d := jsonb_set(d, '{buffs}', coalesce(d->'buffs', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'id', substr(md5(random()::text || clock_timestamp()::text), 1, 10), 'from', who, 'to', to_jsonb(ids), 'name', nm,
      'text', left(trim(coalesce(a->>'text', '')), 240),
      'last', case when a->>'last' in ('session', 'used', 'long') then a->>'last' else 'session' end,
      'conc', coalesce((a->>'conc')::boolean, false) and d->'conc'->who is not null, 'at', now())));

  elsif op = 'buff_end' then
    d := jsonb_set(d, '{buffs}', coalesce((select jsonb_agg(b) from jsonb_array_elements(coalesce(d->'buffs', '[]'::jsonb)) b where b->>'id' <> a->>'id'), '[]'::jsonb));

  elsif op = 'buff_used' then
    d := jsonb_set(d, '{buffs}', coalesce((select jsonb_agg(x) from (
        select case when b->>'id' = a->>'id' then b || jsonb_build_object('to', coalesce((select jsonb_agg(z) from jsonb_array_elements(b->'to') z where z #>> '{}' <> who), '[]'::jsonb)) else b end x
        from jsonb_array_elements(coalesce(d->'buffs', '[]'::jsonb)) b) q where jsonb_array_length(x->'to') > 0), '[]'::jsonb));

  elsif op = 'cond' then
    ids := array(select distinct left(x, 20) from jsonb_array_elements_text(coalesce(a->'list', '[]'::jsonb)) x limit 16);
    if coalesce(array_length(ids, 1), 0) = 0 then
      d := jsonb_set(d, '{conds}', coalesce(d->'conds', '{}'::jsonb) - who);
    else
      d := jsonb_set(d, array['conds', who], to_jsonb(ids));
    end if;

  else
    raise exception 'Unknown action.';
  end if;

  update docs set data = d, updated_at = now() where id = fid;
  return 'ok';
end $$;

-- New session (DM only): concentration and marked conditions clear, buffs that last the session end,
-- and the Circle goes back on. Enemies and what the party learned about them stay.
create or replace function public.dm_fight(pin text, fid text, op text) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  if not _pin_ok(pin) then return 'Wrong PIN.'; end if;
  if fid not in ('fight', 'fight-test') then raise exception 'Unknown fight.'; end if;
  select data into d from docs where id = fid for update;
  if op = 'session' then
    d := d || jsonb_build_object('conc', '{}'::jsonb, 'conds', '{}'::jsonb, 'foes', '[]'::jsonb,
      'circle', jsonb_build_object('on', true, 'out', '[]'::jsonb, 'by', 'dm', 'at', now()), 'session', now(),
      'buffs', coalesce((select jsonb_agg(b) from jsonb_array_elements(coalesce(d->'buffs', '[]'::jsonb)) b where b->>'last' <> 'session'), '[]'::jsonb));
  elsif op = 'forget' then
    d := d || '{"lore": {}, "foes": []}'::jsonb;
  else
    raise exception 'Unknown action.';
  end if;
  update docs set data = d, updated_at = now() where id = fid;
  return case op when 'session' then 'New session: concentration, conditions and session buffs cleared.' else 'Enemy notes cleared.' end;
end $$;

revoke all on function public._fight_ac(jsonb) from public, anon, authenticated;
revoke all on function public._fight_key(text) from public, anon, authenticated;
grant execute on function public.p_fight(text, text, text, text, jsonb) to anon, authenticated;
grant execute on function public.dm_fight(text, text, text) to anon, authenticated;

-- GoGeezle's Dagger of Warning: mark its "can't be surprised" effect as an aura his allies can switch on
update docs set data = jsonb_set(data, '{entries}', (select jsonb_agg(case when e->>'id' = 's5a3' then
    e || jsonb_build_object('fx', jsonb_build_array(
      jsonb_build_object('a', 'any', 'd', '', 'n', 'Advantage on initiative rolls.', 'r', '', 's', 'self', 't', 'note', 'v', '', 'w', 'note'),
      jsonb_build_object('a', 'any', 'd', '', 'n', 'He and allies within 30 ft can’t be surprised. It wakes them when combat starts.', 'r', '30', 's', 'ally', 't', 'note', 'v', '', 'w', 'aura')))
    else e end) from jsonb_array_elements(data->'entries') e)), updated_at = now()
where id = 'gogeezle' and exists (select 1 from jsonb_array_elements(data->'entries') e where e->>'id' = 's5a3');

notify pgrst, 'reload schema';
