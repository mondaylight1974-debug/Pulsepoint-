-- Mr Light X: structured Gemini actions, approval queue and scheduled social posts.
create table if not exists public.assistant_action_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 action_type text not null check (action_type in ('check_messages','create_post','schedule_post','draft_reply','get_analytics','find_businesses','find_jobs','prepare_application')),
 payload jsonb not null default '{}'::jsonb,
 status text not null default 'awaiting_approval' check (status in ('awaiting_approval','approved','rejected','executed','failed')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 executed_at timestamptz,
 error text
);
create index if not exists assistant_action_requests_user_status_idx on public.assistant_action_requests(user_id,status,created_at desc);
alter table public.assistant_action_requests enable row level security;
drop policy if exists "Users read own assistant action requests" on public.assistant_action_requests;
create policy "Users read own assistant action requests" on public.assistant_action_requests for select to authenticated using ((select auth.uid())=user_id);
grant select on public.assistant_action_requests to authenticated;
grant select,insert,update,delete on public.assistant_action_requests to service_role;

create table if not exists public.scheduled_social_posts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 approval_id uuid not null references public.assistant_action_requests(id) on delete restrict,
 platforms text[] not null check (cardinality(platforms)>0),
 content text not null check (char_length(content) between 1 and 5000),
 media_url text,
 scheduled_for timestamptz not null,
 status text not null default 'queued' check (status in ('queued','processing','published','partial','failed','cancelled')),
 results jsonb not null default '{}'::jsonb,
 attempts integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists scheduled_social_posts_due_idx on public.scheduled_social_posts(status,scheduled_for);
create index if not exists scheduled_social_posts_user_idx on public.scheduled_social_posts(user_id,created_at desc);
alter table public.scheduled_social_posts enable row level security;
drop policy if exists "Users read own scheduled social posts" on public.scheduled_social_posts;
create policy "Users read own scheduled social posts" on public.scheduled_social_posts for select to authenticated using ((select auth.uid())=user_id);
grant select on public.scheduled_social_posts to authenticated;
grant select,insert,update,delete on public.scheduled_social_posts to service_role;
