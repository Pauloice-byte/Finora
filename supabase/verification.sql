-- FINORA verification checks. Run in Supabase SQL Editor.
-- These queries inspect schema/security and aggregate row counts only.

-- 1) Confirm RLS is enabled on all personal-data tables.
select c.relname as table_name, c.relrowsecurity as rls_enabled
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('profiles','transactions','budgets','savings_goals','notes','calendar_events','planner_items','monthly_plan_settings')
order by c.relname;

-- 2) Confirm owner policies exist.
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('profiles','transactions','budgets','savings_goals','notes','calendar_events','planner_items','monthly_plan_settings')
order by tablename, policyname;

-- 3) Aggregate record counts only; no names, emails, amounts or note contents.
select 'profiles' as table_name, count(*) as record_count from public.profiles
union all select 'transactions', count(*) from public.transactions
union all select 'budgets', count(*) from public.budgets
union all select 'savings_goals', count(*) from public.savings_goals
union all select 'notes', count(*) from public.notes
union all select 'calendar_events', count(*) from public.calendar_events
union all select 'planner_items', count(*) from public.planner_items
union all select 'monthly_plan_settings', count(*) from public.monthly_plan_settings
order by table_name;

-- 4) Confirm the recurring-task field and allowed values exist.
select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'planner_items' and column_name = 'repeat_frequency';

-- Finora daily-life tools
select table_name
from information_schema.tables
where table_schema='public'
  and table_name in ('shopping_lists','shopping_items','alarms','shared_groups','shared_group_members','shared_tasks','shared_task_comments')
order by table_name;

select table_name, column_name
from information_schema.columns
where table_schema='public'
  and table_name in ('shopping_lists','shopping_items','alarms','shared_groups','shared_group_members','shared_tasks','shared_task_comments')
order by table_name, ordinal_position;
