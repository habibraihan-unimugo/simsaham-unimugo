-- ============================================================================
-- Pintu masuk engine lewat Data API (HTTPS), untuk engine di Cloudflare.
--
-- Cloudflare tidak bisa memverifikasi sertifikat PostgreSQL Supabase pada koneksi TCP
-- langsung, jadi engine memanggil fungsi ini dengan secret key. Logikanya tetap di
-- engine.*; pembungkus ini hanya bisa dijalankan service_role, bukan pengguna aplikasi.
-- ============================================================================

create or replace function public.engine_load_session(p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select engine.load_session(p_session)
$$;

create or replace function public.engine_session_access(p_user uuid, p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select engine.session_access(p_user, p_session)
$$;

create or replace function public.engine_commit_tick(
  p_session uuid, p_run_no integer, p_seq bigint, p_bucket timestamptz, p_new_sim_time timestamptz,
  p_ticks jsonb, p_latent jsonb, p_step_actor uuid default null
) returns jsonb
language sql security definer set search_path = '' as $$
  select engine.commit_tick(p_session, p_run_no, p_seq, p_bucket, p_new_sim_time, p_ticks, p_latent, p_step_actor)
$$;

create or replace function public.engine_control(
  p_session uuid, p_actor uuid, p_action text, p_speed integer default null, p_clear_history boolean default false
) returns void
language sql security definer set search_path = '' as $$
  select engine.control(p_session, p_actor, p_action, p_speed, p_clear_history)
$$;

create or replace function public.engine_mark_recovered(p_session uuid) returns void
language sql security definer set search_path = '' as $$
  select engine.mark_recovered(p_session)
$$;

revoke execute on function
  public.engine_load_session(uuid),
  public.engine_session_access(uuid, uuid),
  public.engine_commit_tick(uuid, integer, bigint, timestamptz, timestamptz, jsonb, jsonb, uuid),
  public.engine_control(uuid, uuid, text, integer, boolean),
  public.engine_mark_recovered(uuid)
from public, anon, authenticated;

grant execute on function
  public.engine_load_session(uuid),
  public.engine_session_access(uuid, uuid),
  public.engine_commit_tick(uuid, integer, bigint, timestamptz, timestamptz, jsonb, jsonb, uuid),
  public.engine_control(uuid, uuid, text, integer, boolean),
  public.engine_mark_recovered(uuid)
to service_role;
