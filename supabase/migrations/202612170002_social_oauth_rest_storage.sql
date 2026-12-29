-- PostgREST server-only storage for OAuth callbacks.
-- RLS is enabled and browser roles receive no table privileges.
create table if not exists public.social_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube','tiktok')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists social_oauth_states_expiry_idx on public.social_oauth_states(expires_at);
create table if not exists public.social_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube','tiktok')),
  encrypted_tokens text not null,
  scopes text[] not null default '{}',
  provider_account_id text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);
alter table public.social_oauth_states enable row level security;
alter table public.social_connections enable row level security;
revoke all on public.social_oauth_states, public.social_connections from public, anon, authenticated;
grant all on public.social_oauth_states, public.social_connections to service_role;
