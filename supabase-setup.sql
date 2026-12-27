create table if not exists public.pulselog_user_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.pulselog_user_data enable row level security;
revoke all on public.pulselog_user_data from anon, public;
grant select, insert, update on public.pulselog_user_data to authenticated;

drop policy if exists "Users can read their own PulseLog data"
  on public.pulselog_user_data;
create policy "Users can read their own PulseLog data"
  on public.pulselog_user_data
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own PulseLog data"
  on public.pulselog_user_data;
create policy "Users can insert their own PulseLog data"
  on public.pulselog_user_data
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own PulseLog data"
  on public.pulselog_user_data;
create policy "Users can update their own PulseLog data"
  on public.pulselog_user_data
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.set_pulselog_user_data_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_pulselog_user_data_updated_at
  on public.pulselog_user_data;
create trigger set_pulselog_user_data_updated_at
  before update on public.pulselog_user_data
  for each row execute function public.set_pulselog_user_data_updated_at();

create table if not exists public.pulselog_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  subscription jsonb not null,
  preferences jsonb not null default '{}'::jsonb,
  timezone text not null default 'UTC',
  last_sent jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.pulselog_push_subscriptions enable row level security;
revoke all on public.pulselog_push_subscriptions from anon, public, authenticated;
grant all on public.pulselog_push_subscriptions to service_role;
