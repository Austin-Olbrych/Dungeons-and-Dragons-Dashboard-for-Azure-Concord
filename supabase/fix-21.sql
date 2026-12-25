-- fix-21: Session 5 leftovers
--  * Gror is attuned to his Plate of Resistance (necrotic).
--  * Gror's Warhammer (asking 50 gp) and Rina's Handaxe (asking 5 gp) sell at their asking
--    price through Steven's daily roll, not outright at half value. So they are no longer
--    marked as plain gear while they're at the shop.

update public.docs
set data = jsonb_set(data, '{entries}', (
      select jsonb_agg(case when e->>'name' ilike 'Plate of Resistance%' then e || '{"attuned": true}'::jsonb else e end order by ord)
      from jsonb_array_elements(data->'entries') with ordinality as t(e, ord))),
    updated_at = now()
where id = 'gror';

update public.docs
set data = jsonb_set(data, '{cargo}', (
      select jsonb_agg(case when c->>'id' in ('s5-warhammer', 's5-handaxe')
                            then (c || '{"plain": false}'::jsonb) || jsonb_build_object('entry', coalesce(c->'entry', '{}'::jsonb) || '{"plain": false}'::jsonb)
                            else c end order by ord)
      from jsonb_array_elements(data->'cargo') with ordinality as t(c, ord))),
    updated_at = now()
where id = 'shop';

-- check
select 'gror plate attuned' as what, (select e->>'attuned' from public.docs d, jsonb_array_elements(d.data->'entries') e where d.id = 'gror' and e->>'name' ilike 'Plate of Resistance%') as value
union all
select 'shop ' || (c->>'name'), 'plain=' || coalesce(c->>'plain', 'null') || ', ask=' || coalesce(c->>'ask', '-') from public.docs d, jsonb_array_elements(d.data->'cargo') c where d.id = 'shop';
