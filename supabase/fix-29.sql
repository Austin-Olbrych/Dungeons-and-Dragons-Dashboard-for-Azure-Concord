-- fix-29: searching bodies for loot
--  * The DM gives monsters loot in the monster builder. It stays hidden (dm_docs "loot", PIN only).
--  * Damage rolls shown on the table carry the damage that actually landed, after resistances.
--  * A player clicks a fallen monster and rolls Investigation. Every item whose DC they meet is found:
--    it shows on the table for everyone, and the finder can take it into their inventory (or gold into their purse).

-- search a body: total is the Investigation roll; returns what was found
create or replace function public.p_loot_search(bid text, actor text, foe text, total int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb; l jsonb; me text := left(coalesce(actor, ''), 30); k text := left(coalesce(foe, ''), 40); items jsonb; it jsonb; i int := 0; found jsonb := '[]'::jsonb; t int := greatest(0, least(coalesce(total, 0), 60));
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  if not exists (select 1 from docs where id = me and kind = 'char') then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  if d->'foes'->k is null then raise exception 'There’s nothing there to search.'; end if;
  if coalesce((d->'foes'->k->>'hp')::int, 1) > 0 then raise exception 'It isn’t down yet.'; end if;
  select data into l from dm_docs where id = 'loot' for update;
  items := coalesce(l->(bid || ':' || k), '[]'::jsonb);
  for it in select * from jsonb_array_elements(items) loop
    if not coalesce((it->>'found')::boolean, false) and t >= coalesce((it->>'dc')::int, 10) then
      items := jsonb_set(items, array[i::text, 'found'], 'true');
      found := found || jsonb_build_array((it - 'dc') || jsonb_build_object('i', i, 'by', me));
    end if;
    i := i + 1;
  end loop;
  if l is not null then update dm_docs set data = jsonb_set(data, array[bid || ':' || k], items), updated_at = now() where id = 'loot'; end if;
  -- what's been found shows on the table for everyone
  d := jsonb_set(d, '{loot}', coalesce(d->'loot', '{}'::jsonb));
  d := jsonb_set(d, array['loot', k], coalesce(d->'loot'->k, '[]'::jsonb) || found);
  d := jsonb_set(d, array['searched', k], coalesce(d->'searched'->k, '{}'::jsonb) || jsonb_build_object(me, t));
  d := jsonb_set(d, '{log}', coalesce(d->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('t', now(), 'by', me, 'who', me, 'label',
         (select coalesce(c.data->>'name', me) from docs c where c.id = me) || ' searches ' || coalesce(d->'foes'->k->>'name', 'the body') || ' (' || t || '): ' ||
         case when jsonb_array_length(found) = 0 then 'nothing new' else jsonb_array_length(found) || ' thing' || case when jsonb_array_length(found) > 1 then 's' else '' end || ' found' end)));
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return found;
end $$;

-- take something that was found: coins go to the purse, everything else into the inventory
create or replace function public.p_loot_take(bid text, actor text, foe text, idx int) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; c jsonb; me text := left(coalesce(actor, ''), 30); k text := left(coalesce(foe, ''), 40); lst jsonb; it jsonb; pos int; gp numeric; e jsonb;
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  select data into c from docs where id = me and kind = 'char' for update;
  if c is null then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  lst := coalesce(d->'loot'->k, '[]'::jsonb);
  select e2, o - 1 into it, pos from jsonb_array_elements(lst) with ordinality t(e2, o) where (e2->>'i')::int = idx limit 1;
  if it is null then raise exception 'That isn’t here any more.'; end if;
  if coalesce((it->>'taken')::boolean, false) then raise exception 'Someone already took it.'; end if;
  gp := (regexp_match(coalesce(it->>'name', ''), '^\s*(\d+(?:\.\d+)?)\s*gp\s*$', 'i'))[1]::numeric;
  if gp is not null then
    update docs set data = jsonb_set(data, '{gold}', to_jsonb(coalesce((data->>'gold')::numeric, 0) + gp * greatest(1, coalesce((it->>'qty')::int, 1)))), updated_at = now() where id = me;
  else
    e := jsonb_build_object('id', 'l' || substr(md5(random()::text), 1, 8), 'name', left(coalesce(it->>'name', 'Something'), 80), 'kind', 'item',
      'qty', greatest(1, coalesce((it->>'qty')::int, 1)), 'desc', left(coalesce(it->>'desc', ''), 600), 'rarity', coalesce(it->>'rarity', 'common'),
      'value', coalesce((it->>'value')::numeric, 0), 'weight', 0, 'fx', '[]'::jsonb, 'uses', 0, 'left', 0, 'reset', '', 'active', false,
      'attune', false, 'attuned', false, 'hot', false, 'plain', coalesce(it->>'rarity', 'common') in ('', 'common', 'mundane'), 'quest', false);
    update docs set data = jsonb_set(data, '{entries}', coalesce(data->'entries', '[]'::jsonb) || jsonb_build_array(e)), updated_at = now() where id = me;
  end if;
  d := jsonb_set(d, array['loot', k, pos::text], it || jsonb_build_object('taken', true, 'takenBy', me));
  d := jsonb_set(d, '{log}', coalesce(d->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('t', now(), 'by', me, 'who', me, 'label',
         coalesce(c->>'name', me) || ' takes ' || coalesce(it->>'name', 'something') || case when coalesce((it->>'qty')::int, 1) > 1 then ' ×' || (it->>'qty') else '' end)));
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return 'ok';
end $$;
grant execute on function public.p_loot_search(text, text, text, int) to anon, authenticated;
grant execute on function public.p_loot_take(text, text, text, int) to anon, authenticated;
-- dice rolls on the table also carry the damage that actually landed after resistances
create or replace function public._broll(d jsonb, by text, a jsonb) returns jsonb
language sql as $$
  select jsonb_set(d, '{roll}', jsonb_strip_nulls(jsonb_build_object('n', coalesce((d->'roll'->>'n')::int, 0) + 1, 'by', by, 'at', now(),
    'who', left(coalesce(a->>'who', ''), 60), 'whoId', left(coalesce(a->>'whoId', ''), 40), 'why', left(coalesce(a->>'why', ''), 80), 'mod', coalesce((a->>'mod')::int, 0),
    'dice', coalesce(a->'dice', '[]'::jsonb), 'total', coalesce((a->>'total')::int, 0), 'seed', coalesce((a->>'seed')::bigint, 0),
    'phys', coalesce((a->>'phys')::boolean, true), 'col', left(coalesce(a->>'col', ''), 9),
    'kind', left(coalesce(a->>'kind', 'check'), 10), 'vs', (a->>'vs')::int, 'ok', (a->>'ok')::boolean, 'crit', (a->>'crit')::boolean,
    'adv', left(coalesce(a->>'adv', ''), 4), 'target', left(coalesce(a->>'target', ''), 60), 'parts', a->'parts', 'final', (a->>'final')::int, 'why2', left(coalesce(a->>'why2', ''), 80), 'sx', (a->>'sx')::numeric, 'sz', (a->>'sz')::numeric)))
$$;

select 'fix-29 done' as status;
