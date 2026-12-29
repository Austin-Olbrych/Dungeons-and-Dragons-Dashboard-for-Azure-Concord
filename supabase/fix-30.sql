-- fix-30: remove the empty "Dark Bargain" placeholder from every sheet,
-- and mark Rina's unknown Infusions and stored spell as "need to know".
-- Safe to run more than once.

update docs
set data = jsonb_set(data, '{entries}',
  coalesce((select jsonb_agg(e) from jsonb_array_elements(data->'entries') e
            where e->>'name' <> 'Dark Bargain'), '[]'::jsonb))
where kind = 'char'
  and exists (select 1 from jsonb_array_elements(data->'entries') e where e->>'name' = 'Dark Bargain');

update docs
set data = jsonb_set(data, '{entries}',
  (select jsonb_agg(case
     when e->>'name' = 'Infusions (4 items)' then e || jsonb_build_object('desc',
       'Known: Enhanced Defense on her Scale Mail (+2 AC) and Repulsion Shield on her shield. The other two infusions: need to know.')
     when e->>'name' = 'Spell-Storing Item' and coalesce(e->>'desc','') not like '%need to know%' then e || jsonb_build_object('desc',
       coalesce(nullif(e->>'desc',''),'An ally can cast the stored spell from the item.') || ' Stored spell: need to know.')
     else e end)
   from jsonb_array_elements(data->'entries') e))
where id = 'rina';

-- check: should return 0 rows
select id from docs, jsonb_array_elements(data->'entries') e where kind = 'char' and e->>'name' = 'Dark Bargain';
