-- Telegram webhook delivery deduplication.
-- This table is service-role only; no browser/API role receives access.
create table if not exists public.telegram_processed_updates (
  update_id bigint primary key,
  chat_id text not null,
  processed_at timestamptz not null default now()
);

alter table public.telegram_processed_updates enable row level security;
revoke all on public.telegram_processed_updates from anon, authenticated;
grant select, insert, update, delete on public.telegram_processed_updates to service_role;

create index if not exists telegram_processed_updates_processed_at_idx
  on public.telegram_processed_updates (processed_at);
