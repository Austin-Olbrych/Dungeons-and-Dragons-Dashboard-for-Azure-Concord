-- fix-32: monster abilities and rests.
-- 1. Monsters keep their legendary actions, Legendary Resistance, reactions, spellcasting,
--    regeneration and senses when you add them to the table (the old list dropped them).
-- 2. Short and long rests: hit dice, HP, spell slots and limited uses.
-- Safe to run more than once.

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
          where key in ('name', 'kind', 'size', 'ac', 'max', 'hp', 'speed', 'init', 'res', 'imm', 'vul', 'cimm', 'saves', 'atks', 'notes', 'col', 'cr', 'scores', 'fly',
                        'leg', 'legActs', 'lres', 'reacts', 'spells', 'regen', 'dv', 'senses'));
    if length(p::text) > 20000 then raise exception 'Too much for one monster.'; end if;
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
grant execute on function public.dm_board_act(text, text, jsonb) to anon, authenticated;

-- hit die size by class
create or replace function public._hd_die(cls text) returns int
language sql immutable as $$
  select case
    when cls ~* 'barbarian' then 12
    when cls ~* 'fighter|paladin|ranger' then 10
    when cls ~* 'sorcerer|wizard' then 6
    else 8 end
$$;

-- one character rests.
-- short: spends p_n hit dice (the client rolls them and sends the healing), refills short-rest uses.
-- long: full HP, all spell slots, short/long-rest and dawn uses, back half the hit dice (at least 1).
create or replace function public._rest_one(p_id text, p_kind text, p_n int, p_heal int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c jsonb; lv int; used int; mx int; hp int; ents jsonb; back int;
begin
  select data into c from docs where id = p_id and kind = 'char' for update;
  if c is null then raise exception 'No such character.'; end if;
  lv := greatest(1, coalesce(nullif(substring(c->>'cls' from '(\d+)'), '')::int, 1));
  used := greatest(0, least(lv, coalesce((c->>'hdUsed')::int, 0)));
  mx := coalesce((c->>'hpMax')::int, 0); hp := coalesce((c->>'hp')::int, 0);
  if p_kind = 'short' then
    p_n := greatest(0, least(coalesce(p_n, 0), lv - used));
    hp := least(mx, hp + greatest(0, least(coalesce(p_heal, 0), p_n * 40)));
    used := used + p_n;
    ents := (select coalesce(jsonb_agg(case when e->>'reset' = 'SR' and coalesce((e->>'uses')::int, 0) > 0
                                            then e || jsonb_build_object('left', (e->>'uses')::int) else e end), '[]'::jsonb)
             from jsonb_array_elements(coalesce(c->'entries', '[]'::jsonb)) e);
  elsif p_kind = 'long' then
    if hp < 1 then
      -- a long rest needs at least 1 HP to do anything
      return jsonb_build_object('id', p_id, 'skipped', true);
    end if;
    back := greatest(1, lv / 2);
    used := greatest(0, used - back); hp := mx;
    ents := (select coalesce(jsonb_agg(case when e->>'reset' in ('SR', 'LR', 'dawn') and coalesce((e->>'uses')::int, 0) > 0
                                            then e || jsonb_build_object('left', (e->>'uses')::int) else e end), '[]'::jsonb)
             from jsonb_array_elements(coalesce(c->'entries', '[]'::jsonb)) e);
    update docs set data = jsonb_set(data, '{slotUsed}', '{}'::jsonb) where id = p_id and kind = 'char';
  else raise exception 'Short or long?';
  end if;
  update docs set data = data || jsonb_build_object('hp', hp, 'hdUsed', used, 'entries', ents), updated_at = now()
    where id = p_id and kind = 'char';
  return jsonb_build_object('id', p_id, 'hp', hp, 'hdUsed', used, 'hdMax', lv);
end $$;

-- a player spends their own hit dice on a short rest
create or replace function public.p_rest(p_actor text, p_n int, p_heal int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return _rest_one(left(coalesce(p_actor, ''), 40), 'short', p_n, p_heal);
end $$;

-- the DM rests one or more characters (long rests are DM-only)
drop function if exists public.dm_rest(text, text[], text, int, int);
create or replace function public.dm_rest(pin text, p_ids jsonb, p_kind text, p_n int default 0, p_heal int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare out jsonb := '[]'::jsonb; k text;
begin
  if not _pin_ok(pin) then raise exception 'Wrong PIN.'; end if;
  for k in select left(x, 40) from jsonb_array_elements_text(coalesce(p_ids, '[]'::jsonb)) x loop
    out := out || jsonb_build_array(_rest_one(k, p_kind, p_n, p_heal));
    if p_kind = 'long' then
      -- temp HP and death saves clear on the table
      update docs set data = jsonb_set(data, array['pcs', k], (data->'pcs'->k) - 'thp' - 'ds'), updated_at = now()
        where id in ('board', 'board-test') and data->'pcs'->k is not null;
    end if;
  end loop;
  return out;
end $$;

grant execute on function public.p_rest(text, int, int) to anon, authenticated;
grant execute on function public.dm_rest(text, jsonb, text, int, int) to anon, authenticated;
select 'fix-32 done' as status;
