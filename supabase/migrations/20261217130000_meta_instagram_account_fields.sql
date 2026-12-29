-- Store the linked Instagram Professional account discovered through Meta Login.
-- The token remains encrypted in the existing meta_page_connections row.
alter table public.meta_page_connections
  add column if not exists instagram_account_id text,
  add column if not exists instagram_username text;
