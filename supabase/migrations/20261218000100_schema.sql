-- ============================================================================
-- SIMSAHAM 1/4 - Skema tabel
--
--   public  : tabel & RPC yang diekspos ke klien lewat PostgREST (dijaga RLS)
--   private : fungsi pembantu internal (TIDAK diekspos PostgREST)
--   engine  : state & fungsi khusus simulation engine (TIDAK diekspos PostgREST)
-- ============================================================================

create schema if not exists private;
create schema if not exists engine;
revoke all on schema private, engine from public;

create type public.user_role      as enum ('lecturer', 'student');
create type public.session_status as enum ('IDLE', 'RUNNING', 'PAUSED', 'ENDED', 'ARCHIVED');
create type public.order_side     as enum ('BUY', 'SELL');
create type public.order_type     as enum ('MARKET', 'LIMIT', 'STOP_LOSS', 'TAKE_PROFIT');
create type public.order_status   as enum ('PENDING', 'FILLED', 'CANCELLED', 'REJECTED');

-- ---------------------------------------------------------------- pengguna --
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null check (char_length(full_name) between 1 and 120),
  role       public.user_role not null default 'student',
  created_at timestamptz not null default now()
);

-- Hanya email di tabel ini (dan sudah terverifikasi) yang menjadi dosen.
create table public.lecturer_allowlist (
  email      text primary key check (email = lower(trim(email)) and email like '%_@_%'),
  note       text,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------- kelas --
create table public.classes (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 120),
  lecturer_id uuid not null references public.profiles (id),
  join_code   text not null unique,
  created_at  timestamptz not null default now()
);
create index classes_lecturer_idx on public.classes (lecturer_id);

create table public.class_members (
  class_id   uuid not null references public.classes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (class_id, student_id)
);
create index class_members_student_idx on public.class_members (student_id);

-- ------------------------------------------------------------------- saham --
create table public.stocks (
  symbol            text primary key check (symbol ~ '^[A-Z]{4}$'),
  name              text not null,
  sector            text not null,
  base_price        numeric(12, 2) not null check (base_price >= 50),
  annual_volatility numeric(5, 4) not null default 0.35 check (annual_volatility > 0),
  avg_daily_volume  bigint not null default 10000000 check (avg_daily_volume > 0)
);

-- ------------------------------------------------------------ sesi simulasi --
create table public.simulation_sessions (
  id                uuid primary key default gen_random_uuid(),
  class_id          uuid not null references public.classes (id),
  name              text not null check (char_length(trim(name)) between 1 and 120),
  status            public.session_status not null default 'IDLE',
  speed_multiplier  smallint not null default 1 check (speed_multiplier in (1, 2, 5, 10, 20)),
  trading_days      smallint not null check (trading_days between 1 and 250),
  sim_start_time    timestamptz not null,
  sim_end_time      timestamptz not null,
  current_sim_time  timestamptz not null,
  -- run_no naik setiap RESET; last_seq = nomor tick terakhir yang ter-commit di run tersebut.
  run_no            integer not null default 1,
  last_seq          bigint  not null default 0,
  last_tick_at      timestamptz,
  status_changed_at timestamptz not null default now(),
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (sim_end_time > sim_start_time)
);
create index simulation_sessions_class_idx  on public.simulation_sessions (class_id);
create index simulation_sessions_status_idx on public.simulation_sessions (status);

create table public.session_stocks (
  session_id     uuid not null references public.simulation_sessions (id) on delete cascade,
  symbol         text not null references public.stocks (symbol),
  initial_price  numeric(12, 2) not null check (initial_price > 0),
  prev_close     numeric(12, 2) not null check (prev_close > 0),
  day_open       numeric(12, 2) not null,
  day_high       numeric(12, 2) not null,
  day_low        numeric(12, 2) not null,
  current_price  numeric(12, 2) not null check (current_price > 0),
  -- Volume PASAR SIMULASI hari berjalan (lembar). Tidak pernah memuat transaksi mahasiswa.
  current_volume bigint not null default 0 check (current_volume >= 0),
  last_tick_at   timestamptz,
  primary key (session_id, symbol)
) with (fillfactor = 70);

-- State rahasia engine. Seed RNG menentukan seluruh harga masa depan, jadi
-- sengaja ditaruh di skema yang tidak bisa dijangkau klien mana pun.
create table engine.session_state (
  session_id    uuid primary key references public.simulation_sessions (id) on delete cascade,
  rng_seed      text  not null default gen_random_uuid()::text,
  latent_prices jsonb not null default '{}'::jsonb
);

-- ------------------------------------------------------------- data pasar --
-- Satu baris per saham per tick: catatan integritas setiap perubahan harga.
create table public.price_ticks (
  session_id    uuid not null references public.simulation_sessions (id) on delete cascade,
  run_no        integer not null,
  seq           bigint not null,
  symbol        text not null,
  sim_time      timestamptz not null,
  server_time   timestamptz not null,
  open          numeric(12, 2) not null,
  high          numeric(12, 2) not null,
  low           numeric(12, 2) not null,
  price         numeric(12, 2) not null,
  market_volume bigint not null,
  primary key (session_id, run_no, seq, symbol)
);

create table public.market_candles (
  id            bigint generated always as identity primary key,
  session_id    uuid not null references public.simulation_sessions (id) on delete cascade,
  run_no        integer not null default 1,
  symbol        text not null,
  timeframe     text not null check (timeframe in ('1m', '5m', '15m', '1h', '1d')),
  "timestamp"   timestamptz not null,
  open          numeric(12, 2) not null,
  high          numeric(12, 2) not null,
  low           numeric(12, 2) not null,
  close         numeric(12, 2) not null,
  market_volume bigint not null default 0,
  unique (session_id, run_no, symbol, timeframe, "timestamp"),
  check (low <= least(open, close) and high >= greatest(open, close))
) with (fillfactor = 80);

-- -------------------------------------------------------------- portofolio --
create table public.portfolios (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references public.simulation_sessions (id) on delete cascade,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  cash_balance  numeric(20, 2) not null default 100000000 check (cash_balance >= 0),
  -- Bagian dari cash_balance yang ditahan untuk LIMIT BUY yang masih menunggu.
  reserved_cash numeric(20, 2) not null default 0,
  realized_pnl  numeric(20, 2) not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (session_id, student_id),
  check (reserved_cash >= 0 and reserved_cash <= cash_balance)
);
create index portfolios_student_idx on public.portfolios (student_id);

create table public.holdings (
  portfolio_id  uuid not null references public.portfolios (id) on delete cascade,
  symbol        text not null references public.stocks (symbol),
  lot_quantity  integer not null check (lot_quantity >= 0),
  -- Lot yang ditahan untuk LIMIT SELL yang masih menunggu.
  reserved_lots integer not null default 0,
  -- Modal termasuk biaya beli, sehingga selalu berlaku:
  --   ekuitas - modal awal = realized PnL + unrealized PnL
  total_cost    numeric(20, 2) not null default 0 check (total_cost >= 0),
  avg_buy_price numeric(14, 4) generated always as
    (case when lot_quantity > 0 then round(total_cost / (lot_quantity::numeric * 100), 4) else 0 end) stored,
  primary key (portfolio_id, symbol),
  check (reserved_lots >= 0 and reserved_lots <= lot_quantity)
);

create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  session_id        uuid not null references public.simulation_sessions (id) on delete cascade,
  portfolio_id      uuid not null references public.portfolios (id) on delete cascade,
  run_no            integer not null,
  client_order_id   uuid not null default gen_random_uuid(),
  symbol            text not null references public.stocks (symbol),
  side              public.order_side not null,
  type              public.order_type not null,
  price_target      numeric(12, 2),
  lot_quantity      integer not null check (lot_quantity > 0),
  filled_lots       integer not null default 0 check (filled_lots >= 0 and filled_lots <= lot_quantity),
  status            public.order_status not null default 'PENDING',
  status_reason     text,
  reserved_cash     numeric(20, 2) not null default 0,
  fee_amount        numeric(20, 2) not null default 0,
  realized_pnl      numeric(20, 2),
  executed_price    numeric(12, 2),
  executed_seq      bigint,
  executed_sim_time timestamptz,
  executed_at       timestamptz,
  created_at        timestamptz not null default clock_timestamp(),
  -- Idempotensi: kiriman ulang setelah koneksi putus tidak menjadi order ganda.
  unique (portfolio_id, client_order_id),
  check ((type = 'MARKET') = (price_target is null)),
  check (type not in ('STOP_LOSS', 'TAKE_PROFIT') or side = 'SELL'),
  check ((status = 'FILLED') = (executed_price is not null))
);
create index orders_pending_idx   on public.orders (session_id, symbol) where status = 'PENDING';
create index orders_session_idx   on public.orders (session_id, run_no, created_at desc);
create index orders_portfolio_idx on public.orders (portfolio_id, created_at desc);

-- ------------------------------------------------------------------- audit --
-- actor_id sengaja tanpa foreign key: jejak audit bertahan walau akun dihapus.
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  session_id   uuid not null references public.simulation_sessions (id),
  actor_id     uuid,
  actor_name   text not null,
  action       text not null,
  payload_json jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default clock_timestamp()
);
create index audit_logs_session_idx on public.audit_logs (session_id, id desc);

create function private.block_audit_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs bersifat append-only';
end $$;
create trigger audit_logs_append_only before update or delete or truncate on public.audit_logs
  for each statement execute function private.block_audit_mutation();

-- ------------------------------------------------------------- daftar saham --
-- Ticker BEI dengan harga awal PERKIRAAN. Pergerakannya buatan engine, bukan data bursa.
insert into public.stocks (symbol, name, sector, base_price, annual_volatility, avg_daily_volume) values
  ('BBCA', 'Bank Central Asia',             'Keuangan',            8500, 0.22,  90000000),
  ('BBRI', 'Bank Rakyat Indonesia',         'Keuangan',            4000, 0.30, 200000000),
  ('BMRI', 'Bank Mandiri',                  'Keuangan',            4900, 0.29, 120000000),
  ('BBNI', 'Bank Negara Indonesia',         'Keuangan',            4300, 0.30,  50000000),
  ('TLKM', 'Telkom Indonesia',              'Infrastruktur',       2900, 0.28, 110000000),
  ('JSMR', 'Jasa Marga',                    'Infrastruktur',       3700, 0.31,   8000000),
  ('PGAS', 'Perusahaan Gas Negara',         'Energi',              1700, 0.36,  60000000),
  ('ADRO', 'Alamtri Resources Indonesia',   'Energi',              1900, 0.42,  70000000),
  ('PTBA', 'Bukit Asam',                    'Energi',              2500, 0.35,  25000000),
  ('ANTM', 'Aneka Tambang',                 'Barang Baku',         3000, 0.48,  95000000),
  ('MDKA', 'Merdeka Copper Gold',           'Barang Baku',         2100, 0.52,  55000000),
  ('SMGR', 'Semen Indonesia',               'Barang Baku',         2600, 0.38,  15000000),
  ('ASII', 'Astra International',           'Perindustrian',       5200, 0.27,  45000000),
  ('ICBP', 'Indofood CBP Sukses Makmur',    'Konsumen Primer',    10000, 0.24,   7000000),
  ('INDF', 'Indofood Sukses Makmur',        'Konsumen Primer',     8000, 0.24,   8000000),
  ('UNVR', 'Unilever Indonesia',            'Konsumen Primer',     1800, 0.34,  30000000),
  ('CPIN', 'Charoen Pokphand Indonesia',    'Konsumen Primer',     4700, 0.32,  10000000),
  ('AMRT', 'Sumber Alfaria Trijaya',        'Konsumen Primer',     2300, 0.33,  35000000),
  ('KLBF', 'Kalbe Farma',                   'Kesehatan',           1400, 0.31,  40000000),
  ('GOTO', 'GoTo Gojek Tokopedia',          'Teknologi',             60, 0.55, 2500000000);
