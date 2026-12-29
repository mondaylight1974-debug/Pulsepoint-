-- Mr Light X: AI-assisted lead automation pipeline
-- Internal automation runs automatically; external messages remain pending approval.
create table if not exists public.automation_leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 1 and 160),
  email text,
  phone text,
  business_name text,
  source text not null default 'manual',
  interest text,
  message text,
  consent_to_contact boolean not null default false,
  stage text not null default 'new'
    check (stage in ('new','qualified','not_fit','draft_ready','contacted','converted','archived')),
  qualification_score integer check (qualification_score between 0 and 100),
  ai_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email is not null or phone is not null)
);

create table if not exists public.automation_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid not null references public.automation_leads(id) on delete cascade,
  action_type text not null check (action_type in ('welcome_message','follow_up','booking_invitation')),
  channel text not null default 'manual',
  message text not null check (char_length(message) between 1 and 5000),
  status text not null default 'awaiting_approval'
    check (status in ('awaiting_approval','approved','sent','rejected','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  lead_id uuid references public.automation_leads(id) on delete cascade,
  event_type text not null,
  summary text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists automation_leads_user_created_idx on public.automation_leads(user_id, created_at desc);
create index if not exists automation_actions_user_status_idx on public.automation_actions(user_id, status, created_at desc);
create index if not exists automation_events_user_created_idx on public.automation_events(user_id, created_at desc);

alter table public.automation_leads enable row level security;
alter table public.automation_actions enable row level security;
alter table public.automation_events enable row level security;

create policy "Users manage their own automation leads" on public.automation_leads
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users read and manage their own automation actions" on public.automation_actions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users read their own automation events" on public.automation_events
  for select to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.automation_leads, public.automation_actions to authenticated;
grant select on public.automation_events to authenticated;

grant select, insert, update, delete on public.automation_leads, public.automation_actions, public.automation_events to service_role;
