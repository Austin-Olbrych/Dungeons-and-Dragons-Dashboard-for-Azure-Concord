-- fix-28: turns and who's watching
--  * Players can only take Actions and Bonus Actions on their own turn in combat (Reactions any time).
--  * Nobody moves while initiative is rolled; Alert swaps only happen then, before the DM begins round 1.
--  * A player's actions can't take conditions off other party members, move them, or change their death saves.
--  * A small "who's live" list: each player's screen checks in every few seconds while the map is open,
--    so the DM can see who is watching and who they need to roll or move for.

create table if not exists public.board_seen (actor text primary key, bid text, seen timestamptz default now());
alter table public.board_seen enable row level security;
drop policy if exists "board_seen read" on public.board_seen;
create policy "board_seen read" on public.board_seen for select using (true);
revoke insert, update, delete on public.board_seen from anon, authenticated;
grant select on public.board_seen to anon, authenticated;

drop function if exists public.p_seen(text, text);
create or replace function public.p_seen(p_bid text, p_actor text) returns text
language plpgsql security definer set search_path = public as $$
declare a text := left(coalesce(p_actor, ''), 30);
begin
  if p_bid not in ('board', 'board-test') then return 'no'; end if;
  if not exists (select 1 from docs where docs.id = a and kind = 'char') then return 'no'; end if;
  insert into board_seen as s (actor, bid, seen) values (a, p_bid, now())
    on conflict on constraint board_seen_pkey do update set bid = excluded.bid, seen = now();
  return 'ok';
end $$;
grant execute on function public.p_seen(text, text) to anon, authenticated;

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
    -- in combat, Actions and Bonus Actions only on your own turn (Reactions any time)
    if d->'combat'->>'phase' = 'on' and d->'combat'->'cur'->>'id' is distinct from who
       and exists (select 1 from jsonb_array_elements_text(coalesce(a->'use', '[]'::jsonb)) u where u in ('action', 'bonus')) then
      raise exception 'It isn’t your turn. You can still use a reaction.';
    end if;
    -- a player can't take conditions off other people, move other party members, or touch their death saves
    if jsonb_typeof(a->'fx') = 'object' and exists (select 1 from jsonb_array_elements_text(coalesce(a->'fx'->'del', '[]'::jsonb)) k
         where d->'fx'->k is not null and coalesce(d->'fx'->k->>'on', '') <> who and coalesce(d->'fx'->k->>'on', '') not like me || ':%'
           and coalesce(d->'fx'->k->>'src', '') <> who and coalesce(d->'fx'->k->>'src', '') not like me || ':%' and coalesce(d->'fx'->k->>'owner', '') <> me
           and d->'pcs'->(d->'fx'->k->>'on') is not null) then
      raise exception 'That effect is on someone else. Ask the DM.';
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(a->'pos', '[]'::jsonb)) x where x->>'id' <> me and d->'pcs'->(x->>'id') is not null) then
      raise exception 'You can’t move other party members.';
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(a->'pcset', '[]'::jsonb)) x where x->>'id' <> me) then raise exception 'Only your own death saves.'; end if;
    r := _bact(d, null, me, a); d := r->'d';
  end if;
  if a ? 'roll' then d := _broll(d, me, a->'roll'); end if;
  d := jsonb_set(d, '{rev}', to_jsonb(coalesce((d->>'rev')::int, 0) + 1));
  update docs set data = d, updated_at = now() where id = bid;
  return 'ok';
end $$;

-- the player table moves: no moving while initiative is rolled; Alert swaps only then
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
  -- while initiative is rolled, nobody moves until the DM begins round 1
  if c is not null and coalesce(c->>'phase', '') = 'init' and op in ('move', 'place') then raise exception 'Initiative is being rolled. Movement starts on your turn once the DM begins round 1.'; end if;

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
    if coalesce(c->>'phase', '') <> 'init' then raise exception 'Alert swaps happen while initiative is rolled, before round 1.'; end if;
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

select 'fix-28 done' as status;
