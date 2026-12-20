-- ============================================================================
-- SIMSAHAM 4/4 - Row Level Security & hak akses
--
-- Prinsip: klien hanya boleh MEMBACA baris yang berhak dilihatnya. Semua penulisan
-- lewat RPC SECURITY DEFINER; tidak ada policy INSERT/UPDATE/DELETE untuk data pasar,
-- portofolio, maupun order. Satu-satunya pengecualian: mengganti nama sendiri.
-- ============================================================================

alter table public.profiles            enable row level security;
alter table public.lecturer_allowlist  enable row level security;  -- tanpa policy: tertutup untuk klien
alter table public.classes             enable row level security;
alter table public.class_members       enable row level security;
alter table public.stocks              enable row level security;
alter table public.simulation_sessions enable row level security;
alter table public.session_stocks      enable row level security;
alter table public.price_ticks         enable row level security;
alter table public.market_candles      enable row level security;
alter table public.portfolios          enable row level security;
alter table public.holdings            enable row level security;
alter table public.orders              enable row level security;
alter table public.audit_logs          enable row level security;
alter table engine.session_state       enable row level security;  -- tanpa policy

-- (select auth.uid()) dievaluasi sekali per query, bukan sekali per baris.
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.teaches((select auth.uid()), id));
create policy profiles_rename_self on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy classes_read on public.classes for select to authenticated
  using (private.owns_class((select auth.uid()), id) or private.in_class((select auth.uid()), id));
create policy class_members_read on public.class_members for select to authenticated
  using (student_id = (select auth.uid()) or private.owns_class((select auth.uid()), class_id));

create policy stocks_read on public.stocks for select to authenticated using (true);

create policy sessions_read on public.simulation_sessions for select to authenticated
  using (private.owns_class((select auth.uid()), class_id) or private.in_class((select auth.uid()), class_id));
create policy session_stocks_read on public.session_stocks for select to authenticated
  using (private.can_view_session((select auth.uid()), session_id));
create policy price_ticks_read on public.price_ticks for select to authenticated
  using (private.can_view_session((select auth.uid()), session_id));
create policy market_candles_read on public.market_candles for select to authenticated
  using (private.can_view_session((select auth.uid()), session_id));

create policy portfolios_read on public.portfolios for select to authenticated
  using (student_id = (select auth.uid()) or private.owns_session((select auth.uid()), session_id));
create policy holdings_read on public.holdings for select to authenticated
  using (private.can_view_portfolio((select auth.uid()), portfolio_id));
create policy orders_read on public.orders for select to authenticated
  using (private.can_view_portfolio((select auth.uid()), portfolio_id));

create policy audit_logs_read on public.audit_logs for select to authenticated
  using (private.owns_session((select auth.uid()), session_id));

-- -------------------------------------------------------------- hak tabel --
-- Supabase memberi hak luas secara default; cabut semuanya, beri ulang seperlunya.
revoke all on all tables    in schema public, private, engine from anon, authenticated;
revoke all on all sequences in schema public, private, engine from anon, authenticated;
grant select on public.profiles, public.classes, public.class_members, public.stocks, public.simulation_sessions,
                public.session_stocks, public.price_ticks, public.market_candles, public.portfolios, public.holdings,
                public.orders, public.audit_logs to authenticated;
grant update (full_name) on public.profiles to authenticated;

-- ------------------------------------------------------------- hak fungsi --
revoke execute on all functions in schema public, private, engine from public, anon, authenticated;
grant execute on function
  public.create_class(text),
  public.join_class(text),
  public.create_session(uuid, text, text[], date, integer),
  public.execute_market_order(uuid, text, public.order_side, integer, uuid),
  public.place_conditional_order(uuid, text, public.order_side, public.order_type, integer, numeric, uuid),
  public.cancel_order(uuid),
  public.get_candles(uuid, text, text, integer, timestamptz, integer),
  public.get_session_snapshot(uuid, text, text, integer),
  public.get_leaderboard(uuid),
  public.get_trade_feed(uuid, integer)
to authenticated;

-- Fungsi yang dipanggil oleh policy RLS atas nama pengguna.
grant usage on schema private to authenticated;
grant execute on function
  private.owns_class(uuid, uuid), private.in_class(uuid, uuid), private.owns_session(uuid, uuid),
  private.can_view_session(uuid, uuid), private.teaches(uuid, uuid), private.can_view_portfolio(uuid, uuid)
to authenticated;

-- Objek yang dibuat kemudian tertutup secara default.
alter default privileges in schema public, private, engine revoke all on tables from anon, authenticated;
alter default privileges in schema public, private, engine revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;  -- hak PUBLIC bawaan hanya bisa dicabut secara global
