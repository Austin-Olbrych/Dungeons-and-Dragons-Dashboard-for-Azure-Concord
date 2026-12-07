-- fix-17: match attunement to D&D Beyond.
--  * Rina: her infused Scale Mail, Shield and Staff are attuned alongside the Winged Boots (4 of her 4 slots).
--  * Cramaris: the Periapt of Wound Closure is attuned too (3 of 3).
-- Safe to run more than once.

update docs set data = jsonb_set(data, '{entries}', (select jsonb_agg(case
    when e->>'id' in ('e212', 'e213', 'e215') then e || '{"attune": true, "attuned": true}'::jsonb
    else e end) from jsonb_array_elements(data->'entries') e)), updated_at = now()
where id = 'rina';

update docs set data = jsonb_set(data, '{entries}', (select jsonb_agg(case
    when e->>'name' = 'Periapt of Wound Closure' then e || '{"attuned": true}'::jsonb else e end) from jsonb_array_elements(data->'entries') e)), updated_at = now()
where id = 'cramaris';
