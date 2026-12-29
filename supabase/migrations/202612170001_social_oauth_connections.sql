-- Secure OAuth connections for Mr Light X social providers.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.social_oauth_states (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube','tiktok')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists social_oauth_states_expiry_idx on private.social_oauth_states(expires_at);
create table if not exists private.social_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('youtube','tiktok')),
  encrypted_tokens text not null,
  scopes text[] not null default '{}',
  provider_account_id text,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);
revoke all on all tables in schema private from public, anon, authenticated;
