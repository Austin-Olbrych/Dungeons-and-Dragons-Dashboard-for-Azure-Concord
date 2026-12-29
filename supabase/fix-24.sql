-- fix-24: the tabletop remembers who is flying, so their mini hovers for everyone
create or replace function public._bpos(a jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object('x', greatest(0, least(63, coalesce((a->>'x')::int, 0))), 'z', greatest(0, least(63, coalesce((a->>'z')::int, 0))),
                            'face', round(coalesce((a->>'face')::numeric, 0), 2),
                            'fly', coalesce((a->>'fly')::boolean, false))
$$;
revoke all on function public._bpos(jsonb) from public, anon, authenticated;
select 'fix-24 done' as status;
