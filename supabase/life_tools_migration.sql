-- Finora Life Tools & Collaboration migration
-- Run once in Supabase SQL Editor while logged in as project owner.
create extension if not exists pgcrypto;

create table if not exists public.shopping_lists (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 name text not null default 'Compras', budget numeric(14,2) not null default 0 check (budget >= 0),
 currency text not null default 'AOA', is_active boolean not null default true,
 created_at timestamptz not null default now()
);
create unique index if not exists one_active_shopping_list_per_user on public.shopping_lists(user_id) where is_active=true;
create table if not exists public.shopping_items (
 id uuid primary key default gen_random_uuid(), list_id uuid not null references public.shopping_lists(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, name text not null,
 quantity numeric(10,2) not null default 1 check(quantity>0), estimated_price numeric(14,2) not null default 0 check(estimated_price>=0),
 is_purchased boolean not null default false, created_at timestamptz not null default now()
);
create table if not exists public.alarms (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 alarm_time time not null, label text not null, repeat_type text not null default 'once' check(repeat_type in ('once','daily','weekdays')),
 enabled boolean not null default true, last_triggered_at timestamptz, created_at timestamptz not null default now()
);

create table if not exists public.shared_groups (
 id uuid primary key default gen_random_uuid(), name text not null, invite_code text not null unique,
 created_by uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default now()
);
create table if not exists public.shared_group_members (
 group_id uuid not null references public.shared_groups(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, display_name text not null default 'Membro',
 role text not null default 'member' check(role in ('owner','member')), joined_at timestamptz not null default now(),
 primary key(group_id,user_id)
);
create table if not exists public.shared_tasks (
 id uuid primary key default gen_random_uuid(), group_id uuid not null references public.shared_groups(id) on delete cascade,
 title text not null, assigned_to uuid references auth.users(id) on delete set null,
 due_date date, is_done boolean not null default false, created_by uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.shared_task_comments (
 id uuid primary key default gen_random_uuid(), task_id uuid not null references public.shared_tasks(id) on delete cascade,
 group_id uuid not null references public.shared_groups(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, display_name text not null default 'Membro',
 body text not null check(length(body)>0), created_at timestamptz not null default now()
);

alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
alter table public.alarms enable row level security;
alter table public.shared_groups enable row level security;
alter table public.shared_group_members enable row level security;
alter table public.shared_tasks enable row level security;
alter table public.shared_task_comments enable row level security;

create or replace function public.is_shared_group_member(target_group uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.shared_group_members where group_id=target_group and user_id=auth.uid());
$$;
create or replace function public.is_shared_group_creator(target_group uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.shared_groups where id=target_group and created_by=auth.uid());
$$;
revoke all on function public.is_shared_group_member(uuid) from public;
revoke all on function public.is_shared_group_creator(uuid) from public;
grant execute on function public.is_shared_group_member(uuid) to authenticated;
grant execute on function public.is_shared_group_creator(uuid) to authenticated;

do $$ begin
 create policy "shopping_lists_owner_all" on public.shopping_lists for all using(user_id=auth.uid()) with check(user_id=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shopping_items_owner_all" on public.shopping_items for all using(user_id=auth.uid() and exists(select 1 from public.shopping_lists l where l.id=list_id and l.user_id=auth.uid())) with check(user_id=auth.uid() and exists(select 1 from public.shopping_lists l where l.id=list_id and l.user_id=auth.uid()));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "alarms_owner_all" on public.alarms for all using(user_id=auth.uid()) with check(user_id=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_groups_member_read" on public.shared_groups for select using(public.is_shared_group_member(id) or created_by=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_groups_creator_insert" on public.shared_groups for insert with check(created_by=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_groups_owner_update" on public.shared_groups for update using(created_by=auth.uid()) with check(created_by=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_groups_owner_delete" on public.shared_groups for delete using(created_by=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_members_member_read" on public.shared_group_members for select using(public.is_shared_group_member(group_id));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_members_creator_add_self" on public.shared_group_members for insert with check(user_id=auth.uid() and public.is_shared_group_creator(group_id));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_tasks_member_read" on public.shared_tasks for select using(public.is_shared_group_member(group_id));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_tasks_member_insert" on public.shared_tasks for insert with check(created_by=auth.uid() and public.is_shared_group_member(group_id) and (assigned_to is null or exists(select 1 from public.shared_group_members a where a.group_id=public.shared_tasks.group_id and a.user_id=assigned_to)));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_tasks_member_update" on public.shared_tasks for update using(public.is_shared_group_member(group_id)) with check(public.is_shared_group_member(group_id) and (assigned_to is null or exists(select 1 from public.shared_group_members a where a.group_id=public.shared_tasks.group_id and a.user_id=assigned_to)));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_tasks_creator_delete" on public.shared_tasks for delete using(created_by=auth.uid());
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_comments_member_read" on public.shared_task_comments for select using(public.is_shared_group_member(group_id));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_comments_member_insert" on public.shared_task_comments for insert with check(user_id=auth.uid() and public.is_shared_group_member(group_id) and exists(select 1 from public.shared_tasks t where t.id=public.shared_task_comments.task_id and t.group_id=public.shared_task_comments.group_id));
exception when duplicate_object then null; end $$;
do $$ begin
 create policy "shared_comments_author_delete" on public.shared_task_comments for delete using(user_id=auth.uid());
exception when duplicate_object then null; end $$;

create or replace function public.join_shared_group(invite_code_input text)
returns uuid language plpgsql security definer set search_path=public as $$
declare target_group uuid; member_name text;
begin
 if auth.uid() is null then raise exception 'É necessário iniciar sessão.'; end if;
 select id into target_group from public.shared_groups where invite_code=upper(trim(invite_code_input));
 if target_group is null then raise exception 'Código de convite inválido.'; end if;
 select coalesce(nullif(raw_user_meta_data->>'display_name',''),split_part(email,'@',1),'Membro') into member_name from auth.users where id=auth.uid();
 insert into public.shared_group_members(group_id,user_id,display_name) values(target_group,auth.uid(),member_name) on conflict(group_id,user_id) do nothing;
 return target_group;
end; $$;
revoke all on function public.join_shared_group(text) from public;
grant execute on function public.join_shared_group(text) to authenticated;

-- Helpful indexes for common screens
create index if not exists shopping_items_list_idx on public.shopping_items(list_id,created_at);
create index if not exists alarms_user_time_idx on public.alarms(user_id,alarm_time);
create index if not exists shared_tasks_group_idx on public.shared_tasks(group_id,created_at desc);
create index if not exists shared_comments_task_idx on public.shared_task_comments(task_id,created_at);

-- Enable live updates for collaborative spaces (if the project uses Supabase Realtime).
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  begin alter publication supabase_realtime add table public.shared_tasks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.shared_task_comments; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.shared_group_members; exception when duplicate_object then null; end;
 end if;
end $$;
