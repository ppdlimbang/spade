-- SPaDe tables and access policies for Supabase.
create extension if not exists pgcrypto;

create table if not exists public.activities (
  id text primary key default gen_random_uuid()::text,
  tajuk text not null check (char_length(tajuk) between 1 and 200),
  sektor text not null,
  tempat text not null check (char_length(tempat) between 1 and 200),
  mula text not null,
  tamat text not null,
  tarikh text not null,
  sasaran text not null default '',
  penerangan text not null check (char_length(penerangan) between 1 and 5000),
  dapatan text not null default '',
  tindansusul text not null default '',
  pic text not null default '',
  likes integer not null default 0 check (likes >= 0),
  media jsonb not null default '[]'::jsonb,
  documents jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) <= 100),
  text text not null check (char_length(text) between 1 and 2000),
  rating integer not null check (rating between 1 and 5),
  tarikh text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'admin'
);

alter table public.activities enable row level security;
alter table public.feedback enable row level security;
alter table public.staff enable row level security;

drop policy if exists activities_public_read on public.activities;
create policy activities_public_read on public.activities for select to anon, authenticated using (true);
drop policy if exists activities_public_insert on public.activities;
create policy activities_public_insert on public.activities for insert to anon, authenticated
  with check (likes = 0 and pic = '' and media = '[]'::jsonb and documents = '[]'::jsonb);
drop policy if exists activities_staff_insert on public.activities;
create policy activities_staff_insert on public.activities for insert to authenticated
  with check (exists (select 1 from public.staff where user_id = auth.uid()));
drop policy if exists activities_staff_update on public.activities;
drop policy if exists activities_authenticated_update on public.activities;
create policy activities_authenticated_update on public.activities for update to authenticated
  using (auth.uid() is not null)
  with check (auth.uid() is not null);
drop policy if exists activities_staff_delete on public.activities;
create policy activities_staff_delete on public.activities for delete to authenticated
  using (exists (select 1 from public.staff where user_id = auth.uid()));
drop policy if exists activities_public_attach_media on public.activities;
create policy activities_public_attach_media on public.activities for update to anon
  using (created_at > now() - interval '30 minutes' and pic = '' and media = '[]'::jsonb and documents = '[]'::jsonb)
  with check (created_at > now() - interval '30 minutes');

drop policy if exists feedback_public_read on public.feedback;
create policy feedback_public_read on public.feedback for select to anon, authenticated using (true);
drop policy if exists feedback_public_insert on public.feedback;
create policy feedback_public_insert on public.feedback for insert to anon, authenticated with check (true);
drop policy if exists feedback_staff_update on public.feedback;
create policy feedback_staff_update on public.feedback for update to authenticated
  using (exists (select 1 from public.staff where user_id = auth.uid()));
drop policy if exists feedback_staff_delete on public.feedback;
create policy feedback_staff_delete on public.feedback for delete to authenticated
  using (exists (select 1 from public.staff where user_id = auth.uid()));
drop policy if exists staff_own_read on public.staff;
create policy staff_own_read on public.staff for select to authenticated using (user_id = auth.uid());

grant select on public.activities, public.feedback to anon, authenticated;
grant insert (tajuk, sektor, tempat, mula, tamat, tarikh, sasaran, penerangan, dapatan, tindansusul) on public.activities to anon, authenticated;
grant update (pic, media, documents) on public.activities to anon;
grant insert on public.activities to authenticated;
revoke update on public.activities from authenticated;
grant update (tajuk, sektor, tempat, mula, tamat, tarikh, sasaran, penerangan, dapatan, tindansusul, updated_at, pic, media) on public.activities to authenticated;
grant delete on public.activities to authenticated;
grant insert on public.feedback to anon, authenticated;
grant select on public.staff to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('spade-media', 'spade-media', true, 20971520, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = true, file_size_limit = 20971520,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists spade_media_public_upload on storage.objects;
create policy spade_media_public_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'spade-media');
drop policy if exists spade_media_public_read on storage.objects;
create policy spade_media_public_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'spade-media');
drop policy if exists spade_media_staff_delete on storage.objects;
drop policy if exists spade_media_authenticated_delete on storage.objects;
create policy spade_media_authenticated_delete on storage.objects for delete to authenticated
  using (bucket_id = 'spade-media' and auth.uid() is not null);
