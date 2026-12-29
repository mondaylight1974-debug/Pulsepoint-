create table if not exists public.telegram_agent_settings (
  owner_chat_id text primary key,
  autonomy_mode text not null default 'balanced' check (autonomy_mode in ('balanced')),
  updated_at timestamptz not null default now()
);
alter table public.telegram_agent_settings enable row level security;
revoke all on table public.telegram_agent_settings from anon, authenticated;
grant all on table public.telegram_agent_settings to service_role;
