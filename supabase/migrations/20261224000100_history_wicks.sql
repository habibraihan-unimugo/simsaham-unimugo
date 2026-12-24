-- Riwayat 1h sebelum sesi: high dan low kini diambil dari ekstrem jalur harga kontinu di dalam jam
-- itu (Brownian bridge antara harga buka dan tutup), bukan dari 4 titik saja. Dengan 4 titik, sekitar
-- 60% candle 1h tidak punya sumbu; candle sesi dari engine (12 langkah per menit) hanya sekitar 20%.
-- Perubahan harga per jam (buka ke tutup) tetap berdistribusi sama seperti sebelumnya.
create or replace function private.seed_history(p_session uuid, p_symbols text[], p_days integer default 140) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_start date; v_day date; v_days date[] := '{}'; d date; hr record;
  v_bucket timestamptz[] := '{}'; v_minutes integer[] := '{}'; v_open_day boolean[] := '{}'; v_close_day boolean[] := '{}';
  v_market double precision[] := '{}'; v_gap double precision[] := '{}';
  k record; n integer; i integer;
  x double precision; v_pc double precision; sd double precision; rho double precision; own double precision;
  lo double precision; hi double precision; a double precision; span double precision;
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
      a := x;
      sd := k.annual_volatility * sqrt(v_minutes[i]::double precision / (252 * 330));
      x := least(hi, greatest(lo, a + sd * (rho * v_market[i] + own * private.normal())));
      -- Maksimum jalur Brownian dari a ke x dengan variansi sd²: (a + x + √((x − a)² − 2·sd²·ln U)) ÷ 2;
      -- minimum simetris. Keduanya diambil terpisah, cukup untuk ilustrasi.
      span := (x - a) ^ 2;
      o := o || a; c := c || x;
      h := h || least(hi, (a + x + sqrt(span - 2 * sd ^ 2 * ln(1 - random()))) / 2);
      l := l || greatest(lo, (a + x - sqrt(span - 2 * sd ^ 2 * ln(1 - random()))) / 2);
      v := v || (greatest(1, round(k.avg_daily_volume * v_minutes[i] / 330.0
                 * (case when v_open_day[i] or v_close_day[i] then 1.35 else 0.8 end)
                 * exp(0.5 * private.normal() - 0.125) / 100)) * 100)::bigint;
    end loop;

    v_shift := ln(k.initial_price::double precision) - x;  -- tutup terakhir = harga awal sesi
    -- Pembulatan ke fraksi harga (sama dengan private.round_tick) ditulis langsung di sini: fungsi
    -- dengan SET search_path tidak bisa disisipkan Postgres, dan memanggilnya ~116.000 kali per sesi
    -- 35 saham memakan beberapa detik, mendekati batas waktu permintaan.
    insert into public.market_candles (session_id, run_no, symbol, timeframe, "timestamp", open, high, low, close, market_volume)
    select p_session, 0, k.symbol, '1h', u.b, rr.r[1], greatest(rr.r[2], rr.r[1], rr.r[4]), least(rr.r[3], rr.r[1], rr.r[4]), rr.r[4], u.vol
      from unnest(v_bucket, o, h, l, c, v) as u(b, uo, uh, ul, uc, vol)
      cross join lateral (
        select array_agg(greatest(50, round(z.p / z.s) * z.s) order by z.j) as r
          from (select x.j, x.p::numeric as p,
                       (case when x.p < 200 then 1 when x.p < 500 then 2 when x.p < 2000 then 5
                             when x.p < 5000 then 10 else 25 end)::numeric as s
                  from unnest(array[exp(u.uo + v_shift), exp(u.uh + v_shift), exp(u.ul + v_shift), exp(u.uc + v_shift)])
                       with ordinality as x(p, j)) z
      ) rr;
  end loop;

  insert into public.market_candles (session_id, run_no, symbol, timeframe, "timestamp", open, high, low, close, market_volume)
  select p_session, 0, symbol, '1d', day,
         (array_agg(open order by "timestamp"))[1], max(high), min(low),
         (array_agg(close order by "timestamp" desc))[1], sum(market_volume)
    from (select *, to_timestamp(floor((extract(epoch from "timestamp") + 25200) / 86400) * 86400 - 25200) as day  -- = private.candle_bucket(.., '1d')
            from public.market_candles
           where session_id = p_session and run_no = 0 and timeframe = '1h' and symbol = any (p_symbols)) x
   group by symbol, day;
end $$;

-- Buat ulang riwayat setiap sesi yang sudah punya riwayat, termasuk yang sudah berakhir, agar
-- grafik tinjau ulang dan Indeks simulasi memakai riwayat baru. Candle sesi (run_no > 0), order,
-- dan portofolio tidak tersentuh; tutup terakhir riwayat tetap sama dengan harga awal sesi.
do $$
declare r record;
begin
  for r in
    select k.session_id, array_agg(k.symbol) as symbols
      from public.session_stocks k
     where exists (select 1 from public.market_candles c where c.session_id = k.session_id and c.run_no = 0)
     group by k.session_id
  loop
    delete from public.market_candles where session_id = r.session_id and run_no = 0;
    perform private.seed_history(r.session_id, r.symbols);
  end loop;
end $$;
