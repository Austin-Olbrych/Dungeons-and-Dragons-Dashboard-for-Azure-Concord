-- fix-31: give Rina's Shield its 4 Repulsion Shield charges (it regains 1d4 at dawn),
-- so the tabletop can count them. Safe to run more than once.
update docs
set data = jsonb_set(data, '{entries}',
  (select jsonb_agg(case
     when e->>'name' = 'Shield' and coalesce((e->>'uses')::int,0) = 0
       then e || '{"uses":4,"left":4,"reset":"dawn"}'::jsonb
     else e end)
   from jsonb_array_elements(data->'entries') e))
where id = 'rina';

-- check: should show Shield | 4 | 4 | dawn
select e->>'name', e->>'uses', e->>'left', e->>'reset'
from docs, jsonb_array_elements(data->'entries') e
where id = 'rina' and e->>'name' = 'Shield';
