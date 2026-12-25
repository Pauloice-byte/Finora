-- FINORA — initial Supabase schema
-- Run in Supabase SQL Editor. Review before production deployment.
-- This schema keeps personal financial records private and exposes only aggregate
-- product-usage counts to verified administrators.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  preferred_currency text not null default 'AOA' check (preferred_currency in ('AOA','USD','EUR')),
  preferred_language text not null default 'pt' check (preferred_language in ('pt','en')),
  advice_frequency text not null default 'weekly' check (advice_frequency in ('daily','weekly','monthly','quarterly','off')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null,
  transaction_type text not null check (transaction_type in ('income','expense')),
  amount numeric(16,2) not null check (amount > 0),
  currency text not null default 'AOA' check (currency in ('AOA','USD','EUR')),
  transaction_date date not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  monthly_limit numeric(16,2) not null check (monthly_limit > 0),
  currency text not null default 'AOA' check (currency in ('AOA','USD','EUR')),
  month_start date not null,
  created_at timestamptz not null default now(),
  unique(user_id, category, month_start)
);

create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  target_amount numeric(16,2) not null check (target_amount > 0),
  current_amount numeric(16,2) not null default 0 check (current_amount >= 0),
  currency text not null default 'AOA' check (currency in ('AOA','USD','EUR')),
  target_date date,
  created_at timestamptz not null default now(),
  check (current_amount <= target_amount)
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) <= 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  event_date date not null,
  event_time time,
  details text,
  created_at timestamptz not null default now()
);

-- Minimal telemetry: feature names and timestamps only. Never send amounts,
-- transaction descriptions, note contents, names or email addresses here.
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  feature text not null check (feature in ('dashboard','transactions','budgets','goals','calendar','notes','insights','learning')),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','support')),
  created_at timestamptz not null default now()
);

create index if not exists transactions_user_date_idx on public.transactions(user_id, transaction_date desc);
create index if not exists budgets_user_month_idx on public.budgets(user_id, month_start);
create index if not exists goals_user_idx on public.savings_goals(user_id);
create index if not exists notes_user_updated_idx on public.notes(user_id, updated_at desc);
create index if not exists events_user_date_idx on public.calendar_events(user_id, event_date);
create index if not exists usage_events_created_idx on public.usage_events(created_at desc);

-- Create a profile automatically for every new Auth user.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Role checks are performed in the database, never by trusting frontend flags.
create or replace function public.is_finora_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_roles ar
    where ar.user_id = (select auth.uid()) and ar.role = 'admin'
  );
$$;

revoke all on function public.is_finora_admin() from public;
grant execute on function public.is_finora_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.savings_goals enable row level security;
alter table public.notes enable row level security;
alter table public.calendar_events enable row level security;
alter table public.usage_events enable row level security;
alter table public.admin_roles enable row level security;

-- Profiles: each user can read/update only their own profile. Role table is separate.
drop policy if exists "profile_select_own" on public.profiles;
create policy "profile_select_own" on public.profiles for select to authenticated using (id = (select auth.uid()));
drop policy if exists "profile_update_own" on public.profiles;
create policy "profile_update_own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Private records: owner-only CRUD.
do $$
declare t text;
begin
  foreach t in array array['transactions','budgets','savings_goals','notes','calendar_events'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_owner_all', t);
  end loop;
end $$;

-- Usage events: a user may insert their own feature event; nobody can list raw events.
drop policy if exists "usage_insert_own" on public.usage_events;
create policy "usage_insert_own" on public.usage_events for insert to authenticated with check (user_id = (select auth.uid()));

-- Admin role membership can be checked but never edited from the client.
drop policy if exists "admin_role_read_self" on public.admin_roles;
create policy "admin_role_read_self" on public.admin_roles for select to authenticated using (user_id = (select auth.uid()));

-- Admin-only aggregate report. It intentionally excludes all financial values and PII.
create or replace function public.finora_admin_overview()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare result json;
begin
  if not public.is_finora_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  select json_build_object(
    'registered_accounts', (select count(*) from public.profiles),
    'active_accounts_30d', (select count(distinct user_id) from public.usage_events where created_at >= now() - interval '30 days' and user_id is not null),
    'feature_activity_30d', (select count(*) from public.usage_events where created_at >= now() - interval '30 days'),
    'transactions_created_30d', (select count(*) from public.transactions where created_at >= now() - interval '30 days'),
    'budgets_created', (select count(*) from public.budgets),
    'goals_created', (select count(*) from public.savings_goals)
  ) into result;
  return result;
end;
$$;

revoke all on function public.finora_admin_overview() from public;
grant execute on function public.finora_admin_overview() to authenticated;

-- Restrict table access to authenticated users; RLS policies enforce row ownership.
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.budgets to authenticated;
grant select, insert, update, delete on public.savings_goals to authenticated;
grant select, insert, update, delete on public.notes to authenticated;
grant select, insert, update, delete on public.calendar_events to authenticated;
grant insert on public.usage_events to authenticated;
grant select on public.admin_roles to authenticated;

-- IMPORTANT: Promote the first administrator manually after signup using the
-- Supabase SQL Editor, replacing the email with your actual admin email:
-- insert into public.admin_roles (user_id, role)
-- select id, 'admin' from auth.users where email = 'YOUR_ADMIN_EMAIL';
-- Do not expose the service_role key or allow users to self-assign admin roles.
