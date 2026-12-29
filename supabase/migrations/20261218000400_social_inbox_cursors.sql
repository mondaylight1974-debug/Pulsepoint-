-- Per-user inbox monitoring cursors. Provider data stays private; only server functions can read/write cursors.
create table if not exists public.social_inbox_cursors (
 user_id uuid not null references auth.users(id) on delete cascade,
 provider text not null check (provider in ('youtube')),
 last_seen_at timestamptz,
 updated_at timestamptz not null default now(),
 primary key (user_id, provider)
);
alter table public.social_inbox_cursors enable row level security;
revoke all on public.social_inbox_cursors from public, anon, authenticated;
grant select, insert, update, delete on public.social_inbox_cursors to service_role;
