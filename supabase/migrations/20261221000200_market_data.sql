-- ============================================================================
-- Data pasar tambahan:
--   1. 15 saham baru dan kategori (LQ45, KOMPAS100, Non-LQ45, Pemantauan Khusus)
--   2. Watchlist per akun
--   3. Riwayat 140 hari bursa sebelum sesi dimulai (candle 1h dan 1d, run_no = 0)
--   4. Indeks simulasi dari saham-saham sesi
--   5. Reset tidak menghapus riwayat sebelum sesi
-- ============================================================================

-- ---------------------------------------------------------- 1. saham & kategori --
-- Kategori adalah pengelompokan untuk belajar. Keanggotaan indeks asli berubah berkala, dan
-- aturan papan pemantauan khusus (harga minimum Rp1, lelang berkala) TIDAK disimulasikan.
alter table public.stocks add column category text not null default 'Non-LQ45'
  check (category in ('LQ45', 'KOMPAS100', 'Non-LQ45', 'Pemantauan Khusus'));

insert into public.stocks (symbol, name, sector, base_price, annual_volatility, avg_daily_volume) values
  ('UNTR', 'United Tractors',                       'Perindustrian',            24575, 0.30,   3000000),
  ('MAPI', 'Mitra Adiperkasa',                      'Konsumen Non-Primer',       1045, 0.38,  30000000),
  ('MYOR', 'Mayora Indah',                          'Konsumen Primer',           1480, 0.30,   8000000),
  ('SIDO', 'Industri Jamu dan Farmasi Sido Muncul', 'Kesehatan',                  336, 0.30,  40000000),
  ('BSDE', 'Bumi Serpong Damai',                    'Properti dan Real Estat',    418, 0.38,  25000000),
  ('CTRA', 'Ciputra Development',                   'Properti dan Real Estat',    462, 0.38,  30000000),
  ('BRIS', 'Bank Syariah Indonesia',                'Keuangan',                  1130, 0.40,  60000000),
  ('HEAL', 'Medikaloka Hermina',                    'Kesehatan',                  460, 0.38,  15000000),
  ('NCKL', 'Trimegah Bangun Persada',               'Barang Baku',                710, 0.50,  40000000),
  ('PGEO', 'Pertamina Geothermal Energy',           'Infrastruktur',              875, 0.40,  50000000),
  ('WIKA', 'Wijaya Karya',                          'Infrastruktur',              204, 0.65,  40000000),
  ('WSKT', 'Waskita Karya',                         'Infrastruktur',              202, 0.70,  30000000),
  ('KRAS', 'Krakatau Steel',                        'Barang Baku',                198, 0.60,  10000000),
  ('BUKA', 'Bukalapak.com',                         'Teknologi',                  109, 0.55, 150000000),
  ('MINA', 'Sanurhasta Mitra',                      'Lainnya',                    152, 0.70,   5000000)
on conflict (symbol) do nothing;

update public.stocks set category = case
  when symbol in ('BBCA', 'BBRI', 'BMRI', 'BBNI', 'TLKM', 'ASII', 'ICBP', 'INDF', 'AMRT', 'UNTR', 'ANTM', 'MDKA',
                  'ADRO', 'PTBA', 'PGAS', 'CPIN', 'KLBF', 'GOTO') then 'LQ45'
  when symbol in ('UNVR', 'SMGR', 'MAPI', 'MYOR', 'SIDO', 'BSDE', 'CTRA') then 'KOMPAS100'
  when symbol in ('WIKA', 'WSKT', 'KRAS', 'BUKA', 'MINA') then 'Pemantauan Khusus'
  else 'Non-LQ45' end;

-- ---------------------------------------------------------------- 2. watchlist --
create table public.watchlist (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  symbol     text not null references public.stocks (symbol) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, symbol)
);
alter table public.watchlist enable row level security;
create policy watchlist_read on public.watchlist for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.watchlist to authenticated;

create function public.set_watch(p_symbol text, p_watch boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Anda harus masuk terlebih dahulu' using errcode = '42501'; end if;
  if p_watch then
    insert into public.watchlist (user_id, symbol) values (auth.uid(), upper(p_symbol)) on conflict do nothing;
  else
    delete from public.watchlist where user_id = auth.uid() and symbol = upper(p_symbol);
  end if;
end $$;

-- ------------------------------------------------------- 3. riwayat sebelum sesi --
-- Candle 1h dimulai pada awal jam WIB, sama dengan private.candle_bucket(), sehingga sesi
-- 13.30-14.00 masuk candle 13.00. Jadwal harus sama dengan simulation-engine/src/market/clock.ts.
create function private.trading_hours(p_day date) returns table (bucket timestamptz, minutes integer)
language sql immutable set search_path = '' as $$
  select (p_day + h.t) at time zone 'Asia/Jakarta', h.m
    from (values (false, time '09:00', 60), (false, time '10:00', 60), (false, time '11:00', 60),
                 (false, time '13:00', 30), (false, time '14:00', 60), (false, time '15:00', 60),
                 (true,  time '09:00', 60), (true,  time '10:00', 60), (true,  time '11:00', 30),
                 (true,  time '14:00', 60), (true,  time '15:00', 60)) as h(friday, t, m)
   where extract(isodow from p_day) between 1 and 5
     and h.friday = (extract(isodow from p_day) = 5)
   order by 1
$$;

create function private.normal() returns double precision
language sql volatile set search_path = '' as $$
  select sqrt(-2 * ln(1 - random())) * cos(2 * pi() * random())
$$;

create function private.round_tick(p double precision) returns numeric
language sql immutable set search_path = '' as $$
  select greatest(50, round(p::numeric / private.tick_size(p::numeric)) * private.tick_size(p::numeric))
$$;

-- Riwayat buatan yang berakhir tepat di harga awal sesi. Hanya masa lalu, jadi tidak membocorkan
-- harga yang akan datang; seed engine tidak dipakai di sini.
create function private.seed_history(p_session uuid, p_symbols text[], p_days integer default 140) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_start date; v_day date; v_days date[] := '{}'; d date; hr record;
  v_bucket timestamptz[] := '{}'; v_minutes integer[] := '{}'; v_open_day boolean[] := '{}'; v_close_day boolean[] := '{}';
  v_market double precision[] := '{}'; v_gap double precision[] := '{}';
  k record; n integer; i integer; step integer;
  x double precision; v_pc double precision; sd double precision; rho double precision; own double precision;
  lo double precision; hi double precision;
  o double precision[]; h double precision[]; l double precision[]; c double precision[]; v bigint[];
  v_shift double precision;
begin
  select (sim_start_time at time zone 'Asia/Jakarta')::date into v_start from public.simulation_sessions where id = p_session;
  v_day := v_start - 1;
  while cardinality(v_days) < p_days loop
    if extract(isodow from v_day) <= 5 then v_days := v_day || v_days; end if;
    v_day := v_day - 1;
  end loop;

  -- Faktor pasar bersama per jam (dan per pembukaan hari) agar saham bergerak searah.
  foreach d in array v_days loop
    i := 0;
    for hr in select * from private.trading_hours(d) loop
      v_bucket := v_bucket || hr.bucket;
      v_minutes := v_minutes || hr.minutes;
      v_open_day := v_open_day || (i = 0);
      v_market := v_market || private.normal();
      v_gap := v_gap || private.normal();
      i := i + 1;
    end loop;
    v_close_day := v_close_day || array_fill(false, array[i - 1]) || true;
  end loop;
  n := cardinality(v_bucket);

  for k in
    select ss.symbol, ss.initial_price, b.annual_volatility, b.avg_daily_volume
      from public.session_stocks ss join public.stocks b on b.symbol = ss.symbol
     where ss.session_id = p_session and ss.symbol = any (p_symbols)
  loop
    rho := 0.35 + 0.35 * random();
    own := sqrt(1 - rho * rho);
    x := 0; v_pc := 0;
    o := '{}'; h := '{}'; l := '{}'; c := '{}'; v := '{}';
    for i in 1..n loop
      if v_open_day[i] then
        v_pc := x;
        if i > 1 then x := x + 0.4 * k.annual_volatility * sqrt(1.0 / 252) * (rho * v_gap[i] + own * private.normal()); end if;
      end if;
      -- Batas harian BEI relatif terhadap tutup kemarin: turun 15%, naik 20%.
      lo := v_pc + ln(0.85); hi := v_pc + ln(1.20);
      x := least(hi, greatest(lo, x));
      o := o || x; h := h || x; l := l || x;
      sd := k.annual_volatility * sqrt(v_minutes[i]::double precision / (252 * 330));
      for step in 1..4 loop
        x := least(hi, greatest(lo, x + rho * v_market[i] * sd / 4 + own * private.normal() * sd / 2));
        h[i] := greatest(h[i], x);
        l[i] := least(l[i], x);
      end loop;
      c := c || x;
      v := v || (greatest(1, round(k.avg_daily_volume * v_minutes[i] / 330.0
                 * (case when v_open_day[i] or v_close_day[i] then 1.35 else 0.8 end)
                 * exp(0.5 * private.normal() - 0.125) / 100)) * 100)::bigint;
    end loop;

    v_shift := ln(k.initial_price::double precision) - x;  -- tutup terakhir = harga awal sesi
    insert into public.market_candles (session_id, run_no, symbol, timeframe, "timestamp", open, high, low, close, market_volume)
    select p_session, 0, k.symbol, '1h', t.b, t.ro, greatest(t.rh, t.ro, t.rc), least(t.rl, t.ro, t.rc), t.rc, t.vol
      from (select u.b, u.vol,
                   private.round_tick(exp(u.uo + v_shift)) ro, private.round_tick(exp(u.uh + v_shift)) rh,
                   private.round_tick(exp(u.ul + v_shift)) rl, private.round_tick(exp(u.uc + v_shift)) rc
              from unnest(v_bucket, o, h, l, c, v) as u(b, uo, uh, ul, uc, vol)) t;
  end loop;

  insert into public.market_candles (session_id, run_no, symbol, timeframe, "timestamp", open, high, low, close, market_volume)
  select p_session, 0, symbol, '1d', private.candle_bucket("timestamp", '1d'),
         (array_agg(open order by "timestamp"))[1], max(high), min(low),
         (array_agg(close order by "timestamp" desc))[1], sum(market_volume)
    from public.market_candles
   where session_id = p_session and run_no = 0 and timeframe = '1h' and symbol = any (p_symbols)
   group by symbol, private.candle_bucket("timestamp", '1d');
end $$;

create function private.history_for_new_stocks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select session_id, array_agg(symbol) as symbols from added group by session_id loop
    perform private.seed_history(r.session_id, r.symbols);
  end loop;
  return null;
end $$;
create trigger session_stocks_history after insert on public.session_stocks
  referencing new table as added for each statement execute function private.history_for_new_stocks();

-- Riwayat run 0 ikut ditampilkan pada timeframe 1h dan 1d di setiap putaran.
create or replace function private.candles_json(
  p_session uuid, p_run_no integer, p_symbol text, p_timeframe text, p_before timestamptz, p_limit integer
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(extract(epoch from q."timestamp")::bigint, q.open, q.high, q.low, q.close, q.market_volume)
                            order by q."timestamp"), '[]'::jsonb)
  from (select * from public.market_candles c
         where c.session_id = p_session and c.symbol = p_symbol and c.timeframe = p_timeframe
           and (c.run_no = p_run_no or (c.run_no = 0 and p_timeframe in ('1h', '1d')))
           and (p_before is null or c."timestamp" < p_before)
         order by c."timestamp" desc limit least(greatest(coalesce(p_limit, 1000), 1), 5000)) q
$$;

-- ------------------------------------------------------------ 4. indeks simulasi --
-- Rata-rata (harga ÷ harga awal sesi) semua saham sesi × 1.000. Bernilai 1.000 saat sesi dimulai.
-- Bukan IHSG: hanya memuat saham yang dipilih dosen untuk sesi ini.
create function public.get_index_series(p_session_id uuid, p_timeframe text default '1d') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_run integer; v_count integer;
begin
  if not private.can_view_session(auth.uid(), p_session_id) then
    raise exception 'Anda tidak memiliki akses ke sesi ini' using errcode = '42501'; end if;
  if p_timeframe not in ('1h', '1d') then raise exception 'Timeframe indeks hanya 1h atau 1d' using errcode = '22023'; end if;
  select run_no into v_run from public.simulation_sessions where id = p_session_id;
  select count(*) into v_count from public.session_stocks where session_id = p_session_id;
  return (
    select coalesce(jsonb_agg(jsonb_build_array(extract(epoch from q.t)::bigint, round(q.v, 2)) order by q.t), '[]'::jsonb)
      from (select c."timestamp" t, 1000 * avg(c.close / k.initial_price) v
              from public.market_candles c
              join public.session_stocks k on k.session_id = c.session_id and k.symbol = c.symbol
             where c.session_id = p_session_id and c.timeframe = p_timeframe and c.run_no in (0, v_run)
             group by c."timestamp" having count(*) = v_count) q);
end $$;

-- Snapshot kini memuat kategori dan harga awal sesi (untuk indeks di layar).
create or replace function public.get_session_snapshot(
  p_session_id uuid, p_symbol text default null, p_timeframe text default '1m', p_limit integer default 1000
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.simulation_sessions; p public.portfolios; v_me jsonb; v_symbol text;
begin
  if not private.can_view_session(auth.uid(), p_session_id) then
    raise exception 'Anda tidak memiliki akses ke sesi ini' using errcode = '42501'; end if;
  select * into s from public.simulation_sessions where id = p_session_id;
  select coalesce(max(symbol) filter (where symbol = p_symbol), min(symbol)) into v_symbol
    from public.session_stocks where session_id = p_session_id;

  select * into p from public.portfolios where session_id = p_session_id and student_id = auth.uid();
  if found then
    v_me := jsonb_build_object(
      'cash', p.cash_balance, 'reservedCash', p.reserved_cash, 'realizedPnl', p.realized_pnl,
      'holdings', (select coalesce(jsonb_agg(jsonb_build_object('symbol', h.symbol, 'lots', h.lot_quantity,
                     'reservedLots', h.reserved_lots, 'avgPrice', h.avg_buy_price, 'totalCost', h.total_cost) order by h.symbol), '[]'::jsonb)
                     from public.holdings h where h.portfolio_id = p.id and h.lot_quantity > 0),
      'orders', (select coalesce(jsonb_agg(private.order_json(q::public.orders) order by q.created_at desc), '[]'::jsonb)
                   from (select * from public.orders o where o.portfolio_id = p.id and o.run_no = s.run_no
                          order by (o.status = 'PENDING') desc, o.created_at desc limit 200) q));
  end if;

  return jsonb_build_object(
    'serverTime', clock_timestamp(),
    'session', jsonb_build_object(
      'id', s.id, 'classId', s.class_id, 'name', s.name, 'status', s.status, 'speed', s.speed_multiplier,
      'simTime', s.current_sim_time, 'simStart', s.sim_start_time, 'simEnd', s.sim_end_time,
      'tradingDays', s.trading_days, 'runNo', s.run_no, 'seq', s.last_seq, 'lastTickAt', s.last_tick_at),
    'stocks', (select jsonb_agg(jsonb_build_object(
                 'symbol', k.symbol, 'name', b.name, 'sector', b.sector, 'category', b.category,
                 'initial', k.initial_price, 'price', k.current_price, 'prevClose', k.prev_close,
                 'dayOpen', k.day_open, 'dayHigh', k.day_high, 'dayLow', k.day_low, 'volume', k.current_volume) order by k.symbol)
                 from public.session_stocks k join public.stocks b on b.symbol = k.symbol where k.session_id = s.id),
    'symbol', v_symbol, 'timeframe', p_timeframe,
    'candles', private.candles_json(s.id, s.run_no, v_symbol, p_timeframe, null, p_limit),
    'me', v_me);
end $$;

-- ------------------------------------------------- 5. reset menjaga riwayat run 0 --
create or replace function engine.control(
  p_session uuid, p_actor uuid, p_action text, p_speed integer default null, p_clear_history boolean default false
) returns void
language plpgsql set search_path = '' as $$
declare
  s public.simulation_sessions; v_new public.session_status; v_cancelled integer := 0; v_payload jsonb; v_added integer := 0;
begin
  select * into s from public.simulation_sessions where id = p_session for update;
  if not found or not private.owns_session(p_actor, p_session) then
    raise exception 'Hanya dosen pemilik kelas yang dapat mengendalikan pasar' using errcode = 'SM403'; end if;

  v_payload := jsonb_build_object('fromStatus', s.status, 'speed', s.speed_multiplier, 'seq', s.last_seq,
                                  'simTime', s.current_sim_time, 'runNo', s.run_no);

  if p_action = 'SET_SPEED' then
    if s.status in ('ENDED', 'ARCHIVED') then raise exception 'Sesi sudah berakhir' using errcode = 'SM422'; end if;
    if p_speed is null or p_speed not in (1, 2, 5, 10, 20) then
      raise exception 'Kecepatan tidak valid' using errcode = 'SM422'; end if;
    update public.simulation_sessions set speed_multiplier = p_speed, updated_at = now() where id = p_session;
    perform private.audit(p_session, p_actor, p_action, v_payload || jsonb_build_object('toSpeed', p_speed));
    return;
  end if;

  if p_action = 'RESET' then
    if s.status = 'ARCHIVED' then raise exception 'Sesi yang diarsipkan tidak dapat direset' using errcode = 'SM422'; end if;
    if p_clear_history then
      delete from public.orders         where session_id = p_session;
      delete from public.market_candles where session_id = p_session and run_no > 0;  -- riwayat sebelum sesi tetap
      delete from public.price_ticks    where session_id = p_session;
    else
      v_cancelled := private.cancel_all_pending(p_session, 'Sesi direset oleh dosen');
    end if;
    delete from public.holdings h using public.portfolios p where p.id = h.portfolio_id and p.session_id = p_session;
    update public.portfolios set cash_balance = 100000000, reserved_cash = 0, realized_pnl = 0, updated_at = now()
     where session_id = p_session;
    -- Anggota yang bergabung selagi sesi ENDED belum punya portofolio.
    insert into public.portfolios (session_id, student_id)
    select p_session, m.student_id from public.class_members m where m.class_id = s.class_id
    on conflict do nothing;
    get diagnostics v_added = row_count;
    update public.session_stocks
       set current_price = initial_price, prev_close = initial_price, day_open = initial_price, day_high = initial_price,
           day_low = initial_price, current_volume = 0, last_tick_at = null
     where session_id = p_session;
    -- Seed baru: harga run sebelumnya tidak bisa dipakai menebak run berikutnya.
    update engine.session_state set rng_seed = gen_random_uuid()::text, latent_prices = '{}'::jsonb where session_id = p_session;
    update public.simulation_sessions
       set status = 'IDLE', run_no = run_no + 1, last_seq = 0, last_tick_at = null, current_sim_time = sim_start_time,
           status_changed_at = clock_timestamp(), updated_at = now()
     where id = p_session;
    perform private.audit(p_session, p_actor, p_action, v_payload || jsonb_build_object(
      'toStatus', 'IDLE', 'clearHistory', p_clear_history, 'cancelledOrders', v_cancelled, 'addedPortfolios', v_added));
    return;
  end if;

  v_new := case
    when p_action = 'START'   and s.status = 'IDLE'    then 'RUNNING'
    when p_action = 'RESUME'  and s.status = 'PAUSED'  then 'RUNNING'
    when p_action = 'PAUSE'   and s.status = 'RUNNING' then 'PAUSED'
    when p_action = 'END'     and s.status in ('IDLE', 'RUNNING', 'PAUSED') then 'ENDED'
    when p_action = 'ARCHIVE' and s.status = 'ENDED'   then 'ARCHIVED' end;
  if v_new is null then
    raise exception 'Aksi % tidak dapat dilakukan saat status sesi %', p_action, s.status using errcode = 'SM422'; end if;

  update public.simulation_sessions
     set status = v_new, status_changed_at = clock_timestamp(), updated_at = now() where id = p_session;
  if v_new = 'ENDED' then v_cancelled := private.cancel_all_pending(p_session, 'Sesi simulasi diakhiri dosen'); end if;
  perform private.audit(p_session, p_actor, p_action,
    v_payload || jsonb_build_object('toStatus', v_new, 'cancelledOrders', v_cancelled));
end $$;

-- ------------------------------------------------------------------- hak akses --
revoke execute on function public.set_watch(text, boolean), public.get_index_series(uuid, text) from public, anon;
grant execute on function public.set_watch(text, boolean), public.get_index_series(uuid, text) to authenticated;

-- Sesi yang belum berakhir ikut mendapat riwayat.
do $$
declare r record;
begin
  for r in
    select k.session_id, array_agg(k.symbol) as symbols
      from public.session_stocks k join public.simulation_sessions s on s.id = k.session_id
     where s.status not in ('ENDED', 'ARCHIVED')
       and not exists (select 1 from public.market_candles c where c.session_id = s.id and c.run_no = 0)
     group by k.session_id
  loop
    perform private.seed_history(r.session_id, r.symbols);
  end loop;
end $$;
