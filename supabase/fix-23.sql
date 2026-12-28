-- fix-23: the 3D tabletop (first step: the board)
--  * "board" is the live table. "board-test" is the copy the preview page uses, so testing never touches play.
--  * Everyone can read where the party and the revealed monsters stand (docs).
--  * Hidden monsters live in dm_docs ("board-dm" / "board-test-dm"), so nobody can see them without the PIN.
--  * Players move only their own mini (p_board). The DM moves anything, adds, reveals and hides monsters (dm_board).

alter table public.docs drop constraint if exists docs_kind_check;
alter table public.docs add constraint docs_kind_check check (kind in ('char', 'stash', 'shop', 'house', 'journal', 'fight', 'fight-test', 'board', 'board-test'));

insert into public.docs (id, kind, data, updated_at) values
  ('board', 'board', '{"map": "forest", "rev": 0, "pcs": {}, "foes": {}, "roof": true}'::jsonb, now()),
  ('board-test', 'board-test', '{"map": "forest", "rev": 0, "pcs": {}, "foes": {}, "roof": true}'::jsonb, now())
on conflict (id) do nothing;
insert into public.dm_docs (id, data, updated_at) values
  ('board-dm', '{"foes": {}}'::jsonb, now()),
  ('board-test-dm', '{"foes": {}}'::jsonb, now())
on conflict (id) do nothing;

-- keep a position on the map: whole squares, inside the board
create or replace function public._bpos(a jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('x', greatest(0, least(63, coalesce((a->>'x')::int, 0))), 'z', greatest(0, least(63, coalesce((a->>'z')::int, 0))),
                            'face', round(coalesce((a->>'face')::numeric, 0), 2))
$$;

-- a player moves their own mini
create or replace function public.p_board(bid text, actor text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; me text := left(coalesce(actor, ''), 30);
begin
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  if not exists (select 1 from docs where id = me and kind = 'char') then raise exception 'Pick your character first.'; end if;
  select data into d from docs where id = bid for update;
  if d is null then raise exception 'Run fix-23 first.'; end if;
  if op = 'move' then
    d := jsonb_set(d, array['pcs', me], coalesce(d->'pcs'->me, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));
  else
    raise exception 'Unknown move.';
  end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return 'ok';
end $$;

-- the DM runs the table
create or replace function public.dm_board(pin text, bid text, op text, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare d jsonb; h jsonb; k text; f jsonb; ids text[]; hid text := bid || '-dm';
begin
  if not _pin_ok(pin) then return 'Wrong PIN.'; end if;
  if bid not in ('board', 'board-test') then raise exception 'Unknown table.'; end if;
  a := coalesce(a, '{}'::jsonb);
  select data into d from docs where id = bid for update;
  select data into h from dm_docs where id = hid for update;
  if d is null or h is null then raise exception 'Run fix-23 first.'; end if;
  k := left(coalesce(a->>'id', ''), 40);

  if op = 'pc_move' then                       -- move any party mini
    d := jsonb_set(d, array['pcs', k], coalesce(d->'pcs'->k, '{}'::jsonb) || _bpos(a) || jsonb_build_object('at', now()));

  elsif op = 'foe_add' then                    -- a new monster, hidden until revealed
    if k = '' then k := 'f' || substr(md5(random()::text), 1, 8); end if;
    f := jsonb_build_object('name', left(coalesce(nullif(trim(a->>'name'), ''), 'Monster'), 60),
           'kind', left(coalesce(a->>'kind', 'humanoid'), 20), 'size', left(coalesce(a->>'size', 'M'), 2),
           'hp', greatest(1, least(coalesce((a->>'hp')::int, 10), 999)), 'max', greatest(1, least(coalesce((a->>'hp')::int, 10), 999)),
           'ac', greatest(1, least(coalesce((a->>'ac')::int, 12), 30)), 'speed', greatest(0, least(coalesce((a->>'speed')::int, 30), 120)),
           'col', left(coalesce(a->>'col', '#7a4a3a'), 9)) || _bpos(a);
    h := jsonb_set(h, array['foes', k], f);

  elsif op = 'foe_move' then                   -- wherever the monster is, hidden or revealed
    if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k], (d->'foes'->k) || _bpos(a)); end if;
    if h->'foes'->k is not null then h := jsonb_set(h, array['foes', k], (h->'foes'->k) || _bpos(a)); end if;

  elsif op = 'foe_hp' then
    if d->'foes'->k is not null then d := jsonb_set(d, array['foes', k, 'hp'], to_jsonb(greatest(0, least(coalesce((a->>'hp')::int, 0), 999)))); end if;
    if h->'foes'->k is not null then h := jsonb_set(h, array['foes', k, 'hp'], to_jsonb(greatest(0, least(coalesce((a->>'hp')::int, 0), 999)))); end if;

  elsif op = 'reveal' then                     -- hidden -> on the table for everyone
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

  elsif op = 'reset' then                      -- clear the table
    d := jsonb_set(jsonb_set(d, '{pcs}', '{}'::jsonb), '{foes}', '{}'::jsonb);
    h := jsonb_set(h, '{foes}', '{}'::jsonb);

  else
    raise exception 'Unknown table action.';
  end if;

  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  update dm_docs set data = h, updated_at = now() where id = hid;
  return 'ok';
end $$;

revoke all on function public._bpos(jsonb) from public, anon, authenticated;
grant execute on function public.p_board(text, text, text, jsonb) to anon, authenticated;
grant execute on function public.dm_board(text, text, text, jsonb) to anon, authenticated;
select 'fix-23 done' as status;
