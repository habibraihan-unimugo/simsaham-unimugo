-- ============================================================================
-- SIMSAHAM 3/4 - Fungsi simulation engine & RPC klien
-- ============================================================================

-- ======================== BAGIAN A: KHUSUS ENGINE ============================

-- State lengkap untuk memulai / memulihkan sebuah sesi.
create function engine.load_session(p_session uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'classId', s.class_id, 'name', s.name, 'status', s.status, 'speed', s.speed_multiplier,
    'runNo', s.run_no, 'seq', s.last_seq, 'simTime', s.current_sim_time, 'simStart', s.sim_start_time,
    'simEnd', s.sim_end_time, 'seed', e.rng_seed, 'latent', e.latent_prices,
    'stocks', (select jsonb_agg(jsonb_build_object(
                 'symbol', k.symbol, 'price', k.current_price, 'prevClose', k.prev_close,
                 'volatility', b.annual_volatility, 'avgVolume', b.avg_daily_volume) order by k.symbol)
                 from public.session_stocks k join public.stocks b on b.symbol = k.symbol where k.session_id = s.id))
  from public.simulation_sessions s join engine.session_state e on e.session_id = s.id
  where s.id = p_session
$$;

-- Hak akses seorang pengguna terhadap sebuah sesi: 'lecturer', 'student', atau NULL.
create function engine.session_access(p_user uuid, p_session uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('name', pr.full_name, 'role',
           case when private.owns_session(p_user, p_session) then 'lecturer'
                when private.can_view_session(p_user, p_session) then 'student' end)
  from public.profiles pr where pr.id = p_user
$$;

-- Meng-commit SATU tick secara atomik: catatan tick, candle semua timeframe, harga
-- terkini, jam simulasi, dan eksekusi LIMIT/SL/TP. Semua tersimpan atau tidak sama sekali.
--
-- p_ticks : [{"s":"BBCA","o":8500,"h":8525,"l":8475,"c":8500,"v":12300}, ...]
-- p_step_actor diisi hanya untuk STEP manual saat PAUSED.
create function engine.commit_tick(
  p_session uuid, p_run_no integer, p_seq bigint, p_bucket timestamptz, p_new_sim_time timestamptz,
  p_ticks jsonb, p_latent jsonb, p_step_actor uuid default null
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s public.simulation_sessions; v_now timestamptz; v_new_day boolean; v_count integer; r record; v_ended boolean;
begin
  select * into s from public.simulation_sessions where id = p_session for update;
  if not found then raise exception 'Sesi tidak ditemukan' using errcode = 'SM404'; end if;
  -- Penjaga terhadap dua engine / state usang: tick harus tepat kelanjutan yang tersimpan.
  if s.run_no <> p_run_no or s.last_seq + 1 <> p_seq then
    raise exception 'State engine usang (run % seq %, diharapkan run % seq %)',
      p_run_no, p_seq, s.run_no, s.last_seq + 1 using errcode = 'SM409';
  end if;
  if p_step_actor is null and s.status <> 'RUNNING' then
    raise exception 'Sesi tidak sedang berjalan' using errcode = 'SM409';
  elsif p_step_actor is not null then
    if not private.owns_session(p_step_actor, p_session) then
      raise exception 'Hanya dosen pemilik kelas yang dapat mengendalikan pasar' using errcode = 'SM403'; end if;
    if s.status <> 'PAUSED' then
      raise exception 'STEP hanya bisa dilakukan saat pasar dijeda' using errcode = 'SM422'; end if;
  end if;

  v_now     := clock_timestamp();
  v_new_day := s.last_seq = 0
            or (p_bucket at time zone 'Asia/Jakarta')::date <> (s.current_sim_time at time zone 'Asia/Jakarta')::date;

  insert into public.price_ticks (session_id, run_no, seq, symbol, sim_time, server_time, open, high, low, price, market_volume)
  select p_session, p_run_no, p_seq, k.symbol, p_bucket, v_now, t.o, t.h, t.l, t.c, t.v
    from jsonb_to_recordset(p_ticks) as t(s text, o numeric, h numeric, l numeric, c numeric, v bigint)
    join public.session_stocks k on k.session_id = p_session and k.symbol = t.s;
  get diagnostics v_count = row_count;
  if v_count <> (select count(*) from public.session_stocks where session_id = p_session) then
    raise exception 'Tick tidak memuat seluruh saham sesi';
  end if;

  insert into public.market_candles as mc (session_id, run_no, symbol, timeframe, "timestamp", open, high, low, close, market_volume)
  select p_session, p_run_no, t.s, f.tf, private.candle_bucket(p_bucket, f.tf), t.o, t.h, t.l, t.c, t.v
    from jsonb_to_recordset(p_ticks) as t(s text, o numeric, h numeric, l numeric, c numeric, v bigint)
   cross join (values ('1m'), ('5m'), ('15m'), ('1h'), ('1d')) as f(tf)
  on conflict (session_id, run_no, symbol, timeframe, "timestamp") do update
     set high = greatest(mc.high, excluded.high), low = least(mc.low, excluded.low), close = excluded.close,
         market_volume = mc.market_volume + excluded.market_volume;

  update public.session_stocks k
     set prev_close     = case when v_new_day then k.current_price else k.prev_close end,
         day_open       = case when v_new_day then t.o else k.day_open end,
         day_high       = case when v_new_day then t.h else greatest(k.day_high, t.h) end,
         day_low        = case when v_new_day then t.l else least(k.day_low, t.l) end,
         current_volume = case when v_new_day then t.v else k.current_volume + t.v end,
         current_price  = t.c, last_tick_at = v_now
    from jsonb_to_recordset(p_ticks) as t(s text, o numeric, h numeric, l numeric, c numeric, v bigint)
   where k.session_id = p_session and k.symbol = t.s;

  update engine.session_state set latent_prices = p_latent where session_id = p_session;

  -- Pencocokan order menunggu. Harga eksekusi adalah harga target, atau harga pembukaan
  -- tick bila pasar melompati target (gap): lebih baik untuk LIMIT/TP, lebih buruk untuk SL.
  -- Bila SL dan TP tersentuh pada tick yang sama, SL didahulukan (asumsi konservatif).
  for r in
    select o.id, case when o.type = 'STOP_LOSS' or o.side = 'BUY' then least(o.price_target, t.o)
                      else greatest(o.price_target, t.o) end as px
      from public.orders o
      join jsonb_to_recordset(p_ticks) as t(s text, o numeric, h numeric, l numeric, c numeric, v bigint) on t.s = o.symbol
     where o.session_id = p_session and o.status = 'PENDING'
       and case when o.type = 'STOP_LOSS' or o.side = 'BUY' then t.l <= o.price_target else t.h >= o.price_target end
     order by (o.type = 'STOP_LOSS') desc, o.created_at, o.id
  loop
    perform private.fill_order(r.id, r.px, p_seq, p_bucket);
  end loop;

  v_ended := p_new_sim_time >= s.sim_end_time;
  update public.simulation_sessions
     set last_seq = p_seq, current_sim_time = p_new_sim_time, last_tick_at = v_now, updated_at = v_now,
         status = case when v_ended then 'ENDED' else s.status end,
         status_changed_at = case when v_ended then v_now else s.status_changed_at end
   where id = p_session;

  if p_step_actor is not null then
    perform private.audit(p_session, p_step_actor, 'STEP', jsonb_build_object('seq', p_seq, 'simTime', p_new_sim_time));
  end if;
  if v_ended then
    perform private.cancel_all_pending(p_session, 'Sesi simulasi berakhir');
    perform private.audit(p_session, null, 'SESSION_COMPLETED', jsonb_build_object('seq', p_seq, 'simTime', p_new_sim_time));
  end if;

  return jsonb_build_object('serverTime', v_now, 'status', case when v_ended then 'ENDED' else s.status::text end,
                            'newDay', v_new_day);
end $$;

-- Semua perubahan status pasar lewat satu pintu, satu transaksi dengan catatan auditnya.
create function engine.control(
  p_session uuid, p_actor uuid, p_action text, p_speed integer default null, p_clear_history boolean default false
) returns void
language plpgsql set search_path = '' as $$
declare
  s public.simulation_sessions; v_new public.session_status; v_cancelled integer := 0; v_payload jsonb;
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
      delete from public.market_candles where session_id = p_session;
      delete from public.price_ticks    where session_id = p_session;
    else
      v_cancelled := private.cancel_all_pending(p_session, 'Sesi direset oleh dosen');
    end if;
    delete from public.holdings h using public.portfolios p where p.id = h.portfolio_id and p.session_id = p_session;
    update public.portfolios set cash_balance = 100000000, reserved_cash = 0, realized_pnl = 0, updated_at = now()
     where session_id = p_session;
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
      'toStatus', 'IDLE', 'clearHistory', p_clear_history, 'cancelledOrders', v_cancelled));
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

-- Dicatat setiap kali engine mengambil alih sesi yang masih RUNNING setelah restart.
create function engine.mark_recovered(p_session uuid) returns void
language plpgsql set search_path = '' as $$
declare s public.simulation_sessions;
begin
  select * into s from public.simulation_sessions where id = p_session;
  perform private.audit(p_session, null, 'ENGINE_RECOVERED', jsonb_build_object(
    'seq', s.last_seq, 'simTime', s.current_sim_time, 'speed', s.speed_multiplier, 'lastTickAt', s.last_tick_at));
end $$;

-- ========================== BAGIAN B: RPC KLIEN ===============================
-- Identitas selalu dari auth.uid(); tidak ada parameter "student_id" yang bisa dipalsukan.

create function public.create_class(p_name text) returns public.classes
language plpgsql security definer set search_path = '' as $$
declare
  c public.classes; v_code text; b bytea;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 karakter, tanpa I/O/0/1
begin
  if not private.is_lecturer(auth.uid()) then
    raise exception 'Hanya dosen yang dapat membuat kelas' using errcode = '42501'; end if;
  loop
    b := uuid_send(gen_random_uuid()); v_code := '';
    for i in 0..3 loop v_code := v_code || substr(alphabet, get_byte(b, i) % 32 + 1, 1); end loop;
    for i in 10..13 loop v_code := v_code || substr(alphabet, get_byte(b, i) % 32 + 1, 1); end loop;
    begin
      insert into public.classes (name, lecturer_id, join_code) values (trim(p_name), auth.uid(), v_code) returning * into c;
      return c;
    exception when unique_violation then null;  -- kode bentrok, coba lagi
    end;
  end loop;
end $$;

create function public.join_class(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_class uuid;
begin
  if auth.uid() is null then raise exception 'Anda harus masuk terlebih dahulu' using errcode = '42501'; end if;
  if private.is_lecturer(auth.uid()) then raise exception 'Dosen tidak dapat bergabung sebagai mahasiswa' using errcode = '42501'; end if;
  select id into v_class from public.classes where join_code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if v_class is null then raise exception 'Kode kelas tidak ditemukan' using errcode = 'P0002'; end if;
  insert into public.class_members (class_id, student_id) values (v_class, auth.uid()) on conflict do nothing;
  return v_class;
end $$;

create function public.create_session(
  p_class_id uuid, p_name text, p_symbols text[], p_start_date date, p_trading_days integer
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_symbols text[]; v_day date := p_start_date; v_last date; v_left integer := p_trading_days; v_start timestamptz;
begin
  if not private.owns_class(auth.uid(), p_class_id) then
    raise exception 'Hanya dosen pemilik kelas yang dapat membuat sesi' using errcode = '42501'; end if;
  if p_trading_days is null or p_trading_days not between 1 and 250 then
    raise exception 'Durasi harus 1 sampai 250 hari bursa' using errcode = '22023'; end if;
  if p_start_date is null then raise exception 'Tanggal mulai wajib diisi' using errcode = '22023'; end if;
  select array_agg(symbol) into v_symbols from public.stocks where symbol = any (p_symbols);
  if v_symbols is null or cardinality(v_symbols) <> (select count(distinct x) from unnest(p_symbols) x) then
    raise exception 'Pilih minimal satu saham yang valid' using errcode = '22023'; end if;

  while extract(isodow from v_day) > 5 loop v_day := v_day + 1; end loop;
  v_start := (v_day + time '09:00') at time zone 'Asia/Jakarta';
  loop
    if extract(isodow from v_day) <= 5 then v_last := v_day; v_left := v_left - 1; end if;
    exit when v_left = 0;
    v_day := v_day + 1;
  end loop;

  insert into public.simulation_sessions (class_id, name, trading_days, sim_start_time, sim_end_time, current_sim_time, created_by)
  values (p_class_id, trim(p_name), p_trading_days, v_start, (v_last + time '16:00') at time zone 'Asia/Jakarta', v_start, auth.uid())
  returning id into v_id;
  insert into public.session_stocks (session_id, symbol, initial_price, prev_close, day_open, day_high, day_low, current_price)
  select v_id, symbol, base_price, base_price, base_price, base_price, base_price, base_price
    from public.stocks where symbol = any (v_symbols);
  insert into engine.session_state (session_id) values (v_id);
  perform private.audit(v_id, auth.uid(), 'SESSION_CREATED', jsonb_build_object('symbols', v_symbols, 'tradingDays', p_trading_days));
  return v_id;
end $$;

-- ------------------------------------------------------------------ order --
create function public.execute_market_order(
  p_session_id uuid, p_symbol text, p_side public.order_side, p_lots integer, p_client_order_id uuid default null
) returns jsonb
language sql security definer set search_path = '' as $$
  select private.order_json(private.place_order(auth.uid(), p_session_id, p_symbol, p_side, 'MARKET', p_lots, null, p_client_order_id))
$$;

-- LIMIT, STOP_LOSS, TAKE_PROFIT.
create function public.place_conditional_order(
  p_session_id uuid, p_symbol text, p_side public.order_side, p_type public.order_type, p_lots integer,
  p_price_target numeric, p_client_order_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_type = 'MARKET' then raise exception 'Gunakan execute_market_order untuk order MARKET' using errcode = '22023'; end if;
  return private.order_json(private.place_order(
    auth.uid(), p_session_id, p_symbol, p_side, p_type, p_lots, p_price_target, p_client_order_id));
end $$;

create function public.cancel_order(p_order_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select od.* into o from public.orders od join public.portfolios p on p.id = od.portfolio_id
   where od.id = p_order_id and p.student_id = auth.uid();
  if not found then raise exception 'Order tidak ditemukan' using errcode = 'P0002'; end if;
  perform 1 from public.simulation_sessions where id = o.session_id for share;
  perform 1 from public.portfolios where id = o.portfolio_id for update;
  select * into o from public.orders where id = p_order_id for update;  -- baca ulang setelah terkunci
  if not found then raise exception 'Order tidak ditemukan' using errcode = 'P0002'; end if;
  if o.status <> 'PENDING' then raise exception 'Order sudah tidak menunggu' using errcode = '22023'; end if;
  perform private.release_and_cancel(o, 'Dibatalkan oleh mahasiswa');
  select * into o from public.orders where id = p_order_id;
  return private.order_json(o);
end $$;

-- ---------------------------------------------------------------- pembacaan --
-- Candle ringkas [epoch, open, high, low, close, volume], urut naik.
create function private.candles_json(
  p_session uuid, p_run_no integer, p_symbol text, p_timeframe text, p_before timestamptz, p_limit integer
) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(extract(epoch from q."timestamp")::bigint, q.open, q.high, q.low, q.close, q.market_volume)
                            order by q."timestamp"), '[]'::jsonb)
  from (select * from public.market_candles c
         where c.session_id = p_session and c.run_no = p_run_no and c.symbol = p_symbol and c.timeframe = p_timeframe
           and (p_before is null or c."timestamp" < p_before)
         order by c."timestamp" desc limit least(greatest(coalesce(p_limit, 1000), 1), 5000)) q
$$;

create function public.get_candles(
  p_session_id uuid, p_symbol text, p_timeframe text default '1m', p_run_no integer default null,
  p_before timestamptz default null, p_limit integer default 1000
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_view_session(auth.uid(), p_session_id) then
    raise exception 'Anda tidak memiliki akses ke sesi ini' using errcode = '42501'; end if;
  return private.candles_json(p_session_id,
    coalesce(p_run_no, (select run_no from public.simulation_sessions where id = p_session_id)),
    p_symbol, p_timeframe, p_before, p_limit);
end $$;

-- Snapshot untuk muat awal & resync. Fungsi STABLE membaca satu snapshot database, jadi
-- harga, candle, portofolio, dan nomor seq di dalamnya pasti berasal dari saat yang sama.
create function public.get_session_snapshot(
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
                 'symbol', k.symbol, 'name', b.name, 'sector', b.sector, 'price', k.current_price, 'prevClose', k.prev_close,
                 'dayOpen', k.day_open, 'dayHigh', k.day_high, 'dayLow', k.day_low, 'volume', k.current_volume) order by k.symbol)
                 from public.session_stocks k join public.stocks b on b.symbol = k.symbol where k.session_id = s.id),
    'symbol', v_symbol, 'timeframe', p_timeframe,
    'candles', private.candles_json(s.id, s.run_no, v_symbol, p_timeframe, null, p_limit),
    'me', v_me);
end $$;

create function public.get_leaderboard(p_session_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.owns_session(auth.uid(), p_session_id) then
    raise exception 'Hanya dosen pemilik kelas yang dapat melihat peringkat' using errcode = '42501'; end if;
  return (
    with v as (
      select p.id, p.student_id, pr.full_name, pr.email, p.cash_balance, p.realized_pnl,
             coalesce(sum(h.lot_quantity::numeric * 100 * k.current_price), 0) as stock_value,
             coalesce(sum(h.lot_quantity::numeric * 100 * k.current_price - h.total_cost), 0) as unrealized,
             (select count(*) from public.orders o join public.simulation_sessions s on s.id = o.session_id
               where o.portfolio_id = p.id and o.run_no = s.run_no and o.status = 'FILLED') as trades
        from public.portfolios p join public.profiles pr on pr.id = p.student_id
        left join public.holdings h on h.portfolio_id = p.id and h.lot_quantity > 0
        left join public.session_stocks k on k.session_id = p.session_id and k.symbol = h.symbol
       where p.session_id = p_session_id
       group by p.id, pr.full_name, pr.email)
    select coalesce(jsonb_agg(jsonb_build_object(
             'rank', q.rank, 'studentId', q.student_id, 'name', q.full_name, 'email', q.email, 'cash', q.cash_balance,
             'stockValue', q.stock_value, 'equity', q.equity, 'unrealizedPnl', q.unrealized, 'realizedPnl', q.realized_pnl,
             'returnPct', round((q.equity / 100000000 - 1) * 100, 4), 'trades', q.trades) order by q.rank, q.full_name), '[]'::jsonb)
      from (select v.*, v.cash_balance + v.stock_value as equity,
                   rank() over (order by v.cash_balance + v.stock_value desc) as rank from v) q);
end $$;

create function public.get_trade_feed(p_session_id uuid, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.owns_session(auth.uid(), p_session_id) then
    raise exception 'Hanya dosen pemilik kelas yang dapat melihat transaksi' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(private.order_json(q.o) || jsonb_build_object('studentId', q.student_id, 'studentName', q.full_name)
                              order by q.at desc), '[]'::jsonb)
      from (select o, p.student_id, pr.full_name, coalesce(o.executed_at, o.created_at) as at
              from public.orders o join public.portfolios p on p.id = o.portfolio_id join public.profiles pr on pr.id = p.student_id
              join public.simulation_sessions s on s.id = o.session_id
             where o.session_id = p_session_id and o.run_no = s.run_no
             order by at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) q);
end $$;
