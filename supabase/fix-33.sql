-- fix-33: monsters keep their swim speed, climb speed, passive Perception and water breathing
-- when you add them to the table (used by climbing, deep water and hiding).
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
                        'leg', 'legActs', 'lres', 'reacts', 'spells', 'regen', 'dv', 'senses',
                        'swim', 'climb', 'pp', 'aqua'));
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
