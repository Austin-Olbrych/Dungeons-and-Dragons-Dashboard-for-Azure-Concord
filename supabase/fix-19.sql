-- fix-19: the Encounter board, round two.
--  * Each enemy in a fight is numbered (Assassin 1, 2, 3...) and each number has its own look: fresh, hurt, bloodied, near death, down.
--  * A hit is logged with its damage type (and how the enemy took it) in one go.
--  * Spells and effects that make an enemy save: ability, DC, passed or failed. Over time the party sees which saves it's good or bad at.
--  * "Seen from it": what an enemy did to the party (attacks with their rolls, saves it forced with their DCs).
-- Run after fix-18. Safe to run more than once.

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
      'notes', coalesce(lore->'notes', '[]'::jsonb) || coalesce(d->'lore'->k->'notes', '[]'::jsonb),
      'saves', coalesce(lore->'saves', '[]'::jsonb) || coalesce(d->'lore'->k->'saves', '[]'::jsonb),
      'seen', coalesce(lore->'seen', '[]'::jsonb) || coalesce(d->'lore'->k->'seen', '[]'::jsonb));
    lore := lore || _fight_ac(lore->'rolls');
    d := jsonb_set(d, array['lore', k2], lore);
    d := jsonb_set(d, '{lore}', (d->'lore') - k);
    n := coalesce((select (x->>'n')::int from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' = k), 0);
    d := jsonb_set(d, '{foes}', coalesce((select jsonb_agg(case when x->>'k' = k2 then x || jsonb_build_object('n', least(40, (x->>'n')::int + n)) else x end)
      from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x where x->>'k' <> k), '[]'::jsonb));
    if not exists (select 1 from jsonb_array_elements(d->'foes') x where x->>'k' = k2) and n > 0 then
      d := jsonb_set(d, '{foes}', d->'foes' || jsonb_build_array(jsonb_build_object('k', k2, 'name', lore->>'name', 'n', n, 'by', who)));
    end if;

  elsif op = 'foe_st' then
    -- how one numbered enemy looks: fresh, hurt, bloodied, near death, down
    if a->>'st' not in ('fresh', 'hurt', 'bloodied', 'near', 'down') then raise exception 'Pick how it looks.'; end if;
    d := jsonb_set(d, '{foes}', coalesce((select jsonb_agg(case when x->>'k' = a->>'k'
        then x || jsonb_build_object('st', coalesce(x->'st', '{}'::jsonb) || jsonb_build_object(greatest(1, (a->>'i')::int)::text, a->>'st')) else x end)
      from jsonb_array_elements(coalesce(d->'foes', '[]'::jsonb)) x), '[]'::jsonb));

  elsif op in ('roll', 'roll_undo', 'ac_reset', 'dmg', 'note', 'note_del', 'save', 'save_del', 'seen', 'seen_del') then
    k := a->>'k';
    lore := d->'lore'->k;
    if lore is null then raise exception 'That enemy isn’t in the list any more.'; end if;
    if op = 'roll' then
      t := (a->>'t')::int;
      if t is null or t < -5 or t > 60 then raise exception 'Enter the attack total.'; end if;
      arr := coalesce(lore->'rolls', '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('by', who, 't', t, 'hit', coalesce((a->>'hit')::boolean, false),
        'i', (a->>'i')::int, 'type', nullif(lower(a->>'type'), ''), 'at', now())));
      if coalesce((a->>'hit')::boolean, false) and lower(coalesce(a->>'type', '')) ~ '^[a-z]{3,14}$' and a->>'res' in ('normal', 'resist', 'immune', 'vuln') then
        lore := jsonb_set(lore, array['dmg', lower(a->>'type')], jsonb_build_object('res', a->>'res', 'by', who));
      end if;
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
    elsif op = 'save' then
      -- a spell or effect that made it save: which ability, the DC, and whether it passed
      if coalesce(a->>'ab', '') not in ('str', 'dex', 'con', 'int', 'wis', 'cha') then raise exception 'Pick the ability it saved with.'; end if;
      t := (a->>'dc')::int;
      if t is null or t < 1 or t > 40 then raise exception 'Enter the save DC.'; end if;
      arr := coalesce(lore->'saves', '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('by', who, 'ab', a->>'ab', 'dc', t,
        'pass', coalesce((a->>'pass')::boolean, false), 'spell', nullif(left(trim(coalesce(a->>'spell', '')), 60), ''), 'i', (a->>'i')::int,
        'type', nullif(lower(coalesce(a->>'type', '')), ''), 'at', now())));
      if jsonb_array_length(arr) > 60 then arr := arr - 0; end if;
      lore := lore || jsonb_build_object('saves', arr);
      if lower(coalesce(a->>'type', '')) ~ '^[a-z]{3,14}$' and a->>'res' in ('normal', 'resist', 'immune', 'vuln') then
        lore := jsonb_set(lore, array['dmg', lower(a->>'type')], jsonb_build_object('res', a->>'res', 'by', who));
      end if;
    elsif op = 'seen' then
      -- something it did to the party: an attack (its roll, hit or miss) or a save it forced (ability, DC, result)
      txt := left(trim(coalesce(a->>'what', '')), 60);
      if txt = '' then raise exception 'Name what it used.'; end if;
      arr := coalesce(lore->'seen', '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('by', who, 'what', txt,
        'kind', case when a->>'kind' = 'save' then 'save' else 'atk' end, 't', (a->>'t')::int, 'hit', (a->>'hit')::boolean,
        'ab', case when a->>'ab' in ('str', 'dex', 'con', 'int', 'wis', 'cha') then a->>'ab' end, 'dc', (a->>'dc')::int,
        'pass', (a->>'pass')::boolean, 'type', nullif(lower(coalesce(a->>'type', '')), ''), 'at', now())));
      if jsonb_array_length(arr) > 60 then arr := arr - 0; end if;
      lore := lore || jsonb_build_object('seen', arr);
    elsif op in ('save_del', 'seen_del') then
      txt := case op when 'save_del' then 'saves' else 'seen' end;
      lore := jsonb_set(lore, array[txt], coalesce(lore->txt, '[]'::jsonb) - (a->>'n')::int);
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

grant execute on function public.p_fight(text, text, text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
