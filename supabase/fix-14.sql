-- fix-14: the House after Session 5.
--
--  * The Marrender Job: Tannic took it and handled it. Tannic loyalty +1, and the second half of the fee (150 gp) comes in.
--  * The Road Captain: Hesper keeps watching Ilvers. Hesper loyalty +1 and respect +1, and the House takes a 10% cut
--    of the route: 25 gp a session for 12 sessions.
--  * STEVEN — VAELMAR: the Seven handle it in person.
--  * Grayhold: the Covenant is watching the roads. Heat goes to 3 and the quiet-run clock restarts.
--  * Policy: the Seven now check in each session, so the captains skim less.
--
-- Run after fix-13. Safe to run more than once: each step checks whether it has already happened.

begin;

insert into dm_docs(id, data, updated_at) values ('ctrnews', '{"jobs": {}}'::jsonb, now()) on conflict (id) do nothing;

do $fix$
declare h jsonb; st text; o jsonb;
begin
  select data into h from docs where id = 'house';

  -- The Marrender Job, now Tannic's
  select c->>'status' into st from jsonb_array_elements(h->'contracts') c where c->>'name' = 'The Marrender Job';
  if st is not null and st <> 'closed' then
    update docs set data = jsonb_set(data, '{contracts}', (select jsonb_agg(case when c->>'name' = 'The Marrender Job'
        then c || '{"desk": "Tannic Roe’s Knives · taken off Vesna’s desk by the Seven"}'::jsonb else c end) from jsonb_array_elements(data->'contracts') c)), updated_at = now()
      where id = 'house';
    o := $j${"title": "Tannic took care of it",
      "update": "Tannic handled Vola Marrender himself: she’s out of the saffron trade, and nobody had to die for it. The client paid the second half on time, and nobody is holding saffron over the Seven.",
      "bellamy": "He wanted to be trusted with something real. Now he has been, and he knows it.",
      "fx": {"people": {"tannic": {"loyalty": 1}}, "gold": 150}}$j$::jsonb;
    perform _deliver_job('read:The Marrender Job', o, true, 'table');
    update dm_docs set data = jsonb_set(jsonb_set(data, '{jobs}', coalesce(data->'jobs', '{}'::jsonb) || jsonb_build_object('read:The Marrender Job',
        coalesce(data->'jobs'->'read:The Marrender Job', '{"title": "The Marrender Job", "beats": [], "outcomes": [], "next": 0}'::jsonb))),
        '{jobs,read:The Marrender Job}', (coalesce(data->'jobs'->'read:The Marrender Job', '{}'::jsonb) || jsonb_build_object('pick', o, 'closed', true))), updated_at = now()
      where id = 'ctrnews';
  end if;

  -- The Road Captain: Hesper keeps watch, and the House takes its cut
  select data into h from docs where id = 'house';
  select c->>'status' into st from jsonb_array_elements(h->'contracts') c where c->>'name' = 'The Road Captain';
  if st is not null and st not in ('watching', 'closed') then
    o := $j${"title": "Hesper keeps watch", "status": "watching",
      "update": "The route didn’t go to the client. Hesper’s watchers stay on Ilvers while the Covenant works out a new road without its camp, and anyone who leaves that road pays the House ten percent to do it.",
      "bellamy": "Hesper likes being asked to keep looking instead of being asked to sell. She’ll remember that.",
      "fx": {"people": {"hesper": {"loyalty": 1, "respect": 1}}, "income": 25, "sessions": 12}}$j$::jsonb;
    perform _deliver_job('read:The Road Captain', o, true, 'table');
    update dm_docs set data = jsonb_set(jsonb_set(data, '{jobs}', coalesce(data->'jobs', '{}'::jsonb) || jsonb_build_object('read:The Road Captain',
        coalesce(data->'jobs'->'read:The Road Captain', '{"title": "The Road Captain", "beats": [], "outcomes": [], "next": 0}'::jsonb))),
        '{jobs,read:The Road Captain}', (coalesce(data->'jobs'->'read:The Road Captain', '{}'::jsonb) || jsonb_build_object('pick', o, 'closed', true))), updated_at = now()
      where id = 'ctrnews';
  end if;

  -- STEVEN — VAELMAR: the party's own job now (its intel keeps coming with Wick)
  update docs set data = jsonb_set(data, '{contracts}', (select jsonb_agg(case when c->>'name' = 'STEVEN — VAELMAR'
      then c || '{"desk": "The Seven, in person · handled in Vaelmar"}'::jsonb else c end) from jsonb_array_elements(data->'contracts') c)), updated_at = now()
    where id = 'house' and exists (select 1 from jsonb_array_elements(data->'contracts') c where c->>'name' = 'STEVEN — VAELMAR' and c->>'desk' not like 'The Seven%');
end $fix$;

-- Grayhold: the Covenant is watching the roads. Heat to 3, and the quiet clock starts over.
update docs set data = data || jsonb_build_object('heat', 3, 'quietSince', now(),
    'heatLog', coalesce(data->'heatLog', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('when', to_char(now(), 'Mon FMDD'),
      'text', 'Grayhold: a dead clerk, a burned Ledger Room and an empty vault. The Covenant is watching the roads. Heat 0 → 3.'))), updated_at = now()
  where id = 'shop' and not exists (select 1 from jsonb_array_elements(coalesce(data->'heatLog', '[]'::jsonb)) l where l->>'text' like 'Grayhold:%');

-- Policy: the Seven check in each session
update docs set data = jsonb_set(jsonb_set(data, '{fin,involve}', '"check"'), '{policy}',
    '{"name": "Checking in", "said": "After Grayhold the Seven read every contract and weigh in on the big calls. The captains keep less for it."}'::jsonb)
  || jsonb_build_object('log', coalesce(data->'log', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('when', to_char(now(), 'Mon FMDD'),
      'text', 'Policy: hands-off → checking in. Captains’ base cut 50% → 25%.'))), updated_at = now()
  where id = 'house' and coalesce(data->'fin'->>'involve', '') <> 'check';

commit;
