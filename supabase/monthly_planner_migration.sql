-- FINORA monthly planner migration. Safe to run on the existing project.
-- Adds planner tables and ownership safeguards without dropping existing data.

-- Monthly planning workspace: planned expenses, life tasks, deadlines and carry-forward.
create table if not exists public.planner_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('expense','task')),
  title text not null check (char_length(title) between 1 and 120),
  category text,
  planned_amount numeric(16,2) not null default 0 check (planned_amount >= 0),
  actual_amount numeric(16,2) check (actual_amount is null or actual_amount > 0),
  due_date date,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'planned' check (status in ('planned','paid','completed','deferred','cancelled')),
  month_start date not null,
  carry_forward boolean not null default false,
  linked_transaction_id uuid references public.transactions(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (item_type <> 'expense' or planned_amount > 0),
  check (item_type <> 'task' or planned_amount = 0)
);

create table if not exists public.monthly_plan_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_start date not null,
  spending_limit numeric(16,2) check (spending_limit is null or spending_limit > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_start)
);

create index if not exists planner_items_user_month_idx on public.planner_items(user_id, month_start, due_date);
create index if not exists monthly_plan_settings_user_month_idx on public.monthly_plan_settings(user_id, month_start);

alter table public.planner_items enable row level security;
alter table public.monthly_plan_settings enable row level security;

drop policy if exists "planner_items_owner_all" on public.planner_items;
create policy "planner_items_owner_all" on public.planner_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "monthly_plan_settings_owner_all" on public.monthly_plan_settings;
create policy "monthly_plan_settings_owner_all" on public.monthly_plan_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.planner_items to authenticated;
grant select, insert, update, delete on public.monthly_plan_settings to authenticated;


-- A planner item may only link to a transaction owned by the same account.
create or replace function public.validate_planner_transaction_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.linked_transaction_id is not null and not exists (
    select 1 from public.transactions t
    where t.id = new.linked_transaction_id and t.user_id = new.user_id
  ) then
    raise exception 'linked_transaction_must_belong_to_user' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_planner_transaction_owner() from public;
drop trigger if exists planner_transaction_owner_check on public.planner_items;
create trigger planner_transaction_owner_check
before insert or update of linked_transaction_id, user_id on public.planner_items
for each row execute procedure public.validate_planner_transaction_owner();


-- If a linked transaction is deleted outside the planner, reopen its plan item.
create or replace function public.reopen_planner_item_before_transaction_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.planner_items
  set status = 'planned', actual_amount = null, linked_transaction_id = null, updated_at = now()
  where linked_transaction_id = old.id;
  return old;
end;
$$;

revoke all on function public.reopen_planner_item_before_transaction_delete() from public;
drop trigger if exists reopen_planner_item_before_transaction_delete on public.transactions;
create trigger reopen_planner_item_before_transaction_delete
before delete on public.transactions
for each row execute procedure public.reopen_planner_item_before_transaction_delete();

-- Recurrence setting for personal routine tasks. Existing tasks remain one-off.
alter table public.planner_items add column if not exists repeat_frequency text not null default 'once';
alter table public.planner_items drop constraint if exists planner_items_repeat_frequency_check;
alter table public.planner_items add constraint planner_items_repeat_frequency_check check (repeat_frequency in ('once','daily','weekly','monthly'));
