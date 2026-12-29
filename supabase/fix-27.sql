-- fix-27: attacks, spells and conditions on the tabletop
--  * One "action" call applies everything an attack or spell does in one go: damage, healing and temp HP
--    (party HP lives on their character sheets), conditions and lingering effects, pushes and teleports,
--    spell slots, and using up the Action, Bonus Action or Reaction.
--  * Every action can be undone (the last one first). Players can undo their own; the DM can undo anything.
--  * The DM can give monsters resistances, immunities, vulnerabilities, condition immunities and save bonuses.
--  * A short public log of what happened ("Gorc hits Wolf for 14 slashing").

-- party HP on the character sheet: apply damage, healing and temp HP (temp HP is kept on the table)
create or replace function public._bhp(d jsonb, h jsonb, x jsonb, rec jsonb) returns jsonb
language plpgsql as $$
declare id text := left(coalesce(x->>'id', ''), 40); f jsonb; inH boolean := false; hp int; mx int; t int;
  dmg int := greatest(0, least(coalesce((x->>'dmg')::int, 0), 9999)); heal int := greatest(0, least(coalesce((x->>'heal')::int, 0), 9999));
  thp int := greatest(0, least(coalesce((x->>'thp')::int, 0), 999)); ab int; c jsonb;
begin
  if d->'foes'->id is not null then f := d->'foes'->id;
  elsif h is not null and h->'foes'->id is not null then f := h->'foes'->id; inH := true; end if;
  if f is not null then
    if not inH and not (rec->'foes' ? id) then rec := jsonb_set(rec, array['foes', id], f); end if;
    hp := coalesce((f->>'hp')::int, 0); mx := coalesce((f->>'max')::int, hp); t := coalesce((f->>'thp')::int, 0);
    ab := least(t, dmg); t := t - ab; hp := greatest(0, hp - (dmg - ab)); hp := least(mx, hp + heal); t := greatest(t, thp);
    if x ? 'set' then hp := greatest(0, least(mx, (x->>'set')::int)); end if;
    f := f || jsonb_build_object('hp', hp, 'thp', t);
    if inH then h := jsonb_set(h, array['foes', id], f); else d := jsonb_set(d, array['foes', id], f); end if;
    return jsonb_build_object('d', d, 'h', h, 'rec', rec);
  end if;
  select data into c from docs where docs.id = x->>'id' and kind = 'char' for update;
  if c is null then return jsonb_build_object('d', d, 'h', h, 'rec', rec); end if;
  hp := coalesce((c->>'hp')::int, 0); mx := coalesce((c->>'hpMax')::int, hp); t := coalesce((d->'pcs'->id->>'thp')::int, 0);
  if not (rec->'pchp' ? id) then rec := jsonb_set(rec, array['pchp', id], jsonb_build_object('hp', hp, 'thp', t)); end if;
  ab := least(t, dmg); t := t - ab; hp := greatest(0, hp - (dmg - ab)); hp := least(mx, hp + heal); t := greatest(t, thp);
  if x ? 'set' then hp := greatest(0, least(mx, (x->>'set')::int)); end if;
  update docs set data = jsonb_set(data, '{hp}', to_jsonb(hp)), updated_at = now() where docs.id = x->>'id' and kind = 'char';
  if d->'pcs'->id is not null then d := jsonb_set(d, array['pcs', id, 'thp'], to_jsonb(t)); end if;
  return jsonb_build_object('d', d, 'h', h, 'rec', rec);
end $$;

-- apply one action. "by" is who sent it ('dm' or a character id); a.who is the creature acting.
create or replace function public._bact(d jsonb, h jsonb, by text, a jsonb) returns jsonb
language plpgsql as $$
declare rec jsonb; x jsonb; r jsonb; k text; who text := left(coalesce(a->>'who', ''), 40); c jsonb; lv text; su jsonb; w text; n int; lg jsonb;
begin
  rec := jsonb_build_object('by', by, 'who', who, 'label', left(coalesce(a->>'label', ''), 200), 'at', now(), 'foes', '{}'::jsonb, 'pchp', '{}'::jsonb,
    'pcs', '{}'::jsonb, 'fx', coalesce(d->'fx', '{}'::jsonb), 'combat', d->'combat', 'slots', '{}'::jsonb);
  -- damage, healing, temp HP
  for x in select * from jsonb_array_elements(coalesce(a->'hp', '[]'::jsonb)) loop
    r := _bhp(d, h, x, rec); d := r->'d'; h := case when jsonb_typeof(r->'h') = 'null' then null else r->'h' end; rec := r->'rec';
  end loop;
  -- effects and conditions
  if jsonb_typeof(a->'fx') = 'object' then
    for k in select * from jsonb_array_elements_text(coalesce(a->'fx'->'del', '[]'::jsonb)) loop
      d := jsonb_set(d, '{fx}', coalesce(d->'fx', '{}'::jsonb) - k);
    end loop;
    for x in select * from jsonb_array_elements(coalesce(a->'fx'->'add', '[]'::jsonb)) loop
      if length(x::text) > 3000 then raise exception 'That effect is too big.'; end if;
      k := left(coalesce(nullif(x->>'id', ''), 'e' || substr(md5(random()::text), 1, 8)), 40);
      d := jsonb_set(d, '{fx}', coalesce(d->'fx', '{}'::jsonb) || jsonb_build_object(k, (x - 'id') || jsonb_build_object('at', now())));
    end loop;
    if (select count(*) from jsonb_object_keys(coalesce(d->'fx', '{}'::jsonb))) > 200 then raise exception 'Too many effects on the table.'; end if;
  end if;
  -- pushes, pulls, teleports
  for x in select * from jsonb_array_elements(coalesce(a->'pos', '[]'::jsonb)) loop
    k := left(coalesce(x->>'id', ''), 40);
    if d->'pcs'->k is not null then
      if not (rec->'pcs' ? k) then rec := jsonb_set(rec, array['pcs', k], d->'pcs'->k); end if;
      d := jsonb_set(d, array['pcs', k], (d->'pcs'->k) || _bpos(x));
    elsif d->'foes'->k is not null then
      if not (rec->'foes' ? k) then rec := jsonb_set(rec, array['foes', k], d->'foes'->k); end if;
      d := jsonb_set(d, array['foes', k], (d->'foes'->k) || _bpos(x));
    elsif h is not null and h->'foes'->k is not null then
      h := jsonb_set(h, array['foes', k], (h->'foes'->k) || _bpos(x));
    end if;
  end loop;
  -- party table state: death saves (temp HP goes through hp above)
  for x in select * from jsonb_array_elements(coalesce(a->'pcset', '[]'::jsonb)) loop
    k := left(coalesce(x->>'id', ''), 40);
    if d->'pcs'->k is not null then
      if not (rec->'pcs' ? k) then rec := jsonb_set(rec, array['pcs', k], d->'pcs'->k); end if;
      if x ? 'ds' then d := jsonb_set(d, array['pcs', k, 'ds'], jsonb_build_object('s', greatest(0, least(3, coalesce((x->'ds'->>'s')::int, 0))), 'f', greatest(0, least(3, coalesce((x->'ds'->>'f')::int, 0))))); end if;
    end if;
  end loop;
  -- spell slots on the character sheet: slotUsed {"1": 2, ...}
  if jsonb_typeof(a->'slot') = 'object' then
    select data into c from docs where id = who and kind = 'char' for update;
    if c is not null then
      lv := (greatest(1, least(9, coalesce((a->'slot'->>'lvl')::int, 1))))::text; su := coalesce(c->'slotUsed', '{}'::jsonb);
      rec := jsonb_set(rec, array['slots', who], su);
      n := greatest(0, least(9, coalesce((su->>lv)::int, 0) + coalesce((a->'slot'->>'d')::int, 1)));
      update docs set data = jsonb_set(data, '{slotUsed}', su || jsonb_build_object(lv, n)), updated_at = now() where id = who and kind = 'char';
    end if;
  end if;
  -- Action, Bonus Action, Reaction
  for w in select * from jsonb_array_elements_text(coalesce(a->'use', '[]'::jsonb)) loop
    if d->'combat' is null then continue; end if;
    if w = 'reaction' then d := jsonb_set(d, array['combat', 'react', who], 'true');
    elsif w in ('action', 'bonus') and d->'combat'->'cur'->>'id' = who then d := jsonb_set(d, array['combat', 'cur', w], 'true'); end if;
  end loop;
  -- what every screen should animate
  if jsonb_typeof(a->'anim') = 'array' and length((a->'anim')::text) < 4000 then
    d := jsonb_set(d, '{anim}', jsonb_build_object('n', coalesce((d->'anim'->>'n')::int, 0) + 1, 'by', by, 'list', a->'anim'));
  end if;
  -- log and undo
  if coalesce(a->>'label', '') <> '' then
    lg := coalesce(d->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('t', now(), 'by', by, 'who', who, 'label', left(a->>'label', 200)));
    if jsonb_array_length(lg) > 30 then lg := (select jsonb_agg(e order by o) from jsonb_array_elements(lg) with ordinality t(e, o) where o > jsonb_array_length(lg) - 30); end if;
    d := jsonb_set(d, '{log}', lg);
  end if;
  if coalesce((a->>'noundo')::boolean, false) is false then
    lg := coalesce(d->'undo', '[]'::jsonb) || jsonb_build_array(rec);
    if jsonb_array_length(lg) > 12 then lg := (select jsonb_agg(e order by o) from jsonb_array_elements(lg) with ordinality t(e, o) where o > jsonb_array_length(lg) - 12); end if;
    d := jsonb_set(d, '{undo}', lg);
  end if;
  return jsonb_build_object('d', d, 'h', h);
end $$;

-- take back the last action
create or replace function public._bundoact(d jsonb, by text) returns jsonb
language plpgsql as $$
declare u jsonb := coalesce(d->'undo', '[]'::jsonb); n int := jsonb_array_length(coalesce(d->'undo', '[]'::jsonb)); rec jsonb; k text; v jsonb;
begin
  if n = 0 then raise exception 'Nothing to undo.'; end if;
  rec := u->(n - 1);
  if by <> 'dm' and rec->>'by' is distinct from by then raise exception 'The last action was someone else’s. Ask the DM to undo it.'; end if;
  for k, v in select * from jsonb_each(coalesce(rec->'foes', '{}'::jsonb)) loop
    if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k], v); end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(rec->'pcs', '{}'::jsonb)) loop
    if d->'pcs'->k is not null then d := jsonb_set(d, array['pcs', k], v); end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(rec->'pchp', '{}'::jsonb)) loop
    update docs set data = jsonb_set(data, '{hp}', v->'hp'), updated_at = now() where id = k and kind = 'char';
    if d->'pcs'->k is not null then d := jsonb_set(d, array['pcs', k, 'thp'], coalesce(v->'thp', '0')); end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(rec->'slots', '{}'::jsonb)) loop
    update docs set data = jsonb_set(data, '{slotUsed}', v), updated_at = now() where id = k and kind = 'char';
  end loop;
  d := jsonb_set(d, '{fx}', coalesce(rec->'fx', '{}'::jsonb));
  if rec->'combat' is not null and jsonb_typeof(rec->'combat') = 'object' and d->'combat' is not null then
    -- only roll back what an action touches: the current turn's pips and reactions
    d := jsonb_set(d, '{combat,react}', coalesce(rec->'combat'->'react', '{}'::jsonb));
    if rec->'combat'->'cur'->>'id' = d->'combat'->'cur'->>'id' then
      d := jsonb_set(d, '{combat,cur,action}', coalesce(rec->'combat'->'cur'->'action', 'false'));
      d := jsonb_set(d, '{combat,cur,bonus}', coalesce(rec->'combat'->'cur'->'bonus', 'false'));
    end if;
  end if;
  d := jsonb_set(d, '{undo}', coalesce((select jsonb_agg(e order by o) from jsonb_array_elements(u) with ordinality t(e, o) where o < n), '[]'::jsonb));
  d := jsonb_set(d, '{log}', coalesce(d->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('t', now(), 'by', by, 'who', rec->>'who', 'label', 'Undone: ' || coalesce(rec->>'label', 'last action'))));
  return d;
end $$;
revoke all on function public._bhp(jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public._bact(jsonb, jsonb, text, jsonb) from public, anon, authenticated;
revoke all on function public._bundoact(jsonb, text) from public, anon, authenticated;

-- players: act as their own character (or something they summoned, id "<me>:<thing>")
create or replace function public.p_board_act(bid text, actor text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; me text := left(coalesce(actor, ''), 30); r jsonb; who text;
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  if not exists (select 1 from docs where id = me and kind = 'char') then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  if d is null then raise exception 'Run fix-23 first.'; end if;
  if coalesce((a->>'undo')::boolean, false) then d := _bundoact(d, me);
  else
    who := coalesce(a->>'who', me);
    if who <> me and who not like me || ':%' then raise exception 'You can only act as your own character.'; end if;
    a := a || jsonb_build_object('who', who);
    if jsonb_typeof(a->'slot') = 'object' and who <> me then a := a - 'slot'; end if;
    r := _bact(d, null, me, a); d := r->'d';
  end if;
  if a ? 'roll' then d := _broll(d, me, a->'roll'); end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return 'ok';
end $$;

-- the DM: act as anyone, and set monster stats
create or replace function public.dm_board_act(pin text, bid text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; h jsonb; hid text := bid || '-dm'; r jsonb; k text; p jsonb; f jsonb;
begin
  if not _pin_ok(pin) then return 'Wrong PIN.'; end if;
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  select data into d from docs where id = bid for update;
  select data into h from dm_docs where id = hid for update;
  if d is null or h is null then raise exception 'Run fix-23 first.'; end if;
  if coalesce((a->>'undo')::boolean, false) then d := _bundoact(d, 'dm');
  elsif jsonb_typeof(a->'foeset') = 'object' then
    k := left(coalesce(a->'foeset'->>'id', ''), 40);
    p := (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(coalesce(a->'foeset'->'patch', '{}'::jsonb))
          where key in ('name', 'kind', 'size', 'ac', 'max', 'hp', 'speed', 'init', 'res', 'imm', 'vul', 'cimm', 'saves', 'atks', 'notes', 'col', 'cr', 'scores', 'fly'));
    if length(p::text) > 6000 then raise exception 'Too much for one monster.'; end if;
    if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k], (d->'foes'->k) || p); end if;
    if h->'foes'->k is not null then h := jsonb_set(h, array['foes', k], (h->'foes'->k) || p); end if;
  else
    r := _bact(d, h, 'dm', a); d := r->'d'; h := r->'h';
  end if;
  if a ? 'roll' then d := _broll(d, 'dm', a->'roll'); end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  update dm_docs set data = h, updated_at = now() where id = hid;
  return 'ok';
end $$;
grant execute on function public.p_board_act(text, text, jsonb) to anon, authenticated;
grant execute on function public.dm_board_act(text, text, jsonb) to anon, authenticated;
select 'fix-27 done' as status;
