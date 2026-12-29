-- fix-26: richer dice rolls, initiative swaps, and undoing Dash
--  * A shared roll now keeps what it was for: a check, an attack against an AC, a save against a DC, or damage
--    by type, with advantage, disadvantage and crits, and whether it hit or passed.
--  * Alert: swap initiative with a willing ally (the player who has Alert, or the DM).
--  * Turning Dash off also gives the Action back.

create or replace function public._broll(d jsonb, by text, a jsonb) returns jsonb
language sql as $$
  select jsonb_set(d, '{roll}', jsonb_strip_nulls(jsonb_build_object('n', coalesce((d->'roll'->>'n')::int, 0) + 1, 'by', by, 'at', now(),
    'who', left(coalesce(a->>'who', ''), 60), 'whoId', left(coalesce(a->>'whoId', ''), 40), 'why', left(coalesce(a->>'why', ''), 80), 'mod', coalesce((a->>'mod')::int, 0),
    'dice', coalesce(a->'dice', '[]'::jsonb), 'total', coalesce((a->>'total')::int, 0), 'seed', coalesce((a->>'seed')::bigint, 0),
    'phys', coalesce((a->>'phys')::boolean, true), 'col', left(coalesce(a->>'col', ''), 9),
    'kind', left(coalesce(a->>'kind', 'check'), 10), 'vs', (a->>'vs')::int, 'ok', (a->>'ok')::boolean, 'crit', (a->>'crit')::boolean,
    'adv', left(coalesce(a->>'adv', ''), 4), 'target', left(coalesce(a->>'target', ''), 60), 'parts', a->'parts', 'sx', (a->>'sx')::numeric, 'sz', (a->>'sz')::numeric)))
$$;

-- swap two creatures' places in the initiative order
create or replace function public._bswap(d jsonb, a text, b text) returns jsonb
language plpgsql as $$
declare o jsonb := coalesce(d->'combat'->'order', '[]'::jsonb); ia int; ib int; ea jsonb; eb jsonb; v jsonb;
begin
  select ord - 1 into ia from jsonb_array_elements(o) with ordinality t(x, ord) where x->>'id' = a;
  select ord - 1 into ib from jsonb_array_elements(o) with ordinality t(x, ord) where x->>'id' = b;
  if ia is null or ib is null then raise exception 'Both of you need to be in the initiative order.'; end if;
  ea := o->ia; eb := o->ib; v := ea->'init';
  o := jsonb_set(jsonb_set(o, array[ia::text], eb || jsonb_build_object('init', v)), array[ib::text], ea || jsonb_build_object('init', eb->'init'));
  d := jsonb_set(d, '{combat,order}', o);
  -- if one of them is up right now, keep the turn pointing at whoever is in that slot
  if d->'combat'->>'phase' = 'on' then
    if (d->'combat'->>'turn')::int in (ia, ib) then d := jsonb_set(d, '{combat,cur}', _bturn(o->((d->'combat'->>'turn')::int)->>'id')); end if;
  end if;
  return d;
end $$;
revoke all on function public._broll(jsonb, text, jsonb) from public, anon, authenticated;
revoke all on function public._bswap(jsonb, text, text) from public, anon, authenticated;

-- players: add the swap; turning Dash off gives the Action back
create or replace function public.p_board(bid text, actor text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; me text := left(coalesce(actor, ''), 30); c jsonb; inC boolean; w text; onv boolean;
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  if not exists (select 1 from docs where id = me and kind = 'char') then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  if d is null then raise exception 'Run fix-23 first.'; end if;
  c := d->'combat'; inC := coalesce(c->>'phase', '') = 'on';

  if op = 'move' then
    if inC and d->'pcs'->me is not null then d := _btmove(d, me, a, false);
    else d := jsonb_set(d, array['pcs', me], coalesce(d->'pcs'->me, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now())); end if;
  elsif op = 'place' then
    if inC and d->'pcs'->me is not null then raise exception 'In combat, move on your turn instead.'; end if;
    d := jsonb_set(d, array['pcs', me], coalesce(d->'pcs'->me, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));
  elsif op = 'undo' then
    if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
    d := _bundo(d, false);
  elsif op = 'use' then
    w := a->>'what'; onv := coalesce((a->>'on')::boolean, true);
    if w = 'reaction' then
      if not inC then raise exception 'Not in combat.'; end if;
      d := jsonb_set(d, array['combat', 'react', me], to_jsonb(onv));
    elsif w in ('action', 'bonus', 'dash') then
      if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
      if w = 'dash' and not onv and coalesce((c->'cur'->>'move')::int, 0) > coalesce((a->>'speed')::int, 9999) then
        raise exception 'You’ve already moved farther than your speed. Undo a move first.';
      end if;
      d := jsonb_set(d, array['combat', 'cur', w], to_jsonb(onv));
      if w = 'dash' then d := jsonb_set(d, '{combat,cur,action}', to_jsonb(onv)); end if;
    else raise exception 'Unknown.'; end if;
  elsif op = 'end' then
    if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
    d := _bnext(d);
  elsif op = 'init' then
    if coalesce(c->>'phase', '') not in ('init', 'on') then raise exception 'Nobody has called for initiative.'; end if;
    d := _binit(d, me, 'pc', coalesce((a->>'total')::int, 0), coalesce((a->>'dex')::int, 0));
  elsif op = 'swap' then                         -- Alert: trade places with a willing ally
    if c is null then raise exception 'Not in combat.'; end if;
    if d->'pcs'->(a->>'with') is null then raise exception 'Swap with someone in the party.'; end if;
    d := _bswap(d, me, a->>'with');
  elsif op = 'roll' then
    null;
  else
    raise exception 'Unknown move.';
  end if;
  if a ? 'roll' then d := _broll(d, me, a->'roll'); end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return 'ok';
end $$;

-- the DM: add the swap; turning Dash off gives the Action back
create or replace function public.dm_board(pin text, bid text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; h jsonb; k text; f jsonb; ids text[]; hid text := bid || '-dm'; c jsonb; inC boolean; x jsonb; onv boolean;
begin
  if not _pin_ok(pin) then return 'Wrong PIN.'; end if;
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  select data into d from docs where id = bid for update;
  select data into h from dm_docs where id = hid for update;
  if d is null or h is null then raise exception 'Run fix-23 first.'; end if;
  k := left(coalesce(a->>'id', ''), 40);
  c := d->'combat'; inC := coalesce(c->>'phase', '') = 'on';

  if op = 'pc_move' then
    if inC and coalesce((a->>'turn')::boolean, false) then d := _btmove(d, k, a, false);
    else d := jsonb_set(d, array['pcs', k], coalesce(d->'pcs'->k, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now())); end if;
  elsif op = 'foe_add' then
    if k = '' then k := 'f' || substr(md5(random()::text), 1, 8); end if;
    f := jsonb_build_object('name', left(coalesce(nullif(trim(a->>'name'), ''), 'Monster'), 60),
           'kind', left(coalesce(a->>'kind', 'humanoid'), 20), 'size', left(coalesce(a->>'size', 'M'), 2),
           'hp', greatest(1, least(coalesce((a->>'hp')::int, 10), 999)), 'max', greatest(1, least(coalesce((a->>'hp')::int, 10), 999)),
           'ac', greatest(1, least(coalesce((a->>'ac')::int, 12), 30)), 'speed', greatest(0, least(coalesce((a->>'speed')::int, 30), 120)),
           'init', greatest(-5, least(coalesce((a->>'init')::int, 0), 15)),
           'col', left(coalesce(a->>'col', '#7a4a3a'), 9)) || _bpos(a);
    h := jsonb_set(h, array['foes', k], f);
  elsif op = 'foe_move' then
    if inC and coalesce((a->>'turn')::boolean, false) and d->'foes'->k is not null then d := _btmove(d, k, a, true);
    else
      if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k], (d->'foes'->k) || _bpos(a)); end if;
      if h->'foes'->k is not null then h := jsonb_set(h, array['foes', k], (h->'foes'->k) || _bpos(a)); end if;
    end if;
  elsif op = 'foe_hp' then
    if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k, 'hp'], to_jsonb(greatest(0, least(coalesce((a->>'hp')::int, 0), 999)))); end if;
    if h->'foes'->k is not null then h := jsonb_set(h, array['foes', k, 'hp'], to_jsonb(greatest(0, least(coalesce((a->>'hp')::int, 0), 999)))); end if;
  elsif op = 'reveal' then
    ids := case when k = '*' then array(select jsonb_object_keys(coalesce(h->'foes', '{}'::jsonb))) else array[k] end;
    foreach k in array ids loop
      if h->'foes'->k is not null then d := jsonb_set(d, array['foes', k], h->'foes'->k); h := jsonb_set(h, '{foes}', (h->'foes') - k); end if;
    end loop;
  elsif op = 'hide' then
    if d->'foes'->k is not null then h := jsonb_set(h, array['foes', k], d->'foes'->k); d := jsonb_set(d, '{foes}', (d->'foes') - k); end if;
  elsif op = 'foe_del' then
    d := jsonb_set(d, '{foes}', coalesce(d->'foes', '{}'::jsonb) - k);
    h := jsonb_set(h, '{foes}', coalesce(h->'foes', '{}'::jsonb) - k);
  elsif op = 'roof' then
    d := jsonb_set(d, '{roof}', to_jsonb(coalesce((a->>'on')::boolean, true)));
  elsif op = 'reset' then
    d := jsonb_set(jsonb_set(d, '{pcs}', '{}'::jsonb), '{foes}', '{}'::jsonb) - 'combat';
    h := jsonb_set(h, '{foes}', '{}'::jsonb);
  elsif op = 'combat_start' then
    d := jsonb_set(d, '{combat}', jsonb_build_object('phase', 'init', 'round', 1, 'turn', -1, 'order', '[]'::jsonb, 'react', '{}'::jsonb));
  elsif op = 'init' then
    d := _binit(d, k, coalesce(a->>'kind', 'foe'), coalesce((a->>'total')::int, 0), coalesce((a->>'dex')::int, 0));
  elsif op = 'inits' then
    for x in select * from jsonb_array_elements(coalesce(a->'list', '[]'::jsonb)) loop
      d := _binit(d, x->>'id', coalesce(x->>'kind', 'foe'), coalesce((x->>'total')::int, 0), coalesce((x->>'dex')::int, 0));
    end loop;
  elsif op = 'init_del' then
    d := jsonb_set(d, '{combat,order}', coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(d->'combat'->'order', '[]'::jsonb)) e where e->>'id' <> k), '[]'::jsonb));
  elsif op = 'swap' then
    d := _bswap(d, k, a->>'with');
  elsif op = 'combat_begin' then
    if jsonb_array_length(coalesce(c->'order', '[]'::jsonb)) = 0 then raise exception 'Nobody has rolled initiative yet.'; end if;
    d := jsonb_set(jsonb_set(jsonb_set(d, '{combat,phase}', '"on"'), '{combat,turn}', '-1'), '{combat,round}', '1');
    d := _bnext(d);
  elsif op = 'next' then
    if not inC then raise exception 'Not in combat.'; end if;
    d := _bnext(d);
  elsif op = 'undo' then
    if not inC then raise exception 'Not in combat.'; end if;
    d := _bundo(d, d->'foes'->(c->'cur'->>'id') is not null);
  elsif op = 'use' then
    onv := coalesce((a->>'on')::boolean, true);
    if a->>'what' = 'reaction' then d := jsonb_set(d, array['combat', 'react', k], to_jsonb(onv));
    else
      d := jsonb_set(d, array['combat', 'cur', a->>'what'], to_jsonb(onv));
      if a->>'what' = 'dash' then d := jsonb_set(d, '{combat,cur,action}', to_jsonb(onv)); end if;
    end if;
  elsif op = 'combat_end' then
    d := d - 'combat';
  elsif op = 'roll' then
    null;
  else
    raise exception 'Unknown table action.';
  end if;

  if a ? 'roll' then d := _broll(d, 'dm', a->'roll'); end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  update dm_docs set data = h, updated_at = now() where id = hid;
  return 'ok';
end $$;
grant execute on function public.p_board(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.dm_board(text, text, text, jsonb) to anon, authenticated;
select 'fix-26 done' as status;
