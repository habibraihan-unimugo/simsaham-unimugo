-- ============================================================================
-- Reset melengkapi portofolio yang belum ada.
--
-- Mahasiswa yang masuk kelas saat sesinya ENDED tidak mendapat portofolio (sengaja). Sesi
-- ENDED masih boleh di-reset lalu dijalankan lagi; tanpa perbaikan ini mahasiswa itu bisa
-- melihat pasar tetapi tidak pernah bisa membuat order.
-- ============================================================================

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
      delete from public.market_candles where session_id = p_session;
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

-- Memperbaiki sesi yang sudah telanjur kena: lengkapi portofolio di sesi yang belum berakhir.
insert into public.portfolios (session_id, student_id)
select s.id, m.student_id
  from public.simulation_sessions s join public.class_members m on m.class_id = s.class_id
 where s.status not in ('ENDED', 'ARCHIVED')
on conflict do nothing;
