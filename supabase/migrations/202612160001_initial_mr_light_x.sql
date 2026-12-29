-- Mr Light X initial schema
-- Apply only to a dedicated Mr Light X Supabase project.
-- All user-owned tables use RLS; no service-role key is used by the browser.

create extension if not exists pgcrypto;

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  instructions text not null check (char_length(instructions) between 1 and 5000),
  category text not null default 'general',
  status text not null default 'queued'
    check (status in ('queued','in_progress','completed','failed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  action_type text not null,
  summary text not null check (char_length(summary) between 1 and 500),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','expired','cancelled')),
  expires_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.permission_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope text not null,
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > starts_at)
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_type text not null,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  business_name text not null,
  website text,
  country text,
  source_url text,
  notes text,
  stage text not null default 'research'
    check (stage in ('research','qualified','contact_drafted','contacted','replied','handover','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.job_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role_title text not null,
  company_name text,
  location text,
  source_url text,
  requirements text,
  fit_notes text,
  application_status text not null default 'saved'
    check (application_status in ('saved','reviewing','draft_ready','approved_to_apply','submitted','rejected','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.email_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  recipient text,
  subject text not null,
  body text not null,
  draft_type text not null default 'reply',
  status text not null default 'draft'
    check (status in ('draft','awaiting_approval','approved','sent','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.social_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null,
  caption text not null,
  media_url text,
  scheduled_for timestamptz,
  status text not null default 'draft'
    check (status in ('draft','awaiting_approval','approved','published','rejected')),
  created_at timestamptz not null default now()
);

create index if not exists tasks_user_created_idx on public.tasks(user_id, created_at desc);
create index if not exists approvals_user_status_idx on public.approvals(user_id, status, created_at desc);
create index if not exists activity_logs_user_created_idx on public.activity_logs(user_id, created_at desc);
create index if not exists prospects_user_stage_idx on public.prospects(user_id, stage);
create index if not exists jobs_user_created_idx on public.job_opportunities(user_id, created_at desc);

alter table public.tasks enable row level security;
alter table public.approvals enable row level security;
alter table public.permission_grants enable row level security;
alter table public.activity_logs enable row level security;
alter table public.prospects enable row level security;
alter table public.job_opportunities enable row level security;
alter table public.email_drafts enable row level security;
alter table public.social_drafts enable row level security;

create policy "Users can read their own tasks" on public.tasks for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own tasks" on public.tasks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their own tasks" on public.tasks for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users can read their own approvals" on public.approvals for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can request their own approvals" on public.approvals for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Users can read their own permission grants" on public.permission_grants for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can read their own activity" on public.activity_logs for select to authenticated using ((select auth.uid()) = user_id);

create policy "Users can read their own prospects" on public.prospects for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add their own prospects" on public.prospects for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their own prospects" on public.prospects for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users can read their own job opportunities" on public.job_opportunities for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add their own job opportunities" on public.job_opportunities for insert to authenticated with check ((select auth.uid()) = user_id);

create policy "Users can read their own email drafts" on public.email_drafts for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own email drafts" on public.email_drafts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can edit their own email drafts" on public.email_drafts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Users can read their own social drafts" on public.social_drafts for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their own social drafts" on public.social_drafts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can edit their own social drafts" on public.social_drafts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

grant select, insert, update on public.tasks to authenticated;
grant select, insert on public.approvals to authenticated;
grant select on public.permission_grants, public.activity_logs to authenticated;
grant select, insert, update on public.prospects, public.email_drafts, public.social_drafts to authenticated;
grant select, insert on public.job_opportunities to authenticated;
