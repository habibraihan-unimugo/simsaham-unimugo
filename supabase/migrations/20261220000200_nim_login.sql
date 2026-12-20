-- ============================================================================
-- Login mahasiswa dengan NIM, dan notifikasi order untuk engine di Cloudflare.
--
-- NIM tidak memakai kata sandi. Siapa pun yang mengetahui NIM seorang mahasiswa bisa
-- masuk sebagai mahasiswa itu; ini pilihan yang disengaja untuk keperluan kelas.
-- ============================================================================

-- ------------------------------------------------------------ daftar mahasiswa --
create table public.class_roster (
  class_id   uuid not null references public.classes (id) on delete cascade,
  nim        text not null check (nim ~ '^[0-9A-Z][0-9A-Z.-]{2,29}$'),
  full_name  text not null check (char_length(full_name) between 1 and 120),
  created_at timestamptz not null default now(),
  primary key (class_id, nim)
);
create index class_roster_nim_idx on public.class_roster (nim);
alter table public.class_roster enable row level security;
create policy class_roster_read on public.class_roster for select to authenticated
  using (private.owns_class((select auth.uid()), class_id));
revoke all on public.class_roster from anon, authenticated;
grant select on public.class_roster to authenticated;

-- Supabase Auth mewajibkan email. Domain .invalid tidak pernah ada, jadi tidak ada orang
-- yang bisa menerima surel (misalnya atur ulang kata sandi) untuk akun NIM.
create function private.nim_email(p_nim text) returns text
language sql immutable set search_path = '' as $$
  select lower(p_nim) || '@nim.simsaham.invalid'
$$;

-- Akun NIM yang baru dibuat langsung menjadi anggota semua kelas yang mendaftarkannya.
create function private.join_roster_classes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.class_members (class_id, student_id)
  select r.class_id, new.id from public.class_roster r where private.nim_email(r.nim) = new.email
  on conflict do nothing;
  return null;
end $$;
create trigger profiles_join_roster after insert on public.profiles
  for each row execute function private.join_roster_classes();

-- p_students: [{"nim": "2401001", "name": "Siti Rahma"}, ...]. Menambah atau memperbarui nama.
create function public.add_students(p_class_id uuid, p_students jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_count integer := 0;
begin
  if not private.owns_class(auth.uid(), p_class_id) then
    raise exception 'Hanya dosen pemilik kelas yang dapat mengubah daftar mahasiswa' using errcode = '42501'; end if;
  if jsonb_typeof(p_students) is distinct from 'array' or jsonb_array_length(p_students) not between 1 and 500 then
    raise exception 'Kirim 1 sampai 500 mahasiswa sekaligus' using errcode = '22023'; end if;

  for r in select upper(trim(x ->> 'nim')) as nim, trim(x ->> 'name') as name from jsonb_array_elements(p_students) x loop
    if r.nim is null or r.nim !~ '^[0-9A-Z][0-9A-Z.-]{2,29}$' then
      raise exception 'NIM tidak valid: %', coalesce(r.nim, '(kosong)') using errcode = '22023'; end if;
    if r.name is null or char_length(r.name) not between 1 and 120 then
      raise exception 'Nama untuk NIM % wajib diisi, maksimal 120 huruf', r.nim using errcode = '22023'; end if;
    insert into public.class_roster (class_id, nim, full_name) values (p_class_id, r.nim, r.name)
    on conflict (class_id, nim) do update set full_name = excluded.full_name;
    v_count := v_count + 1;
  end loop;

  -- Yang akunnya sudah ada (pernah masuk lewat kelas lain) langsung bergabung.
  insert into public.class_members (class_id, student_id)
  select p_class_id, p.id from public.class_roster c join public.profiles p on p.email = private.nim_email(c.nim)
   where c.class_id = p_class_id
  on conflict do nothing;
  update public.profiles p set full_name = c.full_name
    from public.class_roster c
   where c.class_id = p_class_id and p.email = private.nim_email(c.nim) and p.full_name <> c.full_name
     and c.nim in (select upper(trim(x ->> 'nim')) from jsonb_array_elements(p_students) x);
  return v_count;
end $$;

-- Mencabut akses. Portofolio yang sudah punya order tetap disimpan sebagai riwayat.
create function public.remove_student(p_class_id uuid, p_nim text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_student uuid;
begin
  if not private.owns_class(auth.uid(), p_class_id) then
    raise exception 'Hanya dosen pemilik kelas yang dapat mengubah daftar mahasiswa' using errcode = '42501'; end if;
  delete from public.class_roster where class_id = p_class_id and nim = p_nim;
  if not found then raise exception 'NIM % tidak ada di kelas ini', p_nim using errcode = 'P0002'; end if;
  select id into v_student from public.profiles where email = private.nim_email(p_nim);
  delete from public.class_members where class_id = p_class_id and student_id = v_student;
  delete from public.portfolios p using public.simulation_sessions s
   where s.id = p.session_id and s.class_id = p_class_id and p.student_id = v_student
     and not exists (select 1 from public.orders o where o.portfolio_id = p.id);
end $$;

revoke execute on function public.add_students(uuid, jsonb), public.remove_student(uuid, text) from public, anon;
grant execute on function public.add_students(uuid, jsonb), public.remove_student(uuid, text) to authenticated;

-- Dipakai Worker saat login: NULL bila NIM tidak terdaftar di kelas mana pun.
create function public.engine_nim_lookup(p_nim text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('email', private.nim_email(r.nim), 'name', r.full_name,
                            'userId', (select p.id from public.profiles p where p.email = private.nim_email(r.nim)))
    from public.class_roster r where r.nim = upper(trim(p_nim)) order by r.created_at desc limit 1
$$;

-- --------------------------------------------------------- notifikasi order --
-- Engine di Cloudflare tidak bisa memakai LISTEN. Perubahan order ditampung di sini, lalu
-- diambil bersama hasil tick berikutnya, sehingga tidak perlu permintaan tambahan.
create table engine.order_events (
  id         bigint generated always as identity primary key,
  session_id uuid not null references public.simulation_sessions (id) on delete cascade,
  payload    jsonb not null
);
create index order_events_session_idx on engine.order_events (session_id, id);
alter table engine.order_events enable row level security;  -- tanpa policy

create or replace function private.notify_order_final() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_payload jsonb;
begin
  select * into o from public.orders where id = new.id;
  if found and o.status = new.status then
    select private.order_json(o) || jsonb_build_object('studentId', p.student_id, 'studentName', pr.full_name) into v_payload
      from public.portfolios p join public.profiles pr on pr.id = p.student_id where p.id = o.portfolio_id;
    perform pg_notify('simsaham_order', v_payload::text);
    insert into engine.order_events (session_id, payload) values (o.session_id, v_payload);
  end if;
  return null;
end $$;

create function private.take_order_events(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  set constraints all immediate;  -- jalankan trigger tertunda milik order yang baru saja dieksekusi
  with d as (delete from engine.order_events where session_id = p_session returning id, payload)
  select coalesce(jsonb_agg(payload order by id), '[]'::jsonb) into v from d;
  return v;
end $$;

create or replace function public.engine_commit_tick(
  p_session uuid, p_run_no integer, p_seq bigint, p_bucket timestamptz, p_new_sim_time timestamptz,
  p_ticks jsonb, p_latent jsonb, p_step_actor uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  v := engine.commit_tick(p_session, p_run_no, p_seq, p_bucket, p_new_sim_time, p_ticks, p_latent, p_step_actor);
  return v || jsonb_build_object('orders', private.take_order_events(p_session));
end $$;

-- Tipe hasilnya berubah (dari void ke daftar order), jadi dibuat ulang.
drop function public.engine_control(uuid, uuid, text, integer, boolean);
create function public.engine_control(
  p_session uuid, p_actor uuid, p_action text, p_speed integer default null, p_clear_history boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform engine.control(p_session, p_actor, p_action, p_speed, p_clear_history);
  return private.take_order_events(p_session);
end $$;

revoke execute on function public.engine_nim_lookup(text), public.engine_control(uuid, uuid, text, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.engine_nim_lookup(text), public.engine_control(uuid, uuid, text, integer, boolean)
  to service_role;
