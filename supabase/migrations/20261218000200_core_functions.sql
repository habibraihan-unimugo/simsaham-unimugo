-- ============================================================================
-- SIMSAHAM 2/4 - Fungsi pembantu, identitas, dan eksekusi order atomik
--
-- Urutan penguncian (selalu sama, sehingga tidak bisa deadlock):
--   simulation_sessions  ->  portfolios  ->  orders / holdings
-- Order mahasiswa memegang sesi FOR SHARE (boleh paralel antar mahasiswa),
-- sedangkan commit tick memegangnya FOR UPDATE. Akibatnya harga tidak mungkin
-- berubah di tengah-tengah eksekusi sebuah order.
-- ============================================================================

create function private.buy_fee_rate()  returns numeric language sql immutable set search_path = '' as $$ select 0.0015 $$;
create function private.sell_fee_rate() returns numeric language sql immutable set search_path = '' as $$ select 0.0025 $$;

-- Fraksi harga Bursa Efek Indonesia.
create function private.tick_size(p_price numeric) returns numeric
language sql immutable set search_path = '' as $$
  select case when p_price < 200 then 1 when p_price < 500 then 2 when p_price < 2000 then 5
              when p_price < 5000 then 10 else 25 end::numeric
$$;

create function private.timeframe_seconds(p_timeframe text) returns integer
language sql immutable set search_path = '' as $$
  select case p_timeframe when '1m' then 60 when '5m' then 300 when '15m' then 900
                          when '1h' then 3600 when '1d' then 86400 end
$$;

-- Awal candle, dibulatkan menurut waktu WIB (UTC+7).
create function private.candle_bucket(p_ts timestamptz, p_timeframe text) returns timestamptz
language sql immutable set search_path = '' as $$
  select to_timestamp(
    floor((extract(epoch from p_ts) + 25200) / private.timeframe_seconds(p_timeframe))
      * private.timeframe_seconds(p_timeframe) - 25200)
$$;

-- --------------------------------------------------------------- identitas --
create function private.role_for(p_email text, p_confirmed_at timestamptz) returns public.user_role
language sql stable security definer set search_path = '' as $$
  select case when p_confirmed_at is not null
               and exists (select 1 from public.lecturer_allowlist a where a.email = lower(trim(p_email)))
              then 'lecturer' else 'student' end::public.user_role
$$;

-- Peran TIDAK pernah dibaca dari metadata pendaftaran (bisa diisi sesuka klien).
create function private.sync_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id, lower(new.email),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)), 120),
    private.role_for(new.email, new.email_confirmed_at))
  on conflict (id) do update set email = excluded.email, role = excluded.role;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.sync_profile();
create trigger on_auth_user_email_changed after update of email, email_confirmed_at on auth.users
  for each row when (old.email is distinct from new.email or old.email_confirmed_at is distinct from new.email_confirmed_at)
  execute function private.sync_profile();

-- Perubahan daftar dosen langsung berlaku untuk akun yang sudah ada.
create function private.sync_allowlist() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set role = private.role_for(u.email, u.email_confirmed_at)
    from auth.users u
   where u.id = p.id and p.email in (coalesce(new.email, ''), coalesce(old.email, ''));
  return null;
end $$;
create trigger lecturer_allowlist_sync after insert or update or delete on public.lecturer_allowlist
  for each row execute function private.sync_allowlist();

-- -------------------------------------------------------------- hak akses --
create function private.is_lecturer(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_user and role = 'lecturer')
$$;
create function private.owns_class(p_user uuid, p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_lecturer(p_user)
     and exists (select 1 from public.classes where id = p_class and lecturer_id = p_user)
$$;
create function private.in_class(p_user uuid, p_class uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_members where class_id = p_class and student_id = p_user)
$$;
create function private.owns_session(p_user uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.simulation_sessions s
                  where s.id = p_session and private.owns_class(p_user, s.class_id))
$$;
create function private.can_view_session(p_user uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.simulation_sessions s where s.id = p_session
                    and (private.owns_class(p_user, s.class_id) or private.in_class(p_user, s.class_id)))
$$;
create function private.teaches(p_lecturer uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_lecturer(p_lecturer) and exists (
    select 1 from public.class_members m join public.classes c on c.id = m.class_id
     where m.student_id = p_student and c.lecturer_id = p_lecturer)
$$;
create function private.can_view_portfolio(p_user uuid, p_portfolio uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.portfolios p where p.id = p_portfolio
                    and (p.student_id = p_user or private.owns_session(p_user, p.session_id)))
$$;

create function private.audit(p_session uuid, p_actor uuid, p_action text, p_payload jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (session_id, actor_id, actor_name, action, payload_json)
  values (p_session, p_actor,
          coalesce((select full_name from public.profiles where id = p_actor), 'Sistem'), p_action, p_payload)
$$;

-- ------------------------------------------------- notifikasi perubahan order --
-- Satu jalur untuk semua perubahan order (RPC mahasiswa maupun engine).
-- Engine mendengarkan kanal ini lalu meneruskannya ke pemilik order dan dosen.
create function private.order_json(o public.orders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'sessionId', o.session_id, 'runNo', o.run_no, 'symbol', o.symbol, 'side', o.side, 'type', o.type,
    'priceTarget', o.price_target, 'lotQuantity', o.lot_quantity, 'filledLots', o.filled_lots,
    'status', o.status, 'reason', o.status_reason, 'fee', o.fee_amount, 'realizedPnl', o.realized_pnl,
    'executedPrice', o.executed_price, 'executedSimTime', o.executed_sim_time,
    'executedAt', o.executed_at, 'createdAt', o.created_at)
$$;
-- Order yang langsung tereksekusi lewat PENDING sesaat; klien hanya perlu keadaan
-- akhirnya, jadi trigger ditunda sampai akhir transaksi dan membaca baris terbaru.
create function private.notify_order_final() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = new.id;
  if found and o.status = new.status then
    perform pg_notify('simsaham_order', (
      select (private.order_json(o) || jsonb_build_object('studentId', p.student_id, 'studentName', pr.full_name))::text
        from public.portfolios p join public.profiles pr on pr.id = p.student_id where p.id = o.portfolio_id));
  end if;
  return null;
end $$;
create constraint trigger orders_notify_insert after insert on public.orders
  deferrable initially deferred for each row execute function private.notify_order_final();
create constraint trigger orders_notify_update after update of status on public.orders
  deferrable initially deferred for each row when (old.status is distinct from new.status)
  execute function private.notify_order_final();

-- --------------------------------------------------------- pembatalan order --
-- Melepas saldo/lot yang ditahan. Pemanggil sudah memegang kunci portofolio.
create function private.release_and_cancel(o public.orders, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if o.status <> 'PENDING' then return; end if;
  if o.type = 'LIMIT' and o.side = 'BUY' then
    update public.portfolios set reserved_cash = reserved_cash - o.reserved_cash, updated_at = now() where id = o.portfolio_id;
  elsif o.type = 'LIMIT' then
    update public.holdings set reserved_lots = reserved_lots - o.lot_quantity
     where portfolio_id = o.portfolio_id and symbol = o.symbol;
  end if;
  update public.orders set status = 'CANCELLED', status_reason = p_reason, reserved_cash = 0 where id = o.id;
end $$;

create function private.cancel_all_pending(p_session uuid, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare o public.orders; n integer := 0;
begin
  perform 1 from public.portfolios where session_id = p_session order by id for update;
  for o in select * from public.orders where session_id = p_session and status = 'PENDING' loop
    perform private.release_and_cancel(o, p_reason);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------- penyelesaian order --
-- Satu-satunya tempat saldo dan kepemilikan berubah akibat transaksi.
-- Pemanggil wajib sudah mengunci baris sesi.
create function private.fill_order(p_order uuid, p_price numeric, p_seq bigint, p_sim_time timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders; p public.portfolios; h public.holdings; r public.orders;
  v_qty integer; v_gross numeric; v_fee numeric; v_cost numeric; v_pnl numeric;
begin
  select pf.* into p from public.portfolios pf
    join public.orders od on od.portfolio_id = pf.id where od.id = p_order for update of pf;
  select * into o from public.orders where id = p_order for update;
  if o.status <> 'PENDING' then return; end if;  -- sudah dibatalkan oleh order lain pada tick yang sama

  if o.side = 'BUY' then
    v_qty   := o.lot_quantity;
    v_gross := p_price * v_qty * 100;
    v_fee   := round(v_gross * private.buy_fee_rate(), 2);
    if p.cash_balance - p.reserved_cash + o.reserved_cash < v_gross + v_fee then
      perform private.release_and_cancel(o, 'Saldo tidak mencukupi saat eksekusi');
      return;
    end if;
    update public.portfolios
       set cash_balance = cash_balance - v_gross - v_fee, reserved_cash = reserved_cash - o.reserved_cash, updated_at = now()
     where id = p.id;
    insert into public.holdings (portfolio_id, symbol, lot_quantity, total_cost)
    values (p.id, o.symbol, v_qty, v_gross + v_fee)
    on conflict (portfolio_id, symbol) do update
       set lot_quantity = public.holdings.lot_quantity + excluded.lot_quantity,
           total_cost   = public.holdings.total_cost + excluded.total_cost;
  else
    select * into h from public.holdings where portfolio_id = p.id and symbol = o.symbol for update;
    -- Lot milik LIMIT SELL ini sendiri boleh dipakai; lot yang ditahan order lain tidak.
    v_qty := least(o.lot_quantity, coalesce(h.lot_quantity - h.reserved_lots, 0)
                                   + case when o.type = 'LIMIT' then o.lot_quantity else 0 end);
    if v_qty <= 0 then
      perform private.release_and_cancel(o, 'Tidak ada lot yang tersedia untuk dijual');
      return;
    end if;
    v_gross := p_price * v_qty * 100;
    v_fee   := round(v_gross * private.sell_fee_rate(), 2);
    v_cost  := case when v_qty = h.lot_quantity then h.total_cost
                    else round(h.total_cost * v_qty / h.lot_quantity, 2) end;
    v_pnl   := v_gross - v_fee - v_cost;
    update public.holdings
       set reserved_lots = reserved_lots - case when o.type = 'LIMIT' then o.lot_quantity else 0 end,
           lot_quantity  = lot_quantity - v_qty, total_cost = total_cost - v_cost
     where portfolio_id = p.id and symbol = o.symbol;
    update public.portfolios
       set cash_balance = cash_balance + v_gross - v_fee, realized_pnl = realized_pnl + v_pnl, updated_at = now()
     where id = p.id;
  end if;

  update public.orders
     set status = 'FILLED', filled_lots = v_qty, fee_amount = v_fee, realized_pnl = v_pnl, reserved_cash = 0,
         executed_price = p_price, executed_seq = p_seq, executed_sim_time = p_sim_time, executed_at = clock_timestamp(),
         status_reason = case when v_qty < lot_quantity then 'Dieksekusi sesuai sisa lot yang dimiliki' end
   where id = o.id;

  -- Posisi habis: SL/TP lama tidak boleh ikut memicu posisi yang dibuka kemudian.
  if o.side = 'SELL' and v_qty = h.lot_quantity then
    for r in select * from public.orders where portfolio_id = p.id and symbol = o.symbol and status = 'PENDING'
                and type in ('STOP_LOSS', 'TAKE_PROFIT') loop
      perform private.release_and_cancel(r, 'Posisi saham sudah habis terjual');
    end loop;
  end if;
end $$;

-- --------------------------------------------------------- penerimaan order --
create function private.place_order(
  p_student uuid, p_session uuid, p_symbol text, p_side public.order_side, p_type public.order_type,
  p_lots integer, p_price numeric, p_client_order_id uuid
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  s public.simulation_sessions; st public.session_stocks; p public.portfolios; h public.holdings; o public.orders;
  v_reason text; v_total numeric := 0; v_marketable boolean := false; v_id uuid;
begin
  if p_student is null then raise exception 'Anda harus masuk terlebih dahulu' using errcode = '42501'; end if;
  if p_side is null or p_type is null then raise exception 'Jenis order tidak valid' using errcode = '22023'; end if;
  if p_lots is null or p_lots < 1 or p_lots > 1000000 then
    raise exception 'Jumlah lot harus antara 1 dan 1.000.000' using errcode = '22023'; end if;
  if p_type = 'MARKET' then
    p_price := null;
  elsif p_price is null or p_price < 50 or p_price > 10000000 then
    raise exception 'Harga order harus antara Rp50 dan Rp10.000.000' using errcode = '22023';
  elsif p_price % private.tick_size(p_price) <> 0 then
    raise exception 'Harga harus kelipatan fraksi Rp%', private.tick_size(p_price) using errcode = '22023';
  end if;
  if p_type in ('STOP_LOSS', 'TAKE_PROFIT') and p_side <> 'SELL' then
    raise exception 'Stop loss dan take profit hanya untuk menjual' using errcode = '22023'; end if;

  -- (1) kunci sesi: menunggu tick yang sedang di-commit, lalu menahan tick berikutnya
  select * into s from public.simulation_sessions where id = p_session for share;
  if not found or not private.in_class(p_student, s.class_id) then
    raise exception 'Anda bukan peserta sesi ini' using errcode = '42501'; end if;
  -- (2) kunci portofolio: order bersamaan dari mahasiswa yang sama diproses bergantian
  select * into p from public.portfolios where session_id = p_session and student_id = p_student for update;
  if not found then raise exception 'Portofolio tidak ditemukan' using errcode = '42501'; end if;

  if p_client_order_id is not null then
    select * into o from public.orders where portfolio_id = p.id and client_order_id = p_client_order_id;
    if found then return o; end if;
  end if;

  select * into st from public.session_stocks where session_id = p_session and symbol = p_symbol;
  if not found then raise exception 'Saham % tidak tersedia di sesi ini', p_symbol using errcode = '22023'; end if;
  select * into h from public.holdings where portfolio_id = p.id and symbol = p_symbol for update;

  if s.status <> 'RUNNING' then
    v_reason := 'Pasar sedang tidak berjalan';
  elsif greatest(coalesce(s.last_tick_at, '-infinity'), s.status_changed_at) < clock_timestamp() - interval '15 seconds' then
    -- Engine mati tanpa sempat mengubah status: harga beku tidak boleh diperdagangkan.
    v_reason := 'Mesin simulasi sedang terputus, coba lagi sebentar lagi';
  elsif p_side = 'BUY' then
    v_marketable := p_type = 'MARKET' or p_price >= st.current_price;  -- limit di atas pasar: pakai harga pasar
    v_total := (case when v_marketable then st.current_price else p_price end) * p_lots * 100;
    v_total := v_total + round(v_total * private.buy_fee_rate(), 2);
    if v_total > p.cash_balance - p.reserved_cash then v_reason := 'Saldo tidak mencukupi'; end if;
  elsif p_type in ('MARKET', 'LIMIT') then
    v_marketable := p_type = 'MARKET' or p_price <= st.current_price;
    if p_lots > coalesce(h.lot_quantity - h.reserved_lots, 0) then v_reason := 'Lot yang tersedia tidak mencukupi'; end if;
  else
    if p_lots > coalesce(h.lot_quantity, 0) then v_reason := 'Lot yang dimiliki tidak mencukupi';
    elsif p_type = 'STOP_LOSS'   and p_price >= st.current_price then v_reason := 'Harga stop loss harus di bawah harga pasar';
    elsif p_type = 'TAKE_PROFIT' and p_price <= st.current_price then v_reason := 'Harga take profit harus di atas harga pasar';
    end if;
  end if;
  if v_reason is null and not v_marketable and
     (select count(*) from public.orders where portfolio_id = p.id and status = 'PENDING') >= 50 then
    v_reason := 'Maksimal 50 order menunggu';
  end if;

  insert into public.orders (session_id, portfolio_id, run_no, client_order_id, symbol, side, type, price_target, lot_quantity,
                             status, status_reason, reserved_cash)
  values (p_session, p.id, s.run_no, coalesce(p_client_order_id, gen_random_uuid()), p_symbol, p_side, p_type, p_price, p_lots,
          case when v_reason is null then 'PENDING' else 'REJECTED' end::public.order_status, v_reason,
          case when v_reason is null and p_type = 'LIMIT' and p_side = 'BUY' then v_total else 0 end)
  returning id into v_id;

  if v_reason is null then
    if p_type = 'LIMIT' and p_side = 'BUY' then
      update public.portfolios set reserved_cash = reserved_cash + v_total, updated_at = now() where id = p.id;
    elsif p_type = 'LIMIT' then
      update public.holdings set reserved_lots = reserved_lots + p_lots where portfolio_id = p.id and symbol = p_symbol;
    end if;
    if v_marketable then
      perform private.fill_order(v_id, st.current_price, s.last_seq, s.current_sim_time);
    end if;
  end if;
  select * into o from public.orders where id = v_id;
  return o;
end $$;

-- -------------------------------------------------------- pembuatan portofolio --
create function private.portfolios_for_session() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.portfolios (session_id, student_id)
  select new.id, m.student_id from public.class_members m where m.class_id = new.class_id
  on conflict do nothing;
  return null;
end $$;
create trigger sessions_create_portfolios after insert on public.simulation_sessions
  for each row execute function private.portfolios_for_session();

create function private.portfolios_for_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.portfolios (session_id, student_id)
  select s.id, new.student_id from public.simulation_sessions s
   where s.class_id = new.class_id and s.status not in ('ENDED', 'ARCHIVED')
  on conflict do nothing;
  return null;
end $$;
create trigger members_create_portfolios after insert on public.class_members
  for each row execute function private.portfolios_for_member();
