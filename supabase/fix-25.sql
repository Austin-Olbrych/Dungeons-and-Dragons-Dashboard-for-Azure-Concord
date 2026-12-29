-- fix-25: turns on the tabletop
--  * combat: initiative order, rounds, whose turn it is, and what they've used this turn
--    (feet moved, Action, Bonus action, Reaction, Dash), with a move log so moves can be undone.
--  * In combat a player can only walk their own mini on their own turn, and never past their speed.
--  * Dice rolls are shared through the board so every screen plays the same throw.

-- the active creature's turn record, fresh
create or replace function public._bturn(id text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', id, 'move', 0, 'dash', false, 'action', false, 'bonus', false, 'log', '[]'::jsonb)
$$;

-- move to the next creature in the order (skipping anyone no longer on the table)
create or replace function public._bnext(d jsonb) returns jsonb
language plpgsql as $$
declare c jsonb := d->'combat'; n int; i int; t int; id text; k int := 0;
begin
  n := jsonb_array_length(coalesce(c->'order', '[]'::jsonb));
  if n = 0 then return d; end if;
  t := coalesce((c->>'turn')::int, -1);
  loop
    t := t + 1; k := k + 1;
    if t >= n then t := 0; c := jsonb_set(c, '{round}', to_jsonb(coalesce((c->>'round')::int, 1) + 1)); end if;
    id := c->'order'->t->>'id';
    exit when d->'pcs'->id is not null or d->'foes'->id is not null or k > n;
  end loop;
  c := jsonb_set(jsonb_set(c, '{turn}', to_jsonb(t)), '{cur}', _bturn(id));
  c := jsonb_set(c, array['react', id], 'false'::jsonb);            -- your reaction comes back at the start of your turn
  return jsonb_set(d, '{combat}', c);
end $$;

-- sort the order: initiative high to low, then Dex bonus, then a coin flip that was stored when they rolled
create or replace function public._bsort(o jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_agg(e order by (e->>'init')::int desc nulls last, coalesce((e->>'dex')::int, 0) desc, coalesce((e->>'tie')::numeric, 0) desc), '[]'::jsonb)
  from jsonb_array_elements(coalesce(o, '[]'::jsonb)) e
$$;

-- add or replace someone's initiative
create or replace function public._binit(d jsonb, id text, kind text, v int, dex int) returns jsonb
language plpgsql as $$
declare o jsonb; e jsonb := jsonb_build_object('id', id, 'kind', kind, 'init', greatest(-10, least(v, 60)), 'dex', coalesce(dex, 0), 'tie', round(random()::numeric, 4));
begin
  o := coalesce((select jsonb_agg(x) from jsonb_array_elements(coalesce(d->'combat'->'order', '[]'::jsonb)) x where x->>'id' <> id), '[]'::jsonb) || e;
  if d->'combat'->>'phase' = 'on' then
    -- joining mid-fight: keep whoever is acting now acting
    declare curid text := d->'combat'->'cur'->>'id'; s jsonb := _bsort(o); i int;
    begin
      d := jsonb_set(d, '{combat,order}', s);
      select ord - 1 into i from jsonb_array_elements(s) with ordinality t(x, ord) where x->>'id' = curid;
      if i is not null then d := jsonb_set(d, '{combat,turn}', to_jsonb(i)); end if;
      return d;
    end;
  end if;
  return jsonb_set(d, '{combat,order}', _bsort(o));
end $$;

-- a move made on someone's turn: check the feet, log it for undo
create or replace function public._btmove(d jsonb, id text, a jsonb, isfoe boolean) returns jsonb
language plpgsql as $$
declare c jsonb := d->'combat'; cost int := greatest(0, least(coalesce((a->>'cost')::int, 0), 600)); spd int := greatest(0, least(coalesce((a->>'speed')::int, 30), 300));
        used int; cap int; prev jsonb; path text[] := array[case when isfoe then 'foes' else 'pcs' end, id];
begin
  if c->'cur'->>'id' is distinct from id then raise exception 'It isn’t your turn.'; end if;
  used := coalesce((c->'cur'->>'move')::int, 0);
  cap := spd * case when coalesce((c->'cur'->>'dash')::boolean, false) then 2 else 1 end;
  if used + cost > cap then raise exception 'That’s farther than you have left (% ft).', cap - used; end if;
  prev := d #> path;
  c := jsonb_set(c, '{cur,move}', to_jsonb(used + cost));
  c := jsonb_set(c, '{cur,log}', coalesce(c->'cur'->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('x', prev->'x', 'z', prev->'z', 'fly', coalesce(prev->'fly', 'false'::jsonb), 'face', prev->'face', 'cost', cost)));
  d := jsonb_set(d, '{combat}', c);
  return jsonb_set(d, path, coalesce(prev, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));
end $$;

create or replace function public._bundo(d jsonb, isfoe boolean) returns jsonb
language plpgsql as $$
declare c jsonb := d->'combat'; id text := c->'cur'->>'id'; lg jsonb := coalesce(c->'cur'->'log', '[]'::jsonb); last jsonb; n int;
        path text[] := array[case when isfoe then 'foes' else 'pcs' end, id];
begin
  n := jsonb_array_length(lg);
  if n = 0 then raise exception 'Nothing to undo.'; end if;
  last := lg->(n - 1);
  c := jsonb_set(c, '{cur,log}', lg - (n - 1));
  c := jsonb_set(c, '{cur,move}', to_jsonb(greatest(0, coalesce((c->'cur'->>'move')::int, 0) - coalesce((last->>'cost')::int, 0))));
  d := jsonb_set(d, '{combat}', c);
  return jsonb_set(d, path, (d #> path) || jsonb_build_object('x', last->'x', 'z', last->'z', 'fly', last->'fly', 'face', last->'face'));
end $$;

-- a shared dice roll: every screen plays it
create or replace function public._broll(d jsonb, by text, a jsonb) returns jsonb
language sql as $$
  select jsonb_set(d, '{roll}', jsonb_build_object('n', coalesce((d->'roll'->>'n')::int, 0) + 1, 'by', by, 'at', now(),
    'who', left(coalesce(a->>'who', ''), 60), 'why', left(coalesce(a->>'why', ''), 80), 'mod', coalesce((a->>'mod')::int, 0),
    'dice', coalesce(a->'dice', '[]'::jsonb), 'total', coalesce((a->>'total')::int, 0), 'seed', coalesce((a->>'seed')::bigint, 0),
    'phys', coalesce((a->>'phys')::boolean, true), 'col', left(coalesce(a->>'col', ''), 9)))
$$;

-- players
create or replace function public.p_board(bid text, actor text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; me text := left(coalesce(actor, ''), 30); c jsonb; inC boolean; w text;
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  if not exists (select 1 from docs where id = me and kind = 'char') then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  if d is null then raise exception 'Run fix-23 first.'; end if;
  c := d->'combat'; inC := coalesce(c->>'phase', '') = 'on';

  if op = 'move' then
    if inC and d->'pcs'->me is not null then
      d := _btmove(d, me, a, false);
    else
      d := jsonb_set(d, array['pcs', me], coalesce(d->'pcs'->me, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));
    end if;
  elsif op = 'place' then                       -- picking the mini up and setting it down: only outside combat
    if inC and d->'pcs'->me is not null then raise exception 'In combat, move on your turn instead.'; end if;
    d := jsonb_set(d, array['pcs', me], coalesce(d->'pcs'->me, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));
  elsif op = 'undo' then
    if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
    d := _bundo(d, false);
  elsif op = 'use' then                         -- Action, Bonus action, Dash on your turn; your Reaction any time
    w := a->>'what';
    if w = 'reaction' then
      if not inC then raise exception 'Not in combat.'; end if;
      d := jsonb_set(d, array['combat', 'react', me], to_jsonb(coalesce((a->>'on')::boolean, true)));
    elsif w in ('action', 'bonus', 'dash') then
      if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
      d := jsonb_set(d, array['combat', 'cur', w], to_jsonb(coalesce((a->>'on')::boolean, true)));
      if w = 'dash' and coalesce((a->>'on')::boolean, true) then d := jsonb_set(d, '{combat,cur,action}', 'true'::jsonb); end if;
    else raise exception 'Unknown.'; end if;
  elsif op = 'end' then
    if not inC or c->'cur'->>'id' is distinct from me then raise exception 'It isn’t your turn.'; end if;
    d := _bnext(d);
  elsif op = 'init' then
    if coalesce(c->>'phase', '') not in ('init', 'on') then raise exception 'Nobody has called for initiative.'; end if;
    d := _binit(d, me, 'pc', coalesce((a->>'total')::int, 0), coalesce((a->>'dex')::int, 0));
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

-- the DM
create or replace function public.dm_board(pin text, bid text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; h jsonb; k text; f jsonb; ids text[]; hid text := bid || '-dm'; c jsonb; inC boolean; x jsonb;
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

  -- combat
  elsif op = 'combat_start' then                -- call for initiative
    d := jsonb_set(d, '{combat}', jsonb_build_object('phase', 'init', 'round', 1, 'turn', -1, 'order', '[]'::jsonb, 'react', '{}'::jsonb));
  elsif op = 'init' then                        -- one creature's initiative (a monster, or a player's typed number)
    d := _binit(d, k, coalesce(a->>'kind', 'foe'), coalesce((a->>'total')::int, 0), coalesce((a->>'dex')::int, 0));
  elsif op = 'inits' then                       -- several at once
    for x in select * from jsonb_array_elements(coalesce(a->'list', '[]'::jsonb)) loop
      d := _binit(d, x->>'id', coalesce(x->>'kind', 'foe'), coalesce((x->>'total')::int, 0), coalesce((x->>'dex')::int, 0));
    end loop;
  elsif op = 'init_del' then
    d := jsonb_set(d, '{combat,order}', coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(d->'combat'->'order', '[]'::jsonb)) e where e->>'id' <> k), '[]'::jsonb));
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
    if a->>'what' = 'reaction' then d := jsonb_set(d, array['combat', 'react', k], to_jsonb(coalesce((a->>'on')::boolean, true)));
    else
      d := jsonb_set(d, array['combat', 'cur', a->>'what'], to_jsonb(coalesce((a->>'on')::boolean, true)));
      if a->>'what' = 'dash' and coalesce((a->>'on')::boolean, true) then d := jsonb_set(d, '{combat,cur,action}', 'true'::jsonb); end if;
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

revoke all on function public._bturn(text) from public, anon, authenticated;
revoke all on function public._bnext(jsonb) from public, anon, authenticated;
revoke all on function public._bsort(jsonb) from public, anon, authenticated;
revoke all on function public._binit(jsonb, text, text, int, int) from public, anon, authenticated;
revoke all on function public._btmove(jsonb, text, jsonb, boolean) from public, anon, authenticated;
revoke all on function public._bundo(jsonb, boolean) from public, anon, authenticated;
revoke all on function public._broll(jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.p_board(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.dm_board(text, text, text, jsonb) to anon, authenticated;
select 'fix-25 done' as status;
