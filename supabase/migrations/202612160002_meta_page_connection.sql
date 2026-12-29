-- Stores the SmartWebDev Page token encrypted by the Cloudflare Pages Function.
-- The table is not accessible to browser roles; only the server service-role key can access it.
create table if not exists public.meta_page_connections (
  connection_key text primary key check (connection_key = 'smartwebdev'),
  page_id text not null,
  page_name text not null,
  encrypted_access_token text not null,
  connected_at timestamptz not null default now(),
  token_expires_at timestamptz
);
alter table public.meta_page_connections enable row level security;
revoke all on table public.meta_page_connections from anon, authenticated;
grant all on table public.meta_page_connections to service_role;
