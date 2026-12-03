create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'مکالمه جدید' check (char_length(title) <= 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 50000),
  created_at timestamptz not null default now()
);

create index if not exists ai_conversations_user_last_idx
  on public.ai_conversations(user_id, last_message_at desc);
create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages(conversation_id, created_at asc);
create index if not exists ai_messages_user_created_idx
  on public.ai_messages(user_id, created_at desc);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

drop policy if exists "ai_conversations_read_owner_or_admin" on public.ai_conversations;
create policy "ai_conversations_read_owner_or_admin"
on public.ai_conversations for select to authenticated
using (
  (select auth.uid()) = user_id
  or exists (select 1 from public.portfolio_admins pa where pa.user_id = (select auth.uid()))
);

drop policy if exists "ai_conversations_insert_owner" on public.ai_conversations;
create policy "ai_conversations_insert_owner"
on public.ai_conversations for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "ai_messages_read_owner_or_admin" on public.ai_messages;
create policy "ai_messages_read_owner_or_admin"
on public.ai_messages for select to authenticated
using (
  (select auth.uid()) = user_id
  or exists (select 1 from public.portfolio_admins pa where pa.user_id = (select auth.uid()))
);

drop policy if exists "ai_messages_insert_owner" on public.ai_messages;
create policy "ai_messages_insert_owner"
on public.ai_messages for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and exists (
    select 1 from public.ai_conversations c
    where c.id = conversation_id and c.user_id = (select auth.uid())
  )
);

revoke all on public.ai_conversations from anon;
revoke all on public.ai_messages from anon;
revoke update, delete on public.ai_conversations from authenticated;
revoke update, delete on public.ai_messages from authenticated;
grant select, insert on public.ai_conversations to authenticated;
grant select, insert on public.ai_messages to authenticated;
grant usage, select on sequence public.ai_messages_id_seq to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.touch_ai_conversation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.ai_conversations
  set updated_at = now(),
      last_message_at = new.created_at,
      title = case
        when title = 'مکالمه جدید' and new.role = 'user'
        then left(new.content, 72)
        else title
      end
  where id = new.conversation_id;
  return new;
end;
$$;

revoke all on function private.touch_ai_conversation() from public, anon, authenticated;
drop trigger if exists ai_messages_touch_conversation on public.ai_messages;
create trigger ai_messages_touch_conversation
after insert on public.ai_messages
for each row execute function private.touch_ai_conversation();
