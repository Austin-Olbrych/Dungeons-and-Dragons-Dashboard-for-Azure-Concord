-- fix-16: Rina's AC. Her artificer infusions weren't in the site's number: Enhanced Defense (+2) on her scale mail
-- and Repulsion Shield (+1) on her shield. 14 + DEX 1 + shield 3 + 2 = 20, matching D&D Beyond.
-- Safe to run more than once.

update docs set data = data || jsonb_build_object('ac', '20',
    'acNote', 'Scale 14 + Enhanced Defense +2 + DEX 1 + Repulsion Shield 3 (+1 shield). +1 Unbroken Circle (lens adds it)'),
  updated_at = now()
where id = 'rina';

update docs set data = jsonb_set(data, '{entries}', (select jsonb_agg(case
    when e->>'id' = 'e212' then e || '{"desc": "AC 14 + DEX (max 2). Infused: Enhanced Defense, +2 AC."}'::jsonb
    when e->>'id' = 'e213' then e || '{"desc": "+3 AC. Infused: Repulsion Shield (+1 AC; 4 charges: reaction when hit by a melee attack, push the attacker up to 15 ft)."}'::jsonb
    else e end) from jsonb_array_elements(data->'entries') e)), updated_at = now()
where id = 'rina';
