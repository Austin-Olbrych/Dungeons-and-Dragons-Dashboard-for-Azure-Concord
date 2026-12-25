-- fix-22: selling at the shop
--  * One asking price. No "lowest you'll take": the item's D&D value is the floor.
--    Steven never sells below what it's worth (or below your asking price, if you asked less).
--  * The daily roll is unchanged: d20 + market bonus vs a DC set by asking price against value
--    (half or less 5 · up to 80% 8 · up to value 12 · up to 1.25x 15 · up to 1.5x 18 · over 1.5x 22).
--    Make it: sells at your price. Miss by 5 or less: a buyer haggles, landing between the value and your
--    price, closer to your price the closer the roll was, and never above 1.5x value. A natural 20: a collector.
--  * Plain gear is no longer bought outright at half value. It goes on the shelf like everything else.
--  * No asking price: Steven asks the item's value.

create or replace function public._market_to(upto timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare m jsonb; s jsonb; h jsonb; k text; it jsonb; lv int; bonus int; heat int; nxt timestamptz; days int; price int; val int; mn int;
  d20 int; tot int; dc int; miss int; offer int; sold int; cutp int; skim int; loy int; d6 int; att jsonb; n int := 0;
begin
  select data into m from dm_docs where id = 'market' for update;
  select data into s from docs where id = 'shop';
  select data into h from docs where id = 'house';
  heat := coalesce((s->>'heat')::int, 0);
  for k, it in select key, value from jsonb_each(coalesce(m->'items', '{}'::jsonb)) loop
    nxt := (it->>'next')::timestamptz;
    while it->>'status' in ('shelf', 'nest') and nxt is not null and nxt <= upto and n < 2000 loop
      n := n + 1;
      val := (it->>'value')::int;
      if it->>'status' = 'shelf' then
        lv := _steven_level(coalesce((s->'steven'->>'marks')::int, 0) + coalesce((s->>'stevenAdj')::int, 0));
        bonus := (array[2,3,3,4,5])[lv + 1] - heat / 3;
        days := floor(extract(epoch from (nxt - (it->>'since')::timestamptz)) / 86400)::int;
        price := coalesce((it->>'ask')::int, val);
        if price is null then nxt := nxt + interval '1 day'; continue; end if;           -- waiting for a price or a value
        mn := least(price, coalesce(val, price));                                       -- never below what it's worth (or your price, if you asked less)
        if lv >= 1 and days >= 3 then price := greatest(mn, round(price * power(0.9, days / 3))::int); end if;
        it := it || jsonb_build_object('price', price);
        d20 := _d(20); tot := d20 + bonus; dc := _greed_dc(price, val); sold := null; offer := null;
        if d20 = 1 then
          m := jsonb_set(m, '{heatDelta}', to_jsonb(coalesce((m->>'heatDelta')::int, 0) + 1));
          att := jsonb_build_object('at', nxt, 'd20', d20, 'tot', tot, 'dc', dc, 'res', 'bad buyer: heat +1');
        elsif d20 = 20 or (d20 = 19 and lv >= 4) then
          sold := greatest(price, coalesce(round(val * 1.25)::int, price));
          att := jsonb_build_object('at', nxt, 'd20', d20, 'tot', tot, 'dc', dc, 'res', 'collector', 'sold', sold);
        elsif tot >= dc then
          sold := price; att := jsonb_build_object('at', nxt, 'd20', d20, 'tot', tot, 'dc', dc, 'res', 'sold', 'sold', sold);
        else
          miss := dc - tot;
          if miss <= 5 then
            -- a close miss: the buyer haggles, landing between the item's value and your price (closer to your price
            -- the closer the roll), and never above 1.5x value. Only making the DC or a collector gets more than that.
            offer := mn + round((price - mn) * (5 - miss) / 5.0)::int;
            if val is not null then offer := least(offer, greatest(mn, floor(val * 1.5)::int)); end if;
            sold := offer; att := jsonb_build_object('at', nxt, 'd20', d20, 'tot', tot, 'dc', dc, 'res', 'took an offer', 'sold', sold);
          else
            att := jsonb_build_object('at', nxt, 'd20', d20, 'tot', tot, 'dc', dc, 'res', 'no buyer');
          end if;
        end if;
        it := jsonb_set(it, '{tries}', coalesce(it->'tries', '[]'::jsonb) || att);
        if sold is not null then
          it := it || jsonb_build_object('status', 'sold', 'sold', sold, 'soldAt', nxt);
          m := jsonb_set(m, '{till}', to_jsonb(coalesce((m->>'till')::int, 0) + sold));
          if coalesce((it->>'hot')::boolean, false) then m := jsonb_set(m, '{heatDelta}', to_jsonb(coalesce((m->>'heatDelta')::int, 0) + 1)); end if;
          -- does Steven notice he sold it cheap?
          if lv >= 2 and val is not null and sold < val * 0.7 then
            d20 := _d(20);
            if (d20 + (case when lv >= 3 then 5 else 2 end)) >= 15 then
              it := it || jsonb_build_object('notice', case when lv >= 3
                then format('Steven: “I think we sold the %s cheap. Something like that should go for around %s.”', it->>'name', round(val * (0.9 + random() * 0.2) / 50) * 50)
                else format('Steven: “The buyer didn’t even haggle over the %s. I think we sold it cheap.”', it->>'name') end);
            end if;
          end if;
        end if;
      else
        -- Orsolo at the Nest
        if val is null then nxt := nxt + interval '1 day'; continue; end if;            -- he won't move it until someone values it
        d20 := _d(20);
        if d20 >= 10 then
          sold := case when d20 >= 18 then round(val * 1.15)::int else val end;
          cutp := round(sold * 0.15)::int;
          loy := coalesce((select (p->>'loyalty')::int from jsonb_array_elements(coalesce(h->'people', '[]'::jsonb)) p where p->>'id' = 'orsolo'), 3);
          d6 := _d(6); skim := case when d6 > loy then round(sold * least(0.2, 0.1 * (d6 - loy)))::int else 0 end;
          it := it || jsonb_build_object('status', 'nestsold', 'sold', sold, 'cut', cutp, 'skim', skim, 'net', sold - cutp - skim, 'soldAt', nxt);
          it := jsonb_set(it, '{tries}', coalesce(it->'tries', '[]'::jsonb) || jsonb_build_object('at', nxt, 'd20', d20, 'dc', 10, 'res', case when d20 >= 18 then 'sold 15% over value' else 'sold at value' end, 'sold', sold, 'skimRoll', d6, 'skim', skim));
          m := jsonb_set(m, '{nest,pending}', to_jsonb(coalesce((m->'nest'->>'pending')::int, 0) + sold - cutp - skim));
          m := jsonb_set(m, '{nest,jobs}', to_jsonb(coalesce((m->'nest'->>'jobs')::int, 0) + 1));
        else
          it := jsonb_set(it, '{tries}', coalesce(it->'tries', '[]'::jsonb) || jsonb_build_object('at', nxt, 'd20', d20, 'dc', 10, 'res', 'no buyer yet'));
        end if;
      end if;
      nxt := nxt + interval '1 day';
    end loop;
    it := it || jsonb_build_object('next', nxt);
    m := jsonb_set(m, array['items', k], it);
  end loop;
  update dm_docs set data = m, updated_at = now() where id = 'market';
end $$;
revoke all on function public._market_to(timestamptz) from public, anon, authenticated;

create or replace function public._shop_tick(force boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare
  s jsonb; t jsonb; trip jsonb; m jsonb; c jsonb; mi jsonb; cargo jsonb := '[]'::jsonb; ids text[] := '{}';
  till int; pay int; net int; heat int; marks int := 0; gold int := 0;
  sold_names text[] := '{}'; lost_names text[] := '{}'; shelf_names text[] := '{}'; nest_names text[] := '{}'; bought_names text[] := '{}';
  news jsonb := '[]'::jsonb; run jsonb; hist jsonb; lost boolean; to_nest boolean; to_shop boolean; half int;
  banked int := 0; left_behind int := 0; payout text; brought int := 0; cap int;
begin
  select data into s from docs where id = 'shop' for update;
  trip := s->'trip';
  if trip is null then perform _cool_heat(); return 'idle'; end if;
  if trip->>'phase' <> 'out' then return 'idle'; end if;
  select data into t from dm_docs where id = 'trip' for update;
  if t is null or t->>'id' is distinct from trip->>'id' then return 'no secret'; end if;
  if not force and now() < (t->>'returnAt')::timestamptz then return 'on the road'; end if;

  if coalesce((t->>'taken')::boolean, false) then
    s := jsonb_set(s, '{trip,phase}', '"missing"');
    s := jsonb_set(s, '{runner,status}', '"missing"');
    update docs set data = s, updated_at = now() where id = 'shop';
    insert into activity(actor, action, detail) values ('system', 'runner_missing', jsonb_build_object('trip', trip->>'id'));
    return 'missing';
  end if;

  lost := coalesce((t->>'lostCargo')::boolean, false);
  to_nest := trip->>'legs' in ('nest', 'both'); to_shop := trip->>'legs' in ('shop', 'both') or trip->>'legs' is null;
  select data into m from dm_docs where id = 'market' for update;
  if m is null then m := '{"items":{},"till":0,"nest":{"pending":0,"sales":[],"jobs":0},"heatDelta":0}'::jsonb; insert into dm_docs(id, data) values ('market', m); end if;

  -- what he carried reaches the Nest and the shop, or is lost on the road (the Nest drop comes first, so it's safe)
  for c in select * from jsonb_array_elements(coalesce(s->'cargo', '[]'::jsonb)) loop
    if c->>'status' = 'road' and c->>'tripId' = trip->>'id' then
      if c->>'dest' = 'nest' then
        m := jsonb_set(m, array['items', c->>'id'], jsonb_strip_nulls(jsonb_build_object('name', c->>'name', 'status', 'nest', 'value', c->'value', 'hot', c->'hot',
               'since', coalesce(t->>'nestAt', t->>'leftAt'), 'next', coalesce(t->>'nestAt', t->>'leftAt'))));
        c := c || '{"status":"atnest"}'::jsonb; nest_names := nest_names || (c->>'name');
      elsif lost then
        c := c || '{"status":"lost"}'::jsonb; lost_names := lost_names || (c->>'name');
      else
        m := jsonb_set(m, array['items', c->>'id'], jsonb_strip_nulls(jsonb_build_object('name', c->>'name', 'status', 'shelf', 'value', c->'value', 'hot', c->'hot',
               'ask', coalesce(c->'ask', c->'value'), 'since', t->>'arriveAt', 'next', t->>'arriveAt')));
        c := c || '{"status":"atshop"}'::jsonb;
      end if;
    elsif c->>'status' = 'atshop' and coalesce((c->>'repriced')::boolean, false) and m->'items' ? (c->>'id') and to_shop and not lost then
      -- Wick carried the new price with him
      m := jsonb_set(m, array['items', c->>'id'], ((m->'items'->(c->>'id')) - 'min') || jsonb_strip_nulls(jsonb_build_object('ask', coalesce(c->'ask', c->'value'), 'since', t->>'arriveAt')));
      c := c - 'repriced';
    end if;
    cargo := cargo || jsonb_build_array(c);
  end loop;
  update dm_docs set data = m, updated_at = now() where id = 'market';

  -- the shop sells, day by day, until he heads home
  if to_shop and not lost and t->>'shopEnd' is not null then perform _market_to((t->>'shopEnd')::timestamptz); end if;
  select data into m from dm_docs where id = 'market' for update;

  -- report what Steven's shelf has done since Wick was last there
  if to_shop and not lost then
    select jsonb_agg(case
        when m->'items' ? (x->>'id') and (m->'items'->(x->>'id')->>'status') = 'sold' and x->>'status' <> 'sold' then
          x || jsonb_build_object('status', 'sold', 'sold', (m->'items'->(x->>'id')->>'sold')::int, 'soldAt', to_char((m->'items'->(x->>'id')->>'soldAt')::timestamptz, 'Mon FMDD'))
        when m->'items' ? (x->>'id') and (m->'items'->(x->>'id')->>'status') = 'shelf' then
          x || jsonb_strip_nulls(jsonb_build_object('price', m->'items'->(x->>'id')->'price',
               'shelfDays', greatest(0, floor(extract(epoch from (now() - (m->'items'->(x->>'id')->>'since')::timestamptz)) / 86400))::int,
               'offers', m->'items'->(x->>'id')->'offers'))
        else x end)
      into cargo from jsonb_array_elements(cargo) x;
    for mi in select value from jsonb_each(m->'items') where value->>'status' = 'sold' and not coalesce((value->>'reported')::boolean, false) loop
      sold_names := sold_names || format('%s (%s gp)', mi->>'name', mi->>'sold');
      marks := marks + 1 + case when mi->>'value' is not null and (mi->>'sold')::int >= (mi->>'value')::int then 1 else 0 end;
      if mi->>'notice' is not null then news := news || to_jsonb(mi->>'notice'); end if;
    end loop;
    for mi in select value from jsonb_each(m->'items') where value->>'status' = 'shelf' loop
      shelf_names := shelf_names || format('%s at %s gp', mi->>'name', coalesce(mi->>'price', mi->>'ask', 'no price'));
      if jsonb_array_length(coalesce(mi->'offers', '[]'::jsonb)) > 0 then
        news := news || to_jsonb(format('Steven turned down %s for the %s. It’s under your lowest price.',
                 (select string_agg(o::text || ' gp', ', ') from jsonb_array_elements_text(mi->'offers') o), mi->>'name'));
      end if;
    end loop;
    m := jsonb_set(m, '{items}', coalesce((select jsonb_object_agg(key, case when value->>'status' = 'sold' then value || '{"reported":true}'::jsonb else value - 'offers' end)
                                           from jsonb_each(m->'items')), '{}'::jsonb));
    till := coalesce((m->>'till')::int, 0); gold := gold + till; m := jsonb_set(m, '{till}', '0');
  end if;

  if coalesce((t->>'hit')::boolean, false) then news := to_jsonb(t->>'trouble') || news;
  elsif to_shop then news := to_jsonb('Made it there and back without trouble.'::text) || news;
  else news := to_jsonb('A quick trip to the Nest. Nobody looked twice.'::text) || news; end if;
  if array_length(nest_names, 1) > 0 then news := news || to_jsonb(format('Left %s with Orsolo. His money comes in with the House books.', array_to_string(nest_names, ', '))); end if;
  -- the money: carried home as coin (1 lb per 50 coins, and it can be robbed), or banked in Vaelmar and carried as a receipt
  payout := coalesce(t->>'payout', trip->>'payout', 'carry');
  if payout = 'bank' and gold > 0 then
    banked := gold; gold := 0;
    news := news || to_jsonb(format('Steven deposited %s gp in the Vaelmar bank. Wick brought home the receipt.', banked));
  elsif gold > 0 then
    cap := 100 * 50;
    if gold > cap then
      left_behind := gold - greatest(cap, 0); gold := greatest(cap, 0);
      m := jsonb_set(m, '{till}', to_jsonb(coalesce((m->>'till')::int, 0) + left_behind));
      news := news || to_jsonb(format('He could only carry %s gp (100 lb of coin). Steven is holding the other %s gp for the next run.', gold, left_behind));
    end if;
    if coalesce((t->>'goldTaken')::boolean, false) then
      news := news || to_jsonb(format('The %s gp he was carrying was taken on the way back.', gold)); gold := 0;
    end if;
  end if;
  if t->>'rumor' is not null then news := news || to_jsonb('Rumor: ' || (t->>'rumor')); end if;

  pay := coalesce((s->'runner'->>'pay')::int, 0);
  net := gold - pay;
  update docs set data = data || jsonb_build_object('gold', coalesce((data->>'gold')::int, 0) + net, 'bank', coalesce((data->>'bank')::int, 0) + banked), updated_at = now() where id = 'stash';
  brought := _deliver_contracts();
  if brought > 0 then news := news || to_jsonb(format('He brought %s from the House. They’re on the House tab.', case when brought = 1 then 'a contract' else brought || ' contracts' end)); end if;
  news := news || _contract_news();

  heat := coalesce((s->>'heat')::int, 0) + coalesce((t->>'heat')::int, 0) + coalesce((m->>'heatDelta')::int, 0);
  if trip->>'dc' is not null and not coalesce((t->>'hit')::boolean, false) and trip->>'route' = 'back' then heat := heat - 1; end if;
  heat := greatest(0, least(10, heat));
  m := jsonb_set(m, '{heatDelta}', '0');
  update dm_docs set data = m, updated_at = now() where id = 'market';

  run := jsonb_build_object('id', trip->>'id', 'at', now(), 'when', to_char(now(), 'Mon FMDD'), 'leftAt', trip->'leftAt', 'route', trip->>'route', 'legs', trip->>'legs',
    'out', array_to_string(coalesce(array(select jsonb_array_elements_text(trip->'items')), '{}'), ', '),
    'soldItems', array_to_string(bought_names || sold_names, ', '), 'lostItems', array_to_string(lost_names, ', '), 'shelf', array_to_string(shelf_names, ', '),
    'nest', array_to_string(nest_names, ', '), 'sold', gold + banked, 'banked', banked, 'heldBack', left_behind, 'coinLb', round(gold / 50.0, 1), 'contracts', brought, 'pay', pay, 'news', news, 'late', coalesce((t->>'late')::boolean, false));

  s := s - 'trip';
  s := jsonb_set(s, '{cargo}', coalesce(cargo, '[]'::jsonb));
  s := jsonb_set(s, '{runs}', jsonb_build_array(run) || coalesce(s->'runs', '[]'::jsonb));
  s := jsonb_set(s, '{heat}', to_jsonb(heat));
  s := jsonb_set(s, '{runner,status}', '"party"');
  s := jsonb_set(s, '{steven}', jsonb_build_object('marks', coalesce((s->'steven'->>'marks')::int, 0) + marks));
  s := s || jsonb_build_object('quietSince', now(), 'heatCooledAt', now());
  update docs set data = s, updated_at = now() where id = 'shop';

  hist := coalesce((select data->'history' from dm_docs where id = 'trips'), '[]'::jsonb);
  insert into dm_docs(id, data, updated_at) values ('trips', jsonb_build_object('history', jsonb_build_array(t) || hist), now())
    on conflict (id) do update set data = excluded.data, updated_at = now();
  delete from dm_docs where id = 'trip';
  insert into activity(actor, action, detail) values ('system', 'runner_back', jsonb_build_object('trip', trip->>'id', 'sold', gold + banked, 'banked', banked, 'pay', pay));
  return 'back';
end $$;
revoke all on function public._shop_tick(boolean) from public, anon, authenticated;


-- anything already on the shelf: drop the old lowest price, and price it at its value if it has none
update public.dm_docs set data = jsonb_set(data, '{items}', coalesce((select jsonb_object_agg(key, case when value->>'status' = 'shelf'
         then (value - 'min') || case when value->'ask' is null and value->'value' is not null then jsonb_build_object('ask', value->'value') else '{}'::jsonb end
         else value end) from jsonb_each(coalesce(data->'items', '{}'::jsonb))), '{}'::jsonb)), updated_at = now()
where id = 'market';
update public.docs set data = jsonb_set(data, '{cargo}', coalesce((select jsonb_agg((c - 'min') order by ord) from jsonb_array_elements(coalesce(data->'cargo', '[]'::jsonb)) with ordinality t(c, ord)), '[]'::jsonb)), updated_at = now()
where id = 'shop';
select 'fix-22 done' as status;
