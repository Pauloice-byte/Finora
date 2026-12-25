-- Finora push notifications + device alarm metadata.
-- Safe to run on the existing project; does not delete existing data.
create extension if not exists pgcrypto;

alter table public.alarms
  add column if not exists time_zone text not null default 'Africa/Luanda';

alter table public.shopping_lists
  add column if not exists completed_at timestamptz;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
do $$ begin
  create policy "push_subscriptions_owner_all" on public.push_subscriptions
    for all using (user_id = auth.uid()) with check (user_id = auth.uid());
exception when duplicate_object then null; end $$;

create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
create index if not exists alarms_enabled_idx on public.alarms(enabled, alarm_time) where enabled=true;

-- No anonymous/public access. The Edge Function uses the service-role key server-side.
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- Server-only notification queue for shared-task assignment, completion and comments.
create table if not exists public.push_notification_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  target_url text not null default '/',
  event_key text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts integer not null default 0,
  unique(user_id,event_key)
);
alter table public.push_notification_queue enable row level security;
revoke all on public.push_notification_queue from anon, authenticated;

create or replace function public.queue_shared_task_push()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor uuid := auth.uid();
begin
  if tg_op='INSERT' then
    if new.assigned_to is not null and new.assigned_to <> new.created_by then
      insert into public.push_notification_queue(user_id,title,body,target_url,event_key)
      values(new.assigned_to,'Nova tarefa atribuída',new.title,'/','task-assigned-'||new.id::text||'-'||new.assigned_to::text)
      on conflict(user_id,event_key) do nothing;
    end if;
    return new;
  end if;
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null and new.assigned_to <> actor then
    insert into public.push_notification_queue(user_id,title,body,target_url,event_key)
    values(new.assigned_to,'Tarefa atribuída a ti',new.title,'/','task-reassigned-'||new.id::text||'-'||new.assigned_to::text||'-'||extract(epoch from new.updated_at)::text)
    on conflict(user_id,event_key) do nothing;
  end if;
  if new.is_done is distinct from old.is_done then
    if new.created_by is not null and new.created_by <> actor then
      insert into public.push_notification_queue(user_id,title,body,target_url,event_key)
      values(new.created_by,case when new.is_done then 'Tarefa concluída' else 'Tarefa reaberta' end,new.title,'/','task-status-'||new.id::text||'-'||new.is_done::text||'-'||extract(epoch from new.updated_at)::text)
      on conflict(user_id,event_key) do nothing;
    elsif new.assigned_to is not null and new.assigned_to <> actor then
      insert into public.push_notification_queue(user_id,title,body,target_url,event_key)
      values(new.assigned_to,case when new.is_done then 'Tarefa concluída' else 'Tarefa reaberta' end,new.title,'/','task-status-'||new.id::text||'-'||new.is_done::text||'-'||extract(epoch from new.updated_at)::text)
      on conflict(user_id,event_key) do nothing;
    end if;
  end if;
  return new;
end; $$;

create or replace function public.queue_shared_comment_push()
returns trigger language plpgsql security definer set search_path=public as $$
declare recipient uuid; task_title text;
begin
  select title into task_title from public.shared_tasks where id=new.task_id;
  for recipient in select user_id from public.shared_group_members where group_id=new.group_id and user_id <> new.user_id loop
    insert into public.push_notification_queue(user_id,title,body,target_url,event_key)
    values(recipient,'Novo comentário numa tarefa',coalesce(task_title,'Tarefa')||': '||left(new.body,120),'/','task-comment-'||new.id::text||'-'||recipient::text)
    on conflict(user_id,event_key) do nothing;
  end loop;
  return new;
end; $$;

revoke all on function public.queue_shared_task_push() from public;
revoke all on function public.queue_shared_comment_push() from public;

drop trigger if exists shared_task_push_after_change on public.shared_tasks;
create trigger shared_task_push_after_change after insert or update on public.shared_tasks
for each row execute function public.queue_shared_task_push();
drop trigger if exists shared_comment_push_after_insert on public.shared_task_comments;
create trigger shared_comment_push_after_insert after insert on public.shared_task_comments
for each row execute function public.queue_shared_comment_push();
