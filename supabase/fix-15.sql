-- fix-15: new intel on STEVEN — VAELMAR. Wick brings it home on his next run, ahead of anything else
-- still waiting on that thread. Nobody knows who placed the order or why.
--
-- Safe to run more than once: the beat is only added if it isn't there yet.

insert into dm_docs(id, data, updated_at) values ('ctrnews', '{"jobs": {}}'::jsonb, now()) on conflict (id) do nothing;

do $fix$
declare n jsonb; j jsonb; beats jsonb; nx int; b jsonb := $j${
  "update": "Steven has a standing order he hasn’t answered. A customer he can’t describe twice the same way asked him to hold anything made of black alloy, or marked with two crowns, and to send word to a box at the Vaelmar posting house. The pay is triple whatever the piece is worth. The note with the order is in a very neat hand.",
  "bellamy": "Black alloy is the same metal as your key, Slav’s tuning fork and the door you took off Vault 11. Somebody knows what passes through that shop. I’d want to know who before I decide whether to sell them anything."}$j$::jsonb;
begin
  select data into n from dm_docs where id = 'ctrnews' for update;
  j := coalesce(n->'jobs'->'read:STEVEN — VAELMAR', '{"title": "STEVEN — VAELMAR", "beats": [], "outcomes": [], "next": 0, "closed": false}'::jsonb);
  beats := coalesce(j->'beats', '[]'::jsonb);
  if exists (select 1 from jsonb_array_elements(beats) x where x->>'update' like 'Steven has a standing order%') then return; end if;
  nx := least(coalesce((j->>'next')::int, 0), jsonb_array_length(beats));
  -- put it next in line: everything already delivered stays where it is, the rest moves back one
  beats := coalesce((select jsonb_agg(x order by i) from jsonb_array_elements(beats) with ordinality t(x, i) where i <= nx), '[]'::jsonb)
           || jsonb_build_array(b)
           || coalesce((select jsonb_agg(x order by i) from jsonb_array_elements(beats) with ordinality t(x, i) where i > nx), '[]'::jsonb);
  j := j || jsonb_build_object('beats', beats, 'closed', false);
  n := jsonb_set(coalesce(n, '{"jobs": {}}'::jsonb), '{jobs}', coalesce(n->'jobs', '{}'::jsonb) || jsonb_build_object('read:STEVEN — VAELMAR', j));
  update dm_docs set data = n, updated_at = now() where id = 'ctrnews';
end $fix$;
