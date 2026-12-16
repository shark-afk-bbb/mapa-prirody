-- Mapa přírody: tabulka pro synchronizaci bodů a zápisků.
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

drop policy if exists "vlastni zaznamy - cteni" on public.items;
drop policy if exists "vlastni zaznamy - zapis" on public.items;
drop policy if exists "vlastni zaznamy - uprava" on public.items;
drop policy if exists "vlastni zaznamy - mazani" on public.items;

create policy "vlastni zaznamy - cteni"  on public.items for select using (auth.uid() = user_id);
create policy "vlastni zaznamy - zapis"  on public.items for insert with check (auth.uid() = user_id);
create policy "vlastni zaznamy - uprava" on public.items for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "vlastni zaznamy - mazani" on public.items for delete using (auth.uid() = user_id);
