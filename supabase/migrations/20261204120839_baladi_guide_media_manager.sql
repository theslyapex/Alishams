create table if not exists public.baladi_guide_media (
  slot_key text primary key check (slot_key ~ '^[a-z0-9_]{2,64}$'),
  storage_path text not null,
  public_url text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.baladi_guide_media enable row level security;
grant select on public.baladi_guide_media to anon;
grant select, insert, update, delete on public.baladi_guide_media to authenticated;
drop policy if exists "Public can read guide media" on public.baladi_guide_media;
create policy "Public can read guide media" on public.baladi_guide_media for select to anon, authenticated using (true);
drop policy if exists "Only studio owner manages guide media" on public.baladi_guide_media;
create policy "Only studio owner manages guide media" on public.baladi_guide_media for all to authenticated
using ((select auth.jwt()->>'email') = 'theslyapex@gmail.com')
with check ((select auth.jwt()->>'email') = 'theslyapex@gmail.com');
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('baladi-guide-media', 'baladi-guide-media', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 10485760, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
drop policy if exists "Public reads Baladi guide media" on storage.objects;
create policy "Public reads Baladi guide media" on storage.objects for select to anon, authenticated using (bucket_id = 'baladi-guide-media');
drop policy if exists "Studio owner uploads Baladi guide media" on storage.objects;
create policy "Studio owner uploads Baladi guide media" on storage.objects for insert to authenticated with check (bucket_id = 'baladi-guide-media' and (select auth.jwt()->>'email') = 'theslyapex@gmail.com');
drop policy if exists "Studio owner updates Baladi guide media" on storage.objects;
create policy "Studio owner updates Baladi guide media" on storage.objects for update to authenticated using (bucket_id = 'baladi-guide-media' and (select auth.jwt()->>'email') = 'theslyapex@gmail.com') with check (bucket_id = 'baladi-guide-media' and (select auth.jwt()->>'email') = 'theslyapex@gmail.com');
drop policy if exists "Studio owner deletes Baladi guide media" on storage.objects;
create policy "Studio owner deletes Baladi guide media" on storage.objects for delete to authenticated using (bucket_id = 'baladi-guide-media' and (select auth.jwt()->>'email') = 'theslyapex@gmail.com');
