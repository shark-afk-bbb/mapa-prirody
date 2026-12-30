-- Mapa přírody: úložiště pro synchronizaci karet, bodů, zápisků a vlastních fotek.
-- Dá se spustit i opakovaně, nic nesmaže.
-- Vlož celý tento text v Supabase do SQL Editoru a klikni na Run.

create table if not exists public.items (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Každý vidí a mění jen svoje vlastní záznamy.
alter table public.items enable row level security;
grant select, insert, update, delete on public.items to authenticated;   -- jen přihlášení uživatelé

drop policy if exists "vlastni zaznamy - cteni" on public.items;
drop policy if exists "vlastni zaznamy - zapis" on public.items;
drop policy if exists "vlastni zaznamy - uprava" on public.items;
drop policy if exists "vlastni zaznamy - mazani" on public.items;

create policy "vlastni zaznamy - cteni"  on public.items for select using (auth.uid() = user_id);
create policy "vlastni zaznamy - zapis"  on public.items for insert with check (auth.uid() = user_id);
create policy "vlastni zaznamy - uprava" on public.items for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "vlastni zaznamy - mazani" on public.items for delete using (auth.uid() = user_id);

-- Vlastní fotky: soukromé úložiště, každý má svou složku pojmenovanou podle svého id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotky', 'fotky', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "vlastni fotky - cteni" on storage.objects;
drop policy if exists "vlastni fotky - zapis" on storage.objects;
drop policy if exists "vlastni fotky - uprava" on storage.objects;
drop policy if exists "vlastni fotky - mazani" on storage.objects;

create policy "vlastni fotky - cteni"  on storage.objects for select to authenticated using (bucket_id = 'fotky' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "vlastni fotky - zapis"  on storage.objects for insert to authenticated with check (bucket_id = 'fotky' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "vlastni fotky - uprava" on storage.objects for update to authenticated using (bucket_id = 'fotky' and (storage.foldername(name))[1] = auth.uid()::text) with check (bucket_id = 'fotky' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "vlastni fotky - mazani" on storage.objects for delete to authenticated using (bucket_id = 'fotky' and (storage.foldername(name))[1] = auth.uid()::text);
